import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Body, ConflictException, Controller, Get, Header, Headers, Injectable, Put, Query, ServiceUnavailableException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthService } from './auth';
import { Database } from './database';

type Preference = { theme_id: string; theme_version: number; name: string; revision: number; updated_at: string | null; selectable: boolean; needs_repair: boolean };
type Release = { theme_id: string; version: number; name: string; description: string; status: string; platforms: string[]; required_capabilities: string[]; sort_order: number };
type Input = { theme_id: string; theme_version: number; client_platform: string; client_version: string; capabilities: string[]; reason: 'user_apply' | 'user_restore_default' };
type Result = { preference: Preference; changed: boolean; event_id: string | null; operation: { id: string; status: 'completed'; resource_type: 'theme_preference'; resource_id: string; business_effective_at: string; message: string } };
type Operation = { method: string; path: string; request_hash: string; condition_version: number; status: string; result: Result | null };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idPattern = /^[a-z0-9_-]{1,64}$/;
const columns = 'theme_id,version,name,description,status,platforms,required_capabilities,sort_order';
function invalid(message: string): never { throw new UnprocessableEntityException({ code: 'VALIDATION_FAILED', message }); }
function conflict(code: string, message: string): never { throw new ConflictException({ code, message }); }
function capabilities(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 64 || value.some(v => typeof v !== 'string' || !idPattern.test(v))) invalid('Invalid capabilities');
  return [...new Set(value as string[])].sort();
}
export function themeInput(body: unknown): Input {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Invalid theme request');
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some(k => !['theme_id','theme_version','client_platform','client_version','capabilities','reason'].includes(k))) invalid('Unknown theme field');
  if (typeof b.theme_id !== 'string' || !idPattern.test(b.theme_id) || !Number.isInteger(b.theme_version) || Number(b.theme_version) < 1 || Number(b.theme_version) > 2147483647) invalid('Invalid theme identity');
  if (typeof b.client_platform !== 'string' || !['mp-weixin','app','h5'].includes(b.client_platform)) invalid('Invalid platform');
  if (typeof b.client_version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/.test(b.client_version)) invalid('Invalid client version');
  const reason = b.reason === undefined ? 'user_apply' : b.reason;
  if (typeof reason !== 'string' || !['user_apply','user_restore_default'].includes(reason) || (reason === 'user_restore_default' && (!['sea','default'].includes(String(b.theme_id)) || b.theme_version !== 1))) invalid('Invalid reason');
  return { theme_id: b.theme_id, theme_version: Number(b.theme_version), client_platform: b.client_platform, client_version: b.client_version, capabilities: capabilities(b.capabilities === undefined ? [] : b.capabilities), reason: reason as Input['reason'] };
}
export function themeRevision(header: string | undefined): number {
  const m = /^"(0|[1-9][0-9]*)"$/.exec(header || '');
  if (!m || Number(m[1]) > 2147483646) invalid('If-Match must be a quoted revision (including zero)');
  return Number(m[1]);
}

@Injectable()
export class ThemeService {
  constructor(private readonly db: Database) {}

  // Shared catalog lock in apply/repair, exclusive in retire. Never hold catalog lock while acquiring a user lock.
  // Compatible with the KEY SHARE lock acquired by operations.user_id foreign-key inserts.
  // FOR UPDATE here can deadlock two first-time operations while both upgrade that lock.
  private async lockUser(c: PoolClient, userId: string): Promise<void> {
    const u = await c.query('SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL FOR NO KEY UPDATE', [userId]);
    if (!u.rowCount) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Authentication required' });
  }
  private async preference(c: Pick<PoolClient, 'query'>, userId: string): Promise<Preference> {
    const row = (await c.query<Preference>(`SELECT p.theme_id,p.theme_version,r.name,p.revision,to_char(p.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at,
      (r.status='active') AS selectable,(r.status='retired') AS needs_repair
      FROM user_theme_preferences p JOIN theme_releases r ON (r.theme_id,r.version)=(p.theme_id,p.theme_version) WHERE p.user_id=$1`, [userId])).rows[0];
    if (row) return row;
    const baseline = (await c.query<{name:string}>("SELECT name FROM theme_releases WHERE theme_id='sea' AND version=1")).rows[0];
    return { theme_id: 'sea', theme_version: 1, name: baseline.name, revision: 0, updated_at: null, selectable: true, needs_repair: false };
  }
  async current(userId: string): Promise<Preference> {
    return this.db.transaction(async c => { await this.lockUser(c, userId); return this.preference(c, userId); });
  }
  async list(platform?: string, capabilityQuery?: string): Promise<{ default: {theme_id:string;theme_version:number}; items: Release[] }> {
    if (platform !== undefined && !['mp-weixin','app','h5'].includes(platform)) invalid('Invalid platform');
    if (capabilityQuery !== undefined && typeof capabilityQuery !== 'string') invalid('Invalid capabilities');
    const caps = capabilities(capabilityQuery ? capabilityQuery.split(',') : []);
    const rows = await this.db.query<Release>(`SELECT ${columns} FROM theme_releases WHERE status='active'
      AND ($1::text IS NULL OR $1=ANY(platforms)) AND ($1::text IS NULL OR required_capabilities <@ $2::text[])
      ORDER BY sort_order,theme_id,version`, [platform ?? null, caps]);
    return { default: { theme_id: 'sea', theme_version: 1 }, items: rows.rows };
  }
  async apply(userId: string, body: unknown, operationHeader?: string, match?: string): Promise<Result> {
    if (!operationHeader || !uuid.test(operationHeader)) invalid('Operation-Id must be UUID');
    const operationId = operationHeader.toLowerCase();
    const input = themeInput(body), revision = themeRevision(match);
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.db.transaction(async c => {
      await c.query(`INSERT INTO operations(user_id,id,method,path,request_hash,condition_version,status)
        VALUES($1,$2,'PUT','/me/theme',$3,$4,'processing') ON CONFLICT(user_id,id) DO NOTHING`, [userId,operationId,hash,revision]);
      const op = (await c.query<Operation>('SELECT method,path,request_hash,condition_version,status,result FROM operations WHERE user_id=$1 AND id=$2 FOR UPDATE', [userId,operationId])).rows[0];
      if (op.method !== 'PUT' || op.path !== '/me/theme' || op.request_hash !== hash || op.condition_version !== revision) conflict('OPERATION_ID_CONFLICT','Operation-Id already used');
      await this.lockUser(c,userId);
      // Replay before checking live revision or catalog state. This is a historical operation result.
      if (op.status === 'completed' && op.result) return op.result;
      await c.query('SELECT pg_advisory_xact_lock_shared(7100137)');
      const current = await this.preference(c,userId);
      if (current.revision !== revision) throw new ConflictException({ code: 'THEME_REVISION_CONFLICT', message: 'Theme changed; refresh before applying', current_preference: current });
      const target = (await c.query<Release>(`SELECT ${columns} FROM theme_releases WHERE theme_id=$1 AND version=$2`,[input.theme_id,input.theme_version])).rows[0];
      if (!target || target.status !== 'active' || !target.platforms.includes(input.client_platform) || target.required_capabilities.some(v => !input.capabilities.includes(v))) conflict('THEME_NOT_AVAILABLE','Theme is unavailable or incompatible');
      return this.change(c,userId,operationId,current,target,input);
    });
  }
  private async change(c: PoolClient, userId: string, operationId: string, from: Preference, target: Release, input: Pick<Input,'reason'|'client_platform'|'client_version'> | {reason:'theme_retired';client_platform:'system';client_version:string}): Promise<Result> {
    const changed = from.theme_id !== target.theme_id || from.theme_version !== target.version;
    let eventId: string | null = null;
    if (changed) {
      await c.query(`INSERT INTO user_theme_preferences(user_id,theme_id,theme_version,revision) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id) DO UPDATE SET theme_id=EXCLUDED.theme_id,theme_version=EXCLUDED.theme_version,revision=EXCLUDED.revision,updated_at=clock_timestamp()`,[userId,target.theme_id,target.version,from.revision+1]);
      eventId = (await c.query<{id:string}>(`INSERT INTO user_theme_switch_events(user_id,from_theme_id,from_theme_version,from_name,to_theme_id,to_theme_version,to_name,preference_revision,operation_id,reason,client_platform,client_version)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,[userId,from.theme_id,from.theme_version,from.name,target.theme_id,target.version,target.name,from.revision+1,operationId,input.reason,input.client_platform,input.client_version])).rows[0].id;
    }
    const result: Result = { preference: changed ? await this.preference(c,userId) : from, changed, event_id: eventId, operation: { id:operationId,status:'completed',resource_type:'theme_preference',resource_id:userId,business_effective_at:(await c.query<{time:string}>(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time`)).rows[0].time,message:changed?'Theme applied':'Theme unchanged' } };
    await c.query("UPDATE operations SET status='completed',result=$3,updated_at=now() WHERE user_id=$1 AND id=$2",[userId,operationId,JSON.stringify(result)]);
    return result;
  }
  /** Operator-only service entry. Not exposed as a public HTTP route. */
  async retire(themeId: string, version: number): Promise<void> {
    if (!idPattern.test(themeId) || !Number.isInteger(version) || version < 1) invalid('Invalid release');
    if (['default','sea'].includes(themeId) && version === 1) conflict('THEME_NOT_AVAILABLE','Default theme is permanent');
    await this.db.transaction(async c => {
      await c.query('SELECT pg_advisory_xact_lock(7100137)');
      await c.query("UPDATE theme_releases SET status='retired',retired_at=COALESCE(retired_at,clock_timestamp()) WHERE theme_id=$1 AND version=$2",[themeId,version]);
    });
  }
  /** Bounded and reentrant; recheck each preference under the same user lock as apply/cancellation. */
  async repair(limit = 100): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) invalid('Invalid repair batch size');
    const candidates = await this.db.query<{user_id:string;theme_id:string;theme_version:number;revision:number}>(`SELECT p.* FROM user_theme_preferences p JOIN theme_releases r ON (r.theme_id,r.version)=(p.theme_id,p.theme_version)
      JOIN users u ON u.id=p.user_id WHERE r.status='retired' AND u.deleted_at IS NULL ORDER BY p.user_id LIMIT $1`,[limit]);
    let count = 0;
    for (const candidate of candidates.rows) {
      count += await this.db.transaction(async c => {
        const user = await c.query('SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL FOR NO KEY UPDATE',[candidate.user_id]);
        if (!user.rowCount) return 0;
        await c.query('SELECT pg_advisory_xact_lock_shared(7100137)');
        const from = await this.preference(c,candidate.user_id);
        if (!from.needs_repair || from.revision !== candidate.revision || from.theme_id !== candidate.theme_id || from.theme_version !== candidate.theme_version) return 0;
        const target = (await c.query<Release>(`SELECT ${columns} FROM theme_releases WHERE theme_id='sea' AND version=1`)).rows[0];
        const operationId = randomUUID();
        await c.query("INSERT INTO operations(user_id,id,method,path,request_hash,condition_version,status) VALUES($1,$2,'SYSTEM','/me/theme',$3,$4,'processing')",[candidate.user_id,operationId,createHash('sha256').update(`retire:${candidate.theme_id}:${candidate.theme_version}:${from.revision}`).digest('hex'),from.revision]);
        await this.change(c,candidate.user_id,operationId,from,target,{reason:'theme_retired',client_platform:'system',client_version:'server'});
        return 1;
      });
    }
    return count;
  }
  private secret(): string {
    const key = process.env.CURSOR_SIGNING_SECRET;
    if (!key || Buffer.byteLength(key)<32) throw new ServiceUnavailableException({code:'CURSOR_UNAVAILABLE',message:'Cursor signing unavailable'});
    return key;
  }
  private sign(value: string): string { return createHmac('sha256',this.secret()).update(value).digest('base64url'); }
  async events(userId: string, limitQuery?: string, cursor?: string): Promise<{items:Record<string,unknown>[];next_cursor:string|null}> {
    if (limitQuery !== undefined && (typeof limitQuery !== 'string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limitQuery))) invalid('limit must be 1..50');
    const limit = Number(limitQuery ?? 20);
    let page: {user:string;upper:number;time:string;id:string} | undefined;
    if (cursor !== undefined) {
      if (typeof cursor !== 'string' || cursor.length>2048) invalid('Invalid cursor');
      const [value,signature,...extra] = cursor.split('.');
      const expected = this.sign(value), actual = Buffer.from(signature || '');
      if (extra.length || actual.length!==Buffer.byteLength(expected) || !timingSafeEqual(actual,Buffer.from(expected))) invalid('Invalid cursor');
      try { page=JSON.parse(Buffer.from(value,'base64url').toString()); } catch { invalid('Invalid cursor'); }
      if (!page || page.user!==userId || !Number.isInteger(page.upper) || page.upper<0 || typeof page.time!=='string' || !Number.isFinite(Date.parse(page.time)) || !uuid.test(page.id)) invalid('Invalid cursor');
    }
    return this.db.transaction(async c => {
      await this.lockUser(c,userId);
      const upper = page?.upper ?? (await this.preference(c,userId)).revision;
      const rows = await c.query<Record<string,unknown> & {id:string;created_at:string}>(`SELECT id,from_theme_id,from_theme_version,from_name,to_theme_id,to_theme_version,to_name,preference_revision,operation_id,reason,client_platform,client_version,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
        FROM user_theme_switch_events WHERE user_id=$1 AND preference_revision<=$2
        AND ($3::timestamptz IS NULL OR (created_at,id)<($3::timestamptz,$4::uuid)) ORDER BY created_at DESC,id DESC LIMIT $5`,[userId,upper,page?.time ?? null,page?.id ?? null,limit+1]);
      const items = rows.rows.slice(0,limit), last = items.at(-1);
      const value = last && rows.rows.length>limit ? Buffer.from(JSON.stringify({user:userId,upper,time:last.created_at,id:last.id})).toString('base64url') : null;
      return {items,next_cursor:value?`${value}.${this.sign(value)}`:null};
    });
  }
  /** Separate personal JSON copy, preserving the existing business Excel contract. */
  async copy(userId: string): Promise<Record<string,unknown>> {
    return this.db.transaction(async c => {
      await this.lockUser(c,userId);
      return {preference:await this.preference(c,userId),events:(await c.query('SELECT id,from_theme_id,from_theme_version,from_name,to_theme_id,to_theme_version,to_name,preference_revision,operation_id,reason,client_platform,client_version,created_at FROM user_theme_switch_events WHERE user_id=$1 ORDER BY created_at,id',[userId])).rows};
    });
  }
}

@Controller()
export class ThemeController {
  constructor(private readonly themes: ThemeService, private readonly auth: AuthService) {}
  @Header('Cache-Control','private, no-store')
  @Get('themes') list(@Query('platform') platform?: string,@Query('capabilities') caps?: string) { return this.themes.list(platform,caps); }
  @Header('Cache-Control','private, no-store')
  @Get('me/theme') async current(@Headers('authorization') auth?: string) { return this.themes.current((await this.auth.requireUser(auth)).id); }
  @Header('Cache-Control','private, no-store')
  @Put('me/theme') async apply(@Headers('authorization') auth: string|undefined,@Body() body: unknown,@Headers('operation-id') op?: string,@Headers('if-match') match?: string) { return this.themes.apply((await this.auth.requireUser(auth)).id,body,op,match); }
  @Header('Cache-Control','private, no-store')
  @Get('me/theme/events') async events(@Headers('authorization') auth: string|undefined,@Query('limit') limit?: string,@Query('cursor') cursor?: string) { return this.themes.events((await this.auth.requireUser(auth)).id,limit,cursor); }
  @Header('Cache-Control','private, no-store')
  @Get('me/theme/data-copy') async copy(@Headers('authorization') auth?: string) { return this.themes.copy((await this.auth.requireUser(auth)).id); }
}
