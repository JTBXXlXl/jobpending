import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../src/module';

const suite = process.env.DATABASE_URL && process.env.TEST_SESSION_SECRET ? describe : describe.skip;
type Session = { access_token: string; profile: { id: string } };
type CardResult = { card: { id: string; version: number; status: string; discovered_on: string; applied_on: string | null }; operation: { id: string; message: string } };
async function json<T>(response: Response): Promise<T> { return response.json() as Promise<T>; }

suite('M1-05 cards integration', () => {
  let app: INestApplication;
  let base: string;
  let pool: Pool;
  let a: Session;
  let b: Session;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('v1');
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${app.getHttpServer().address().port}/v1`;
    async function login(test_identity: string): Promise<Session> {
      return json<Session>(await fetch(`${base}/auth/test-session`, { method:'POST', headers:{ 'content-type':'application/json','x-test-session-secret':process.env.TEST_SESSION_SECRET || '' },body:JSON.stringify({test_identity}) }));
    }
    a = await login('test_a'); b = await login('test_b');
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  function request(token: string, path: string, method = 'GET', body?: object, operationId = randomUUID(), version?: number): Promise<Response> {
    return fetch(`${base}${path}`, { method, headers: { authorization:`Bearer ${token}`, 'content-type':'application/json', 'operation-id':operationId, ...(version ? {'if-match':`"${version}"`} : {}) }, ...(body ? { body:JSON.stringify(body) } : {}) });
  }

  it('creates minimum card, preserves user isolation, version and status history', async () => {
    expect((await fetch(`${base}/cards`, { method:'POST',headers:{'content-type':'application/json'},body:'{"title":"X","source":"Y"}' })).status).toBe(401);
    const op = randomUUID();
    const create = () => request(a.access_token,'/cards','POST',{title:'  职位  ',role: '测试岗位', source:'平台',status:'applied'},op);
    const createdResponse = await create();
    expect(createdResponse.status).toBe(201);
    const created = await json<CardResult>(createdResponse);
    expect(created.card.version).toBe(1);
    expect(created.card.applied_on).toBeNull();
    expect(created.operation.message).toContain('投递日期');
    expect(created.card.discovered_on).toBe(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
    expect((await json<CardResult>(await create())).card.id).toBe(created.card.id);
    expect((await request(b.access_token,`/cards/${created.card.id}`)).status).toBe(404);
    expect((await request(b.access_token,`/cards/${created.card.id}`,'PATCH',{title:'越权'},randomUUID(),1)).status).toBe(404);
    const invalidOp = randomUUID();
    expect((await request(a.access_token,'/cards','POST',{title:'X',role: '测试岗位', source:'Y',action_command:{content:'X',due_on:null}},invalidOp)).status).toBe(422);
    expect((await pool.query('SELECT 1 FROM operations WHERE user_id=$1 AND id=$2',[a.profile.id,invalidOp])).rowCount).toBe(0);
    const updateOp = randomUUID();
    const patch = () => request(a.access_token,`/cards/${created.card.id}`,'PATCH',{status:'interviewing',note:'敏感正文'},updateOp,1);
    const changed = await json<CardResult>(await patch());
    expect(changed.card.version).toBe(2);
    expect((await json<CardResult>(await patch())).card.version).toBe(2);
    const event = await pool.query('SELECT from_status,to_status FROM card_status_events WHERE card_id=$1',[created.card.id]);
    expect(event.rows).toEqual([{from_status:'applied',to_status:'interviewing'}]);
    const stale = await request(a.access_token,`/cards/${created.card.id}`,'PATCH',{title:'旧版本'},randomUUID(),1);
    expect(stale.status).toBe(409);
    expect((await json<{code:string}>(stale)).code).toBe('VERSION_CONFLICT');
    expect((await request(a.access_token,`/cards/${created.card.id}`,'PATCH',{url:'javascript:alert(1)'},randomUUID(),2)).status).toBe(422);
    expect((await request(a.access_token,`/cards/${created.card.id}`,'PATCH',{user_id:b.profile.id},randomUUID(),2)).status).toBe(422);
    const detail = await json<{id:string;version:number;status:string}>(await request(a.access_token,`/cards/${created.card.id}`));
    expect(detail).toMatchObject({id:created.card.id,version:2,status:'interviewing'});
    await pool.query(`CREATE OR REPLACE FUNCTION m105_fail_status_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.to_status='withdrawn' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$`);
    await pool.query(`CREATE TRIGGER m105_fail_status_event BEFORE INSERT ON card_status_events FOR EACH ROW EXECUTE FUNCTION m105_fail_status_event()`);
    try {
      const rollbackId = randomUUID();
      expect((await request(a.access_token,`/cards/${created.card.id}`,'PATCH',{status:'withdrawn'},rollbackId,2)).status).toBe(500);
      expect((await pool.query('SELECT version,status FROM cards WHERE id=$1',[created.card.id])).rows[0]).toEqual({version:2,status:'interviewing'});
      expect((await pool.query('SELECT 1 FROM operations WHERE user_id=$1 AND id=$2',[a.profile.id,rollbackId])).rowCount).toBe(0);
    } finally {
      await pool.query('DROP TRIGGER m105_fail_status_event ON card_status_events');
      await pool.query('DROP FUNCTION m105_fail_status_event()');
    }
  });

  it('allows duplicate cards and serializes competing edits', async () => {
    const body = {title:'重复职位',role: '测试岗位', source:'同平台',discovered_on:'2024-02-29'};
    const first = await json<CardResult>(await request(a.access_token,'/cards','POST',body));
    const second = await json<CardResult>(await request(a.access_token,'/cards','POST',body));
    expect(first.card.id).not.toBe(second.card.id);
    expect(second.operation.message).toContain('可能存在重复');
    const results = await Promise.all(['甲','乙'].map(title => request(a.access_token,`/cards/${first.card.id}`,'PATCH',{title},randomUUID(),1)));
    expect(results.map(r=>r.status).sort()).toEqual([200,409]);
    expect((await request(a.access_token,'/cards','POST',{title:'X',role: '测试岗位', source:'Y',discovered_on:'2024-02-30'})).status).toBe(422);
  });

  it.each(['hired','rejected','withdrawn','position_closed'])('stores %s and closes its pending action atomically', async status => {
    const created = await json<CardResult>(await request(a.access_token,'/cards','POST',{title:'结果验证',role:'工程师',action_command:{content:'跟进',due_on:'2026-12-15'}}));
    const op = randomUUID();
    const change = () => request(a.access_token,`/cards/${created.card.id}`,'PATCH',{status},op,1);
    expect((await request(b.access_token,`/cards/${created.card.id}`,'PATCH',{status},randomUUID(),1)).status).toBe(404);
    expect((await change()).status).toBe(200);
    expect((await change()).status).toBe(200);
    const detail = await json(await request(a.access_token,`/cards/${created.card.id}`));
    expect(detail).toMatchObject({status,current_action:null,version:2});
    const action = await pool.query('SELECT status,end_reason FROM actions WHERE card_id=$1',[created.card.id]);
    expect(action.rows).toEqual([{status:'ended',end_reason:'卡片状态变化'}]);
    expect((await request(a.access_token,`/cards/${created.card.id}`,'PATCH',{status:'contacting'},randomUUID(),2)).status).toBe(200);
    expect(await json(await request(a.access_token,`/cards/${created.card.id}`))).toMatchObject({current_action:null});
  });

  it('requires a role and persists an optional platform on create and edit', async () => {
    for (const role of [undefined, null, '', '  ']) {
      expect((await request(a.access_token,'/cards','POST',{title:'字段校验',role})).status).toBe(422);
    }
    for (const source of [undefined, null, '', '  ', ' boss直聘 ']) {
      const response = await request(a.access_token,'/cards','POST',{title:'平台选填',role:' 产品经理 ',source});
      expect(response.status).toBe(201);
      const {card} = await json<CardResult>(response);
      const detail = await json<{role:string;source:string}>(await request(a.access_token,`/cards/${card.id}`));
      expect(detail).toMatchObject({role:'产品经理',source:source?.trim() || ''});
      expect((await request(b.access_token,`/cards/${card.id}`)).status).toBe(404);
      expect((await request(a.access_token,`/cards/${card.id}`,'PATCH',{role:null},randomUUID(),1)).status).toBe(422);
      expect((await request(a.access_token,`/cards/${card.id}`,'PATCH',{source:'智联招聘'},randomUUID(),1)).status).toBe(200);
      expect((await request(a.access_token,`/cards/${card.id}`,'PATCH',{source:''},randomUUID(),2)).status).toBe(200);
      expect(await json(await request(a.access_token,`/cards/${card.id}`))).toMatchObject({source:'',role:'产品经理',version:3});
    }
  });
});
