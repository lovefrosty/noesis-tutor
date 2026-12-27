// Every process sharing this file uses the same enrollment, concurrency and budget checks.
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {existsSync} from 'node:fs';

export const digest = value => createHash('sha256').update(value).digest('hex');
const failure = (status,message) => Object.assign(Error(message), {status});
const hour = 3_600_000;
const day = 24 * hour;

export function positiveInteger(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw Error('Set a positive whole number for ' + name);
  return number;
}
export function fundedSettings(env) {
  if (!env.NOESIS_LEDGER || !isAbsolute(env.NOESIS_LEDGER)) throw Error('Set NOESIS_LEDGER to an absolute persistent database path.');
  const get = (name,fallback) => positiveInteger(env[name] ?? fallback,name);
  const dailyLimit=get('NOESIS_TESTER_DAILY_CALLS');
  return {file:env.NOESIS_LEDGER, dailyLimit,
    pilotDaily:get('NOESIS_PILOT_DAILY_CALLS',dailyLimit*5),
    testerMinute:get('NOESIS_TESTER_MINUTE_CALLS',10), pilotMinute:get('NOESIS_PILOT_MINUTE_CALLS',30),
    testerHour:get('NOESIS_TESTER_HOURLY_CALLS',30), pilotHour:get('NOESIS_PILOT_HOURLY_CALLS',120),
    pilotConcurrent:get('NOESIS_PILOT_CONCURRENT',3),
    testerCents:get('NOESIS_TESTER_CAP_CENTS'), pilotCents:get('NOESIS_PILOT_CAP_CENTS'),
    cost:{tutor:get('NOESIS_TURN_RESERVE_CENTS'),speech:get('NOESIS_SPEECH_RESERVE_CENTS')}};
}

// Operators supply upper rates for their configured model including any premium tiers.
// Do integer arithmetic, ignore discounts and round up once per call.
export function chargeCents({input,output},rates) {
  if (![input,output].every(v=>Number.isSafeInteger(v)&&v>=0)||input+output===0) throw Error('Missing provider usage');
  const units=BigInt(input)*BigInt(positiveInteger(rates.input,'input rate'))+
              BigInt(output)*BigInt(positiveInteger(rates.output,'output rate'));
  return positiveInteger((units+999999n)/1000000n,'charge');
}
export function fundedRates(env,limits) {
  const rates={input:positiveInteger(env.NOESIS_INPUT_CENTS_PER_MILLION,'NOESIS_INPUT_CENTS_PER_MILLION'),
    output:positiveInteger(env.NOESIS_OUTPUT_CENTS_PER_MILLION,'NOESIS_OUTPUT_CENTS_PER_MILLION'),
    overhead:positiveInteger(env.NOESIS_TURN_OVERHEAD_TOKENS,'NOESIS_TURN_OVERHEAD_TOKENS')};
  if (chargeCents({input:rates.overhead,output:1800},rates)>limits.cost.tutor)
    throw Error('Tutor reservation is too small for the configured rates.');
  return rates;
}

export class PilotLedger {
  constructor(file,{existing=false}={}) {
    // A disconnected volume must never silently give the cohort a fresh allowance.
    if (existing && !existsSync(file)) throw Error('Missing pilot ledger. Restore the existing database or initialize an approved new pilot.');
    this.db = new DatabaseSync(file);
    if (existing) {
      const names=new Set(this.db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name));
      const added=['enrollments','dispatches','pilot_control'];
      const oldFormat=!added.some(name=>names.has(name));
      if (!names.has('testers') || !names.has('reservations') || (!oldFormat && !added.every(name=>names.has(name)))) {
        this.db.close();
        throw Error('Incomplete ledger. Restore the pilot database.');
      }
    }
    this.db.exec(`
      PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS testers (hash TEXT PRIMARY KEY, active INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reservations (
        hash TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL, cents INTEGER NOT NULL,
        PRIMARY KEY(hash,day)
      );
      CREATE TABLE IF NOT EXISTS enrollments (
        code TEXT PRIMARY KEY, deadline INTEGER NOT NULL, lifetime INTEGER NOT NULL, active INTEGER NOT NULL,
        bearer TEXT UNIQUE, expires INTEGER, account TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS enrolled_once ON enrollments(account) WHERE active=1;
      CREATE TABLE IF NOT EXISTS pilot_control (
        id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL, fault INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO pilot_control VALUES (1,0,0);
      CREATE TABLE IF NOT EXISTS dispatches (
        id INTEGER PRIMARY KEY, hash TEXT NOT NULL, route TEXT NOT NULL, started INTEGER NOT NULL,
        reserved INTEGER NOT NULL, charged INTEGER NOT NULL, state TEXT NOT NULL, duration INTEGER,
        input_tokens INTEGER, output_tokens INTEGER
      );
      CREATE INDEX IF NOT EXISTS dispatch_start ON dispatches(started);
      CREATE INDEX IF NOT EXISTS dispatch_state ON dispatches(state);
    `);
  }
  close() { this.db.close(); }
  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result=run(); this.db.exec('COMMIT'); return result; }
    catch(error) { this.db.exec('ROLLBACK'); throw error; }
  }
  // Legacy direct enrollment is retained for existing local integrations.
  issue() {
    const token=randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO testers(hash,active) VALUES(?,1)').run(digest(token));
    return token;
  }
  invite({validMs=day,accessMs=14*day,now=Date.now(),previous}={}) {
    const code='study_'+randomBytes(20).toString('base64url');
    if (![validMs,accessMs].every(ms=>Number.isSafeInteger(ms)&&ms>0&&Number.isSafeInteger(now+ms)))
      throw Error('Invalid expiration.');
    return this.transaction(()=>{
      const id=digest(code);
      const account=previous===undefined?id:
        this.db.prepare('SELECT account FROM enrollments WHERE code=? AND active=0').get(previous)?.account;
      if (!account) throw Error('Give a previously revoked invite ID for this tester.');
      this.db.prepare('INSERT INTO enrollments(code,deadline,lifetime,active,account) VALUES(?,?,?,1,?)')
        .run(id,now+validMs,accessMs,account);
      return code;
    });
  }
  exchange(key,now=Date.now()) {
    return this.transaction(()=>{
      const token=randomBytes(32).toString('base64url');
      const row=this.db.prepare(`UPDATE enrollments SET bearer=?, expires=?+lifetime
        WHERE code=? AND active=1 AND deadline>? AND bearer IS NULL RETURNING expires`)
        .get(digest(token),now,key,now);
      if (!row) throw failure(401,'Invalid or expired invite.');
      return {token,expires:row.expires};
    });
  }
  revoke(key) {
    this.transaction(()=>{
      this.db.prepare('UPDATE enrollments SET active=0 WHERE code=? OR bearer=?').run(key,key);
      this.db.prepare('INSERT INTO testers(hash,active) VALUES(?,0) ON CONFLICT(hash) DO UPDATE SET active=0').run(key);
    });
  }
  authorized(key,legacy=new Set(),now=Date.now()) {
    const access=this.db.prepare('SELECT active,bearer,expires FROM enrollments WHERE bearer=? OR code=?').get(key,key);
    if (access) return access.active===1 && access.bearer===key && access.expires>now;
    const row=this.db.prepare('SELECT active FROM testers WHERE hash=?').get(key);
    return row ? row.active===1 : legacy.has(key);
  }
  pause(paused) {
    this.db.prepare('UPDATE pilot_control SET paused=? WHERE id=1').run(paused?1:0);
  }
  status() {
    const switches=this.db.prepare('SELECT paused,fault FROM pilot_control WHERE id=1').get();
    if (!switches) throw failure(503,'Missing accounting state.');
    const totals=this.db.prepare('SELECT COALESCE(SUM(calls),0) calls, COALESCE(SUM(cents),0) cents FROM reservations').get();
    const usage=this.db.prepare(`SELECT COUNT(*) calls,COALESCE(SUM(charged),0) cents,
      COUNT(*) FILTER(WHERE state='running') pending FROM dispatches`).get();
    // Legacy rows may make totals larger than the new dispatch log.
    if (usage.calls>totals.calls || usage.cents>totals.cents) throw failure(503,'Accounting mismatch.');
    return {...switches,...totals,pending:usage.pending};
  }
  // Operate only with the service paused and all workers stopped. Never release a crashed reservation.
  acknowledge() {
    this.transaction(()=>{
      if (!this.status().paused) throw Error('Pause and stop the relay before recovery.');
      this.db.exec("UPDATE dispatches SET state='interrupted' WHERE state='running'; UPDATE pilot_control SET fault=0 WHERE id=1");
    });
  }
  reserve(bearer,route,limits,legacy,now=new Date()) {
    const date=now.toISOString().slice(0,10), started=now.getTime();
    const cents=positiveInteger(limits.cost[route],'reserve');
    return this.transaction(()=>{
      if (!this.authorized(bearer,legacy,started)) throw failure(401,'Revoked');
      const key=this.db.prepare('SELECT account FROM enrollments WHERE bearer=?').get(bearer)?.account??bearer;
      const control=this.status();
      if (control.paused || control.fault) throw failure(503,'Paused');
      const daily=this.db.prepare(`SELECT COALESCE(SUM(calls),0) total,
        COALESCE(SUM(CASE WHEN hash=? THEN calls ELSE 0 END),0) tester FROM reservations WHERE day=?`).get(key,date);
      const total=this.db.prepare('SELECT COALESCE(SUM(cents),0) cents FROM reservations WHERE hash=?').get(key);
      const recent=this.db.prepare(`SELECT COUNT(*) AS cohort, COUNT(*) FILTER(WHERE hash=?) AS tester,
        COUNT(*) FILTER(WHERE started>?) AS cohortMinute, COUNT(*) FILTER(WHERE started>? AND hash=?) AS testerMinute
        FROM dispatches WHERE started>?`).get(key,started-60000,started-60000,key,started-hour);
      const running=this.db.prepare(`SELECT COUNT(*) AS tester FROM dispatches WHERE state='running' AND hash=?`).get(key);
      if (running.tester || control.pending>=(limits.pilotConcurrent??3) ||
          recent.cohortMinute>=(limits.pilotMinute??30) || recent.testerMinute>=(limits.testerMinute??10) ||
          recent.cohort>=(limits.pilotHour??120) || recent.tester>=(limits.testerHour??30) ||
          daily.total>=(limits.pilotDaily??limits.dailyLimit*5) || daily.tester>=limits.dailyLimit ||
          total.cents+cents>limits.testerCents || control.cents+cents>limits.pilotCents)
        throw failure(429,'Quota reached');
      this.db.prepare(`INSERT INTO reservations VALUES(?,?,1,?)
        ON CONFLICT(hash,day) DO UPDATE SET calls=calls+1,cents=cents+excluded.cents`).run(key,date,cents);
      return this.db.prepare(`INSERT INTO dispatches(hash,route,started,reserved,charged,state)
        VALUES(?,?,?,?,?,'running')`).run(key,route,started,cents,cents).lastInsertRowid;
    });
  }
  // Prices and usage are server-side only. Unconfirmed usage never creates a refund.
  finish(id,{state='ok',usage,rates,now=Date.now()}={}) {
    if (!['ok','provider_error','interrupted','policy_error'].includes(state)) throw Error('Unknown outcome');
    const fault=this.transaction(()=>{
      const row=this.db.prepare("SELECT * FROM dispatches WHERE id=? AND state='running'").get(id);
      if (!row) throw Error('Unknown or settled reservation.');
      let charged=row.reserved, fault=false, counts=null;
      if (rates && row.route==='tutor') {
        try {
          charged=chargeCents(usage,rates);
          counts=usage;
          if (charged>row.reserved || usage.output>1800) fault=true;
        } catch {
          // Missing usage on a completed provider call means the pricing contract no longer holds.
          fault=state==='ok'||state==='policy_error';
        }
      }
      if (fault) {
        charged=Math.max(charged,row.reserved);
        this.db.exec('UPDATE pilot_control SET fault=1 WHERE id=1');
      }
      const date=new Date(row.started).toISOString().slice(0,10);
      const result=this.db.prepare('UPDATE reservations SET cents=cents+? WHERE hash=? AND day=?')
        .run(charged-row.reserved,row.hash,date);
      if (result.changes!==1) throw Error('Lost reservation.');
      this.db.prepare(`UPDATE dispatches SET charged=?,duration=?,input_tokens=?,output_tokens=?,state=? WHERE id=?`)
        .run(charged,Math.max(0,now-row.started),counts?.input??null,counts?.output??null,fault?'accounting_error':state,id);
      return fault;
    });
    if (fault) throw failure(503,'Accounting check required.');
  }
}
