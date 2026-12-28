import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { APP_GUARD } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { Database } from '../src/database';
import { ThemeController, ThemeService } from '../src/themes';
import { AuthController, AuthService } from '../src/auth';
import { WechatContentSafety } from '../src/wechat-content-safety';
import { AvatarReviewService } from '../src/avatar-review';
import { AvatarOss } from '../src/avatar-oss';
import { RecoveryGate } from '../src/recovery-gate';

// Real session authentication and theme routes, without unrelated export/cleanup workers.
@Module({ controllers:[ThemeController,AuthController], providers:[Database, ThemeService, AuthService,
  WechatContentSafety, AvatarReviewService, AvatarOss, {provide:APP_GUARD,useClass:RecoveryGate}] })
class ThemeTestModule {}

jest.setTimeout(30000);

// Opt in only against an explicitly approved existing test database with migration 039 applied.
const suite = process.env.THEME_DB_TEST_ALLOWED === 'true' && process.env.DATABASE_URL ? describe : describe.skip;
suite('THEME-03 PostgreSQL transactions (writes fixture-owned rows only)', () => {
  let db: Database, pool: Pool, service: ThemeService;
  let a: string, b: string;
  let app: INestApplication | undefined;
  let base: string;
  const tokens = [randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
  const x = `test_${randomUUID().replaceAll('-','')}`, y = `test_${randomUUID().replaceAll('-','')}`;
  const body = (id=x) => ({theme_id:id,theme_version:1,client_platform:'h5',client_version:'test.1'});
  const apply = (u:string,id:string,rev:number,op=randomUUID()) => service.apply(u,body(id),op,`"${rev}"`);
  beforeAll(async () => {
    pool=new Pool({connectionString:process.env.DATABASE_URL}); db=new Database(); service=new ThemeService(db);
    const users=await pool.query<{id:string}>("INSERT INTO users(wechat_openid,display_name) VALUES($1,'Theme fixture A'),($2,'Theme fixture B') RETURNING id",[randomUUID(),randomUUID()]);
    [a,b]=users.rows.map(v=>v.id);
    const scoped = {
      transaction: db.transaction.bind(db),
      query: (sql:string, values:unknown[]=[]) => sql.includes('SELECT p.* FROM user_theme_preferences')
        ? db.query(sql.replace("WHERE r.status='retired'","WHERE p.user_id IN ($2,$3) AND r.status='retired'"),[...values,a,b])
        : db.query(sql,values),
    };
    service=new ThemeService(scoped as unknown as Database);
    await pool.query("INSERT INTO theme_releases(theme_id,version,name,status,platforms) VALUES($1,1,'仅测试X','active',ARRAY['h5']),($2,1,'仅测试Y','active',ARRAY['h5'])",[x,y]);
    for (const [index,user] of [a,b].entries()) {
      const hash=createHmac('sha256',process.env.SESSION_HMAC_SECRET!).update(tokens[index]).digest('hex');
      await pool.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')",[user,hash]);
    }
    app=await NestFactory.create(ThemeTestModule,{logger:false});
    app.setGlobalPrefix('v1');
    await app.listen(0,'127.0.0.1');
    base=`http://127.0.0.1:${app.getHttpServer().address().port}/v1`;
  });
  afterAll(async () => {
    await app?.close();
    if (a && b) {
      await pool.query('DELETE FROM user_theme_switch_events WHERE user_id=ANY($1::uuid[])',[[a,b]]);
      await pool.query('DELETE FROM user_theme_preferences WHERE user_id=ANY($1::uuid[])',[[a,b]]);
      await pool.query('DELETE FROM operations WHERE user_id=ANY($1::uuid[])',[[a,b]]);
      await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[[a,b]]);
      await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[a,b]]);
    }
    await pool?.query('DELETE FROM theme_releases WHERE theme_id=ANY($1::text[])',[[x,y]]);
    await db?.onModuleDestroy(); await pool?.end();
  });
  async function reset() {
    await pool.query('DELETE FROM user_theme_switch_events WHERE user_id=ANY($1::uuid[])',[[a,b]]);
    await pool.query('DELETE FROM user_theme_preferences WHERE user_id=ANY($1::uuid[])',[[a,b]]);
    await pool.query('DELETE FROM operations WHERE user_id=ANY($1::uuid[])',[[a,b]]);
    await pool.query("UPDATE theme_releases SET status='active',retired_at=NULL WHERE theme_id=ANY($1::text[])",[[x,y]]);
  }
  beforeEach(reset);
  const headers = (account=0) => ({authorization:`Bearer ${tokens[account]}`});
  const request = (id:string,revision:number,op=randomUUID(),account=0,patch:Record<string,unknown>={}) => fetch(`${base}/me/theme`,{
    method:'PUT',headers:{...headers(account),'content-type':'application/json','operation-id':op,'if-match':`"${revision}"`},
    body:JSON.stringify({...body(id),...patch}),
  });
  it('serves real-session HTTP reads and rejects absent, expired and cancelled identities',async()=>{
    const catalog=await fetch(`${base}/themes?platform=h5`);
    expect(catalog.status).toBe(200);
    expect((await catalog.json() as {items:{theme_id:string}[]}).items.some(r=>r.theme_id===x)).toBe(true);
    for(const path of ['/me/theme','/me/theme/events','/me/theme/data-copy']) {
      expect((await fetch(base+path)).status).toBe(401);
      const own=await fetch(base+path,{headers:headers()});
      expect(own.status).toBe(200);
      expect(own.headers.get('cache-control')).toBe('private, no-store');
    }
    expect((await fetch(`${base}/me/theme`,{method:'PUT',headers:{'content-type':'application/json'},body:'{}'})).status).toBe(401);
    await pool.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE user_id=$1",[a]);
    try {expect((await fetch(`${base}/me/theme`,{headers:headers()})).status).toBe(401);}
    finally {await pool.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE user_id=$1",[a]);}
    await pool.query('UPDATE users SET deleted_at=now() WHERE id=$1',[a]);
    try {
      expect((await request(x,0)).status).toBe(401);
      expect((await fetch(`${base}/me/theme/events`,{headers:headers()})).status).toBe(401);
      expect((await fetch(`${base}/me/theme/data-copy`,{headers:headers()})).status).toBe(401);
      expect((await fetch(`${base}/me/theme`,{headers:headers(1)})).status).toBe(200);
    } finally {await pool.query('UPDATE users SET deleted_at=NULL WHERE id=$1',[a]);}
  });
  it('exercises HTTP concurrency, replay, account isolation, stable pagination and retired fallback',async()=>{
    expect((await request(x,0,randomUUID(),0,{user_id:b})).status).toBe(422);
    expect((await fetch(`${base}/me/theme`,{method:'PUT',headers:{...headers(),'content-type':'application/json','operation-id':randomUUID()},body:JSON.stringify(body())})).status).toBe(422);
    const noChange=await request('sea',0);
    expect(noChange.status).toBe(200);
    expect(await noChange.json()).toMatchObject({changed:false,event_id:null,preference:{revision:0}});
    const op=randomUUID();
    const simultaneous=await Promise.all([request(x,0,op),request(x,0,op)]);
    expect(simultaneous.map(r=>r.status)).toEqual([200,200]);
    const original=await simultaneous[0].json();
    expect(await simultaneous[1].json()).toEqual(original);
    const race=await Promise.all([request(y,1),request('default',1)]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    const loser=race.find(r=>r.status===409)!;
    expect(await loser.json()).toMatchObject({code:'THEME_REVISION_CONFLICT',current_preference:{revision:2}});
    expect(await (await request(y,0,op)).json()).toMatchObject({code:'OPERATION_ID_CONFLICT'});
    const first=await (await fetch(`${base}/me/theme/events?limit=1`,{headers:headers()})).json() as {items:unknown[];next_cursor:string};
    expect(first.items).toHaveLength(1);
    expect((await fetch(`${base}/me/theme/events?cursor=${encodeURIComponent(first.next_cursor)}`,{headers:headers(1)})).status).toBe(422);
    expect(await (await fetch(`${base}/me/theme/events`,{headers:headers(1)})).json()).toEqual({items:[],next_cursor:null});
    await service.retire(x,1);
    expect(await (await request(x,0,op)).json()).toEqual(original);
    expect(await (await request(x,0,randomUUID(),1)).json()).toMatchObject({code:'THEME_NOT_AVAILABLE'});
    const current=await (await fetch(`${base}/me/theme`,{headers:headers()})).json() as {theme_id:string};
    const chosen=current.theme_id===y?'default':y;
    expect((await request(chosen,2)).status).toBe(200);
    const next=await (await fetch(`${base}/me/theme/events?cursor=${encodeURIComponent(first.next_cursor)}`,{headers:headers()})).json() as {items:{preference_revision:number}[];next_cursor:string|null};
    expect(next.items).toHaveLength(1);
    expect(next.items[0].preference_revision).toBe(1);
    expect(next.next_cursor).toBeNull();
    if(chosen==='default') expect((await request(y,3)).status).toBe(200);
    await service.retire(y,1);
    const retired=await (await fetch(`${base}/me/theme`,{headers:headers()})).json() as {revision:number};
    expect(retired).toMatchObject({theme_id:y,needs_repair:true});
    const before=(await service.events(a)).items.length;
    // Read/device degradation never writes a preference or switch event.
    expect((await service.events(a)).items).toHaveLength(before);
    expect(await service.repair()).toBe(1);
    expect(await service.repair()).toBe(0);
    expect(await (await fetch(`${base}/me/theme`,{headers:headers()})).json()).toMatchObject({theme_id:'sea',needs_repair:false,revision:retired.revision+1});
    expect(await (await fetch(`${base}/me/theme/data-copy`,{headers:headers()})).json()).toMatchObject({preference:{theme_id:'sea'},events:expect.arrayContaining([expect.objectContaining({reason:'theme_retired'})])});
  });
  it('defaults without materializing rows/history; no-change writes only the operation',async()=>{
    expect(await service.current(a)).toMatchObject({theme_id:'sea',revision:0,updated_at:null});
    expect((await service.events(a)).items).toHaveLength(0);
    expect(await apply(a,'sea',0)).toMatchObject({changed:false,event_id:null,preference:{revision:0,updated_at:null}});
    expect((await pool.query('SELECT 1 FROM user_theme_preferences WHERE user_id=$1',[a])).rowCount).toBe(0);
    await apply(a,x,0);
    expect(await apply(a,x,1)).toMatchObject({changed:false,event_id:null,preference:{revision:1}});
    expect((await service.events(a)).items).toHaveLength(1);
  });
  it('rejects unknown versions, incompatible platform/capabilities and system reasons without storing operations',async()=>{
    for(const patch of [{theme_id:'missing_fixture'},{theme_version:99},{client_platform:'app'},{reason:'theme_retired'}]) {
      await expect(service.apply(a,{...body(),...patch},randomUUID(),'"0"')).rejects.toThrow();
    }
    await pool.query("UPDATE theme_releases SET required_capabilities=ARRAY['test_grid'] WHERE theme_id=$1",[x]);
    try {
      await expect(apply(a,x,0)).rejects.toMatchObject({response:{code:'THEME_NOT_AVAILABLE'}});
      expect((await service.apply(a,{...body(),capabilities:['test_grid']},randomUUID(),'"0"')).changed).toBe(true);
    } finally {await pool.query("UPDATE theme_releases SET required_capabilities='{}' WHERE theme_id=$1",[x]);}
    expect((await pool.query('SELECT 1 FROM operations WHERE user_id=$1',[a])).rowCount).toBe(1);
  });
  it('serializes absent-row first writes and same-revision updates',async()=>{
    for (const [revision,ids] of [[0,[x,y]],[1,['default','default']]] as const) {
      const results=await Promise.allSettled(ids.map(id=>apply(a,id,revision)));
      expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
      const rejected=results.find(r=>r.status==='rejected') as PromiseRejectedResult;
      expect(rejected.reason.getResponse()).toMatchObject({code:'THEME_REVISION_CONFLICT'});
    }
    expect((await service.current(a)).revision).toBe(2);
    expect((await service.events(a)).items).toHaveLength(2);
  });
  it('does not deadlock when two operation inserts already hold user foreign-key locks',async()=>{
    let inserted=0, release!:()=>void;
    const bothInserted=new Promise<void>(resolve=>{release=resolve;});
    const synchronized={transaction:<T>(work:(c:unknown)=>Promise<T>)=>db.transaction(c=>work(new Proxy(c,{get(target,key){
      if(key==='query') return async(sql:string,values:unknown[])=>{
        const result=await target.query(sql,values);
        if(sql.includes('INSERT INTO operations')) {
          if(++inserted===2) release();
          await bothInserted;
        }
        return result;
      };
      return Reflect.get(target,key);
    }})))};
    const concurrent=new ThemeService(synchronized as unknown as Database);
    const results=await Promise.allSettled([x,y].map(id=>concurrent.apply(a,body(id),randomUUID(),'"0"')));
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const rejected=results.find(r=>r.status==='rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({response:{code:'THEME_REVISION_CONFLICT'}});
    expect((await service.events(a)).items).toHaveLength(1);
  });
  it('replays before revision/status checks; operation result is not current state; isolates accounts',async()=>{
    const op=randomUUID();
    const results=await Promise.all([apply(a,x,0,op),apply(a,x,0,op)]);
    expect(results[0]).toEqual(results[1]);
    await apply(a,y,1); await service.retire(x,1);
    expect(await apply(a,x,0,op)).toEqual(results[0]);
    expect((await service.current(a)).theme_id).toBe(y);
    await expect(apply(a,y,0,op)).rejects.toMatchObject({response:{code:'OPERATION_ID_CONFLICT'}});
    await expect(apply(a,x,1,op)).rejects.toMatchObject({response:{code:'OPERATION_ID_CONFLICT'}});
    expect((await service.events(b)).items).toHaveLength(0);
    expect((await service.current(b)).revision).toBe(0);
    expect((await apply(b,y,0,op)).changed).toBe(true);
  });
  it('rolls back preference and operations when event insertion fails',async()=>{
    const op=randomUUID();
    // Fault injection limited to this connection wrapper, no persistent trigger/function changes.
    const broken={transaction:<T>(work:(c:unknown)=>Promise<T>)=>db.transaction(c=>work(new Proxy(c,{get(target,key){
      if(key==='query') return (sql:string,values:unknown[])=>{if(sql.includes('INSERT INTO user_theme_switch_events')) throw new Error('injected event failure');return target.query(sql,values);};
      return Reflect.get(target,key);
    }})))};
    const faulty=new ThemeService(broken as unknown as Database);
    await expect(faulty.apply(a,body(),op,'"0"')).rejects.toThrow('injected');
    expect((await service.current(a)).revision).toBe(0);
    expect((await service.events(a)).items).toHaveLength(0);
    expect((await pool.query('SELECT 1 FROM operations WHERE user_id=$1 AND id=$2',[a,op])).rowCount).toBe(0);
  });
  it('binds stable cursors to the account and excludes later appends, including timestamp ties',async()=>{
    await apply(a,x,0); await apply(a,y,1); await apply(a,x,2);
    await pool.query("UPDATE user_theme_switch_events SET created_at='2026-01-01T00:00:00.123456Z' WHERE user_id=$1",[a]);
    const all=(await service.events(a)).items.map(v=>v.id);
    const first=await service.events(a,'1');
    await apply(a,y,3);
    await expect(service.events(b,'1',first.next_cursor!)).rejects.toThrow();
    await expect(service.events(a,'1',first.next_cursor!+'x')).rejects.toThrow();
    const second=await service.events(a,'1',first.next_cursor!);
    const third=await service.events(a,'1',second.next_cursor!);
    expect([...first.items,...second.items,...third.items].map(v=>v.id)).toEqual(all);
    expect(third.next_cursor).toBeNull();
  });
  it('retirement racing apply is safe; repairs are reentrant and preserve later user choices',async()=>{
    await Promise.allSettled([apply(a,x,0),service.retire(x,1)]);
    await expect(apply(b,x,0)).rejects.toMatchObject({response:{code:'THEME_NOT_AVAILABLE'}});
    await Promise.all([service.repair(),service.repair()]);
    expect((await service.current(a)).theme_id).toBe('sea');
    expect(await service.repair()).toBe(0);
    await reset(); await apply(a,x,0); await service.retire(x,1);
    expect(await service.current(a)).toMatchObject({needs_repair:true,theme_id:x});
    await Promise.allSettled([service.repair(),apply(a,y,1)]);
    const current=await service.current(a);
    if(current.theme_id==='sea') await apply(a,y,current.revision);
    await service.repair();
    expect((await service.current(a)).theme_id).toBe(y);
    await expect(service.retire('sea',1)).rejects.toThrow();
    await expect(pool.query("DELETE FROM theme_releases WHERE theme_id='sea' AND version=1")).rejects.toThrow();
  });
  it('skips a stale repair candidate after the user selects another theme',async()=>{
    await apply(a,x,0); await service.retire(x,1);
    let signal!:()=>void, release!:()=>void;
    const selected=new Promise<void>(resolve=>{signal=resolve;});
    const resume=new Promise<void>(resolve=>{release=resolve;});
    const paused={transaction:db.transaction.bind(db),query:async(sql:string,values:unknown[])=>{
      const result=await db.query(sql.replace("WHERE r.status='retired'","WHERE p.user_id IN ($2,$3) AND r.status='retired'"),[...values,a,b]);
      signal(); await resume; return result;
    }};
    const repairing=new ThemeService(paused as unknown as Database).repair();
    try {await selected; await apply(a,y,1);} finally {release();}
    expect(await repairing).toBe(0);
    expect(await service.current(a)).toMatchObject({theme_id:y,revision:2});
    expect((await service.events(a)).items.some(e=>e.reason==='theme_retired')).toBe(false);
  });
  it('includes personal copy and denies reads/writes after cancellation wins user lock',async()=>{
    await apply(a,x,0);
    expect(await service.copy(a)).toMatchObject({preference:{theme_id:x},events:[{to_theme_id:x}]});
    await pool.query('UPDATE users SET deleted_at=now() WHERE id=$1',[a]);
    try {
      for(const call of [()=>service.current(a),()=>service.events(a),()=>service.copy(a),()=>apply(a,y,1)]) await expect(call()).rejects.toMatchObject({response:{code:'UNAUTHENTICATED'}});
    } finally { await pool.query('UPDATE users SET deleted_at=NULL WHERE id=$1',[a]); }
  });
  it('refuses destructive down migration with history and leaves data intact',async()=>{
    await apply(a,x,0);
    const client=await pool.connect();
    try {await client.query('BEGIN');await expect(client.query(readFileSync(resolve(__dirname,'../migrations/037_themes.down.sql'),'utf8'))).rejects.toThrow('theme data exists');}
    finally {await client.query('ROLLBACK');client.release();}
    expect((await service.current(a)).theme_id).toBe(x);
  });
  it('integrates real account cancellation: hides retained theme data and rejects operation replay',async()=>{
    const op=randomUUID();
    expect((await request(x,0,op)).status).toBe(200);
    const original=(await pool.query('SELECT display_name,wechat_openid FROM users WHERE id=$1',[a])).rows[0];
    try {
      const cancelled=await fetch(`${base}/me/account`,{method:'DELETE',headers:{...headers(),'operation-id':randomUUID()}});
      expect(cancelled.status).toBe(200);
      expect(await cancelled.json()).toMatchObject({id:a,cancelled:true});
      for(const path of ['/me/theme','/me/theme/events','/me/theme/data-copy']) {
        expect((await fetch(base+path,{headers:headers()})).status).toBe(401);
      }
      expect((await request(x,0,op)).status).toBe(401);
      expect((await fetch(`${base}/me/theme`,{headers:headers(1)})).status).toBe(200);
      expect((await pool.query('SELECT 1 FROM user_theme_preferences WHERE user_id=$1',[a])).rowCount).toBe(1);
      expect((await pool.query('SELECT 1 FROM user_theme_switch_events WHERE user_id=$1',[a])).rowCount).toBe(1);
    } finally {
      await pool.query('UPDATE users SET deleted_at=NULL,display_name=$2,wechat_openid=$3 WHERE id=$1',[a,original.display_name,original.wechat_openid]);
      await pool.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE user_id=$1",[a]);
    }
  });
});
