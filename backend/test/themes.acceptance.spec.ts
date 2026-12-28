import 'reflect-metadata';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/module';
import { Database } from '../src/database';
import { ExportService } from '../src/exports';

// Acceptance expectations come from the published request schema and design sections 5–8.
// Exercise the real application wiring, auth and operation lookup; no alternate theme controller.
const suite=process.env.THEME_DB_TEST_ALLOWED==='true' && process.env.DATABASE_URL ? describe : describe.skip;
type Preference={theme_id:string;theme_version:number;revision:number;updated_at:string|null;needs_repair:boolean};
type Mutation={preference:Preference;changed:boolean;event_id:string|null};
type Event={id:string;from_name:string;to_name:string;preference_revision:number;reason:string;created_at:string};
type Page={items:Event[];next_cursor:string|null};
async function json<T>(response:Response):Promise<T> {return response.json() as Promise<T>;}
const invalidInputs:[string,Record<string,unknown>][]=[
  ['array reason',{reason:['user_apply']}],['null reason',{reason:null}],
  ['null capabilities',{capabilities:null}],['array platform',{client_platform:['h5']}],
];
jest.setTimeout(60000);

suite('THEME-03 independent contract acceptance through AppModule',()=>{
  let app:INestApplication,db:Database,base:string;
  let users:string[]=[];
  const x=`qa_theme_${randomUUID().replaceAll('-','')}`,y=`qa_alt_${randomUUID().replaceAll('-','')}`;
  const openids=[randomUUID(),randomUUID()];
  const tokens=[randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
  const auth=(account=0)=>({authorization:`Bearer ${tokens[account]}`});
  const input=(id=x,version=1)=>({theme_id:id,theme_version:version,client_platform:'h5',client_version:'qa.1'});
  const put=(payload:unknown,revision=0,op:string=randomUUID(),account=0)=>fetch(`${base}/me/theme`,{
    method:'PUT',headers:{...auth(account),'content-type':'application/json','operation-id':op,'if-match':`"${revision}"`},body:JSON.stringify(payload),
  });
  const get=(path:string,account=0)=>fetch(base+path,{headers:auth(account)});
  const current=()=>get('/me/theme').then(json<Preference>);
  const history=(query='')=>get('/me/theme/events'+query).then(json<Page>);
  async function clear(){
    if(users.length!==2)return;
    for(const table of ['user_theme_switch_events','user_theme_preferences','operations'])await db.query(`DELETE FROM ${table} WHERE user_id=ANY($1::uuid[])`,[users]);
    await db.query("UPDATE theme_releases SET status='active',retired_at=NULL,required_capabilities='{}',sort_order=0,name=CASE WHEN version=1 THEN 'QA first' ELSE 'QA second' END WHERE theme_id=ANY($1::text[])",[[x,y]]);
    for(const [index,user]of users.entries())await db.query("UPDATE users SET deleted_at=NULL,wechat_openid=$2,display_name='Theme independent QA' WHERE id=$1",[user,openids[index]]);
    await db.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE user_id=ANY($1::uuid[])",[users]);
  }
  beforeAll(async()=>{
    const target=new URL(process.env.DATABASE_URL!);
    if(target.hostname!=='127.0.0.1'||target.port!=='55432'||target.pathname!=='/gap_test')throw Error('Acceptance requires the approved local gap_test:55432');
    app=await NestFactory.create(AppModule,{logger:false});
    // Only suppress unrelated export cleanup; keep the production AppModule and all HTTP routes.
    jest.spyOn(app.get(ExportService),'onModuleInit').mockResolvedValue(undefined);
    db=app.get(Database);
    users=(await db.query<{id:string}>("INSERT INTO users(wechat_openid,display_name) VALUES($1,'Theme independent QA'),($2,'Theme independent QA') RETURNING id",openids)).rows.map(r=>r.id);
    await db.query("INSERT INTO theme_releases(theme_id,version,name,status,platforms) VALUES($1,1,'QA first','active',ARRAY['h5']),($1,2,'QA second','active',ARRAY['h5']),($2,1,'QA first','active',ARRAY['h5'])",[x,y]);
    for(const[index,user]of users.entries())await db.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')",[user,createHmac('sha256',process.env.SESSION_HMAC_SECRET!).update(tokens[index]).digest('hex')]);
    app.setGlobalPrefix('v1');await app.listen(0,'127.0.0.1');
    base=`http://127.0.0.1:${app.getHttpServer().address().port}/v1`;
  },180000);
  beforeEach(clear);
  it('syncs bundled releases between independent sessions and isolates another account',async()=>{
    const token=randomBytes(32).toString('base64url');
    await db.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')",[users[0],createHmac('sha256',process.env.SESSION_HMAC_SECRET!).update(token).digest('hex')]);
    const ids=['default','moon','sunny','sea'];
    for(const platform of ['h5','mp-weixin','app']){
      const catalog=await json<{items:{theme_id:string;version:number}[]}>(await fetch(base+'/themes?platform='+platform));
      expect(catalog.items.filter(r=>ids.includes(r.theme_id)&&r.version===1).map(r=>r.theme_id)).toEqual(ids);
    }
    let revision=0;
    for(const theme_id of ['moon','sunny','sea','default']){
      const response=await put({...input(theme_id),client_platform:'mp-weixin',reason:theme_id==='sea'?'user_restore_default':'user_apply'},revision);
      expect(response.status).toBe(200);
      const other=await fetch(base+'/me/theme',{headers:{authorization:'Bearer '+token}});
      expect(await other.json()).toMatchObject({theme_id,theme_version:1,revision:++revision});
      expect(await (await get('/me/theme',1)).json()).toMatchObject({theme_id:'sea',revision:0});
    }
    expect((await history()).items).toHaveLength(4);
  });
  afterAll(async()=>{
    jest.restoreAllMocks();
    try{
      if(db&&users.length===2){
        await clear();
        await db.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[users]);
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
      }
      if(db)await db.query('DELETE FROM theme_releases WHERE theme_id=ANY($1::text[])',[[x,y]]);
    }finally{await app?.close();}
  },180000);

  it.each(invalidInputs)('rejects %s with 422 before persistence',async(_label,patch)=>{
    const response=await put({...input(),...patch});
    expect(response.status).toBe(422);
    expect(await json(response)).toMatchObject({code:'VALIDATION_FAILED'});
    expect(await current()).toMatchObject({theme_id:'sea',revision:0});
    expect((await history()).items).toEqual([]);
    expect((await db.query('SELECT 1 FROM operations WHERE user_id=$1',[users[0]])).rowCount).toBe(0);
  });
  it('rejects array-shaped page size rather than coercing it to a number',async()=>{
    expect((await get('/me/theme/events?limit[]=20')).status).toBe(422);
    expect((await get('/me/theme/events?limit=20&limit=20')).status).toBe(422);
  });
  it('lists version identities in sort order, enforces declared capabilities and never sends executable assets',async()=>{
    await db.query("UPDATE theme_releases SET sort_order=-50,required_capabilities=ARRAY['qa_grid'] WHERE theme_id=$1",[y]);
    const list=async(query:string)=>json<{items:{theme_id:string;version:number}[]}>(await get('/themes'+query));
    const without=await list('?platform=h5');
    expect(without.items.some(r=>r.theme_id===y)).toBe(false);
    const supported=await list('?platform=h5&capabilities=qa_grid');
    expect(supported.items.filter(r=>[x,y].includes(r.theme_id)).map(r=>[r.theme_id,r.version])).toEqual([[y,1],[x,1],[x,2]]);
    expect((await list('?platform=app')).items.some(r=>[x,y].includes(r.theme_id))).toBe(false);
    expect((await put(input(y))).status).toBe(409);
    expect((await put({...input(y),capabilities:['qa_grid']})).status).toBe(200);
    for(const release of supported.items)expect(Object.keys(release).sort()).toEqual(['description','name','platforms','required_capabilities','sort_order','status','theme_id','version']);
    expect((await put({...input(),css:'body{display:none}'})).status).toBe(422);
  });
  it('keeps version changes, original operation results and name snapshots distinct from the current preference',async()=>{
    const op=randomUUID();
    const first=await json<Mutation>(await put(input(),0,op));
    expect(first).toMatchObject({changed:true,preference:{theme_id:x,theme_version:1,revision:1}});
    await db.query("UPDATE theme_releases SET name='QA renamed' WHERE theme_id=$1 AND version=1",[x]);
    const second=await json<Mutation>(await put(input(x,2),1));
    expect(second.preference).toMatchObject({theme_id:x,theme_version:2,revision:2});
    const operation=await get(`/operations/${op}`);
    expect(operation.status).toBe(200);
    expect(await json(operation)).toMatchObject({id:op,status:'completed',resource_type:'theme_preference',result:{preference:first.preference,changed:true,event_id:first.event_id}});
    expect((await get(`/operations/${op}`,1)).status).toBe(404);
    expect(await json(await put(input(),0,op))).toEqual(first);
    expect(await json(await put({...input(),capabilities:[],reason:'user_apply'},0,op.toUpperCase()))).toEqual(first);
    expect((await put(input(y),0,op,1)).status).toBe(200);
    expect(await json(await get(`/operations/${op}`,1))).toMatchObject({result:{preference:{theme_id:y,revision:1}}});
    expect(await current()).toMatchObject({theme_version:2,revision:2});
    const events=(await history()).items;
    expect(events.map(e=>[e.from_name,e.to_name,e.preference_revision])).toEqual([['QA renamed','QA second',2],['海风候车室','QA first',1]]);
    for(const event of events)expect(event.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
    const restored=await json<Mutation>(await put({...input('sea'),reason:'user_restore_default'},2));
    const unchanged=await json<Mutation>(await put({...input('sea'),reason:'user_restore_default'},3));
    expect(unchanged).toMatchObject({changed:false,event_id:null,preference:restored.preference});
    expect((await history()).items.map(e=>e.reason)).toEqual(['user_restore_default','user_apply','user_apply']);
  });
  it('rolls back preference and inserted event when saving the operation result fails, then retries safely',async()=>{
    const op=randomUUID(),transaction=db.transaction.bind(db);
    const fault=jest.spyOn(db,'transaction').mockImplementation(work=>transaction(c=>work(new Proxy(c,{get(target,key){
      if(key==='query')return (sql:string,values:unknown[])=>sql.startsWith('UPDATE operations SET')&&values?.[1]===op?target.query('SELECT 1/0'):target.query(sql,values);
      return Reflect.get(target,key);
    }}))));
    try{expect((await put(input(),0,op)).status).toBe(500);}finally{fault.mockRestore();}
    expect(await current()).toMatchObject({theme_id:'sea',revision:0,updated_at:null});
    expect((await history()).items).toEqual([]);
    expect((await db.query('SELECT 1 FROM operations WHERE user_id=$1 AND id=$2',[users[0],op])).rowCount).toBe(0);
    expect((await put(input(),0,op)).status).toBe(200);
    expect((await history()).items).toHaveLength(1);
  });
  it('pages 51 tied-time facts as 50+1 without including a later append',async()=>{
    for(let revision=0;revision<51;revision++)expect((await put(input(revision%2?'default':x),revision)).status).toBe(200);
    await db.query("UPDATE user_theme_switch_events SET created_at='2026-01-01T00:00:00.123456Z' WHERE user_id=$1",[users[0]]);
    const expected=(await db.query<{id:string}>('SELECT id FROM user_theme_switch_events WHERE user_id=$1 ORDER BY id DESC',[users[0]])).rows.map(r=>r.id);
    expect((await history()).items).toHaveLength(20);
    const first=await history('?limit=50');
    expect(first.items).toHaveLength(50);
    expect((await put(input('default'),51)).status).toBe(200);
    const last=await history(`?limit=50&cursor=${encodeURIComponent(first.next_cursor!)}`);
    expect(last.items).toHaveLength(1);expect(last.next_cursor).toBeNull();
    expect([...first.items,...last.items].map(r=>r.id)).toEqual(expected);
    expect((await get(`/me/theme/events?cursor=${encodeURIComponent(first.next_cursor!)}`,1)).status).toBe(422);
  });
  it('keeps all theme routes behind the existing recovery gate when verification storage is unavailable',async()=>{
    const previous=process.env.RECOVERY_MODE,query=db.query.bind(db);
    process.env.RECOVERY_MODE='true';
    const unavailable=jest.spyOn(db,'query').mockImplementation((sql,values)=>{
      if(sql.includes('SELECT state,verified_at FROM recovery_read_gate'))return Promise.reject(new Error('QA gate storage unavailable'));
      return query(sql,values);
    });
    try{
      for(const path of ['/themes','/me/theme','/me/theme/events','/me/theme/data-copy']){
        const response=await get(path);
        expect(response.status).toBe(503);
        expect(await json(response)).toMatchObject({code:'RECOVERY_NOT_VERIFIED'});
      }
      expect((await put(input())).status).toBe(503);
    }finally{
      unavailable.mockRestore();
      if(previous===undefined)delete process.env.RECOVERY_MODE;else process.env.RECOVERY_MODE=previous;
    }
    expect((await db.query('SELECT 1 FROM operations WHERE user_id=$1',[users[0]])).rowCount).toBe(0);
  });
  async function maintenance(...args:string[]):Promise<{code:number;output:string}>{
    return new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,['dist/theme-maintenance.js',...args],{env:{...process.env,THEME_MAINTENANCE_ENABLED:'true'},stdio:['ignore','pipe','pipe']});
      let output='';child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});
      child.on('error',reject);child.on('exit',code=>resolve({code:code??1,output}));
    });
  }
  it('runs the compiled retirement/repair entry and leaves no duplicate repair fact on reentry',async()=>{
    expect((await put(input())).status).toBe(200);
    const outsiders=await db.query(`SELECT 1 FROM user_theme_preferences p JOIN theme_releases r ON (r.theme_id,r.version)=(p.theme_id,p.theme_version) WHERE r.status='retired' AND p.user_id<>ALL($1::uuid[])`,[users]);
    expect(outsiders.rowCount).toBe(0); // Never let the operator CLI mutate an unrelated retired preference.
    expect((await maintenance('retire',x,'1')).code).toBe(0);
    expect(await current()).toMatchObject({theme_id:x,needs_repair:true,revision:1});
    expect(await maintenance('repair')).toMatchObject({code:0,output:expect.stringContaining('Repaired 1')});
    expect(await maintenance('repair')).toMatchObject({code:0,output:expect.stringContaining('Repaired 0')});
    expect(await current()).toMatchObject({theme_id:'sea',revision:2,needs_repair:false});
    expect((await history()).items.map(e=>e.reason)).toEqual(['theme_retired','user_apply']);
  });
  it('serializes real cancellation against apply after both operation inserts hold foreign-key locks',async()=>{
    const applyOp=randomUUID(),cancelOp=randomUUID(),transaction=db.transaction.bind(db);
    let inserted=0,release!:()=>void;
    const ready=new Promise<void>(resolve=>{release=resolve;});
    const gate=jest.spyOn(db,'transaction').mockImplementation(work=>transaction(async c=>{
      await c.query("SET LOCAL lock_timeout='5s'");
      return work(new Proxy(c,{get(target,key){
        if(key==='query')return async(sql:string,values:unknown[])=>{
          const result=await target.query(sql,values);
          if(sql.includes('INSERT INTO operations')&&(values?.[1]===applyOp||values?.[1]===cancelOp)){if(++inserted===2)release();await ready;}
          return result;
        };
        return Reflect.get(target,key);
      }}));
    }));
    try{
      const [applied,cancelled]=await Promise.all([put(input(),0,applyOp),fetch(`${base}/me/account`,{method:'DELETE',headers:{...auth(),'operation-id':cancelOp}})]);
      expect(cancelled.status).toBe(200);
      expect([200,401]).toContain(applied.status);
      expect((await get('/me/theme')).status).toBe(401);
      expect((await get(`/operations/${applyOp}`)).status).toBe(401);
      const count=(await db.query<{count:string}>('SELECT count(*) AS count FROM user_theme_switch_events WHERE user_id=$1',[users[0]])).rows[0].count;
      expect(count).toBe(applied.status===200?'1':'0');
    }finally{gate.mockRestore();}
  });
});
