import { themeInput, themeRevision, ThemeController, ThemeService } from '../src/themes';
import { AuthService } from '../src/auth';
import { Database } from '../src/database';

describe('theme request contract', () => {
  const input = {theme_id:'default',theme_version:1,client_platform:'mp-weixin',client_version:'1.0.2'};
  it('accepts zero revision and canonicalizes capability sets', () => {
    expect(themeRevision('"0"')).toBe(0);
    expect(themeInput({...input,capabilities:['grid','grid','cards']})).toEqual({...input,reason:'user_apply',capabilities:['cards','grid']});
  });
  it.each([undefined,'0','W/"0"','"-1"','"01"','"2147483647"'])('rejects invalid revision %s', value => { expect(()=>themeRevision(value)).toThrow(); });
  it.each([{user_id:'other'},{theme_id:'../x'},{theme_version:0},{theme_version:2147483648},{client_platform:'system'},{reason:'theme_retired'},{theme_id:'test',reason:'user_restore_default'},{client_version:' '},{capabilities:['bad value']}])('rejects invalid payload %j', patch => {expect(()=>themeInput({...input,...patch})).toThrow();});
  it('authenticates before invoking all private service methods', async () => {
    const auth = {requireUser:jest.fn().mockRejectedValue(new Error('unauthorized'))};
    const themes = {current:jest.fn(),apply:jest.fn(),events:jest.fn(),copy:jest.fn()};
    const controller = new ThemeController(themes as unknown as ThemeService,auth as unknown as AuthService);
    for (const call of [()=>controller.current(),()=>controller.apply(undefined,input,undefined,undefined),()=>controller.events(undefined),()=>controller.copy()]) await expect(call()).rejects.toThrow('unauthorized');
    for (const fn of Object.values(themes)) expect(fn).not.toHaveBeenCalled();
  });
  it('replays a completed result before consulting current preference or release status', async () => {
    const result={changed:true,event_id:'original-event',preference:{theme_id:'test_old',revision:1}};
    const {createHash,randomUUID}=await import('node:crypto');
    const hash=createHash('sha256').update(JSON.stringify(themeInput(input))).digest('hex');
    const query=jest.fn(async (sql:string)=>{
      if(sql.startsWith('SELECT method')) return {rows:[{method:'PUT',path:'/me/theme',request_hash:hash,condition_version:0,status:'completed',result}]};
      if(sql.startsWith('SELECT id FROM users')) return {rowCount:1,rows:[{id:'account'}]};
      if(sql.startsWith('INSERT INTO operations')) return {rows:[]};
      throw new Error('Replay consulted mutable state');
    });
    const service=new ThemeService({transaction:async(work:(c:unknown)=>Promise<unknown>)=>work({query})} as unknown as Database);
    expect(await service.apply('account',input,randomUUID(),'"0"')).toEqual(result);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls.some(([sql]) => sql.includes("FOR NO KEY UPDATE"))).toBe(true);
  });
  it('rejects cross-method reuse of the same operation ID before any mutation', async () => {
    const query=jest.fn(async(sql:string)=>sql.startsWith('SELECT method')?{rows:[{method:'PATCH',path:'/me',request_hash:'different',condition_version:null}]}:{rows:[]});
    const service=new ThemeService({transaction:async(work:(c:unknown)=>Promise<unknown>)=>work({query})} as unknown as Database);
    await expect(service.apply('account',input,'00000000-0000-4000-8000-000000000001','"0"')).rejects.toMatchObject({response:{code:'OPERATION_ID_CONFLICT'}});
    expect(query).toHaveBeenCalledTimes(2);
  });
});
