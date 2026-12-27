// Entirely synthetic. No enrollment, provider key, audio or device needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PilotLedger,digest,chargeCents,fundedRates} from '../service/ledger.mjs';
import {openAI} from '../service/openai.mjs';
import {createTutorServer} from '../service/tutor.mjs';

const limits={dailyLimit:10,pilotDaily:20,testerCents:25,pilotCents:40,cost:{tutor:10,speech:2}};
const rates={input:100,output:500,overhead:1024};
const image=Buffer.from('a synthetic crop');
const turn=(scope={},evidence=[])=>({
  action:'ask',task:'question',question:'Why choose this method?',history:[],
  study:{goal:'A synthetic exercise.',evidence},
  context:{pageImage:'',documentId:'e'.repeat(64),page:2,contentHash:digest(image),
    image:'data:image/jpeg;base64,'+image.toString('base64'),text:JSON.stringify(scope)}
});
function ledger(t,file=':memory:') {
  const db=new PilotLedger(file);
  t.after(()=>db.close());
  return db;
}
async function fixture(t,options={}) {
  const db=ledger(t);
  let calls=0;
  const server=createTutorServer({ledger:db,limits,rates,model:'synthetic',async *generate({recordUsage}){
    calls++;recordUsage({input:300,output:40});yield 'Which term would change?';
  },...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const post=(route,token,body={})=>fetch('http://127.0.0.1:'+server.address().port+'/v1/'+route,
    {method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(body)});
  return {db,post,count:()=>calls};
}
test('one code redeems exactly once, cannot directly fund a turn and revokes the exchanged bearer',async t=>{
  const {db,post,count}=await fixture(t),code=db.invite();
  assert.equal((await post('pair',code)).status,401);
  assert.equal((await post('tutor',code,turn())).status,401);
  const replies=await Promise.all([post('pair',code,{exchange:true}),post('pair',code,{exchange:true})]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,401]);
  const paired=replies.find(r=>r.status===200);
  assert.equal(paired.headers.get('cache-control'),'no-store');
  const {token,expires}=await paired.json();
  assert.notEqual(token,code);assert.ok(expires>Date.now());
  assert.equal((await post('pair',code,{exchange:true})).status,401);
  assert.deepEqual(await (await post('pair',token)).json(),{paired:true,speech:false});
  assert.match(await (await post('tutor',token,turn())).text(),/Which term/);
  db.revoke(digest(code));
  assert.equal((await post('tutor',token,turn())).status,401);
  const beforeUse=db.invite();db.revoke(digest(beforeUse));
  assert.equal((await post('pair',beforeUse,{exchange:true})).status,401);
  assert.equal(count(),1);
  const records=JSON.stringify(['enrollments','dispatches','reservations','testers'].map(table=>db.db.prepare('SELECT * FROM '+table).all()));
  for(const sensitive of [token,code,turn().question,turn().study.goal,turn().context.image,'Which term'])assert.ok(!records.includes(sensitive));
});
test('deadline applies before exchange and bearer lifetime begins at redemption',t=>{
  const db=ledger(t),start=1735027200000;
  const invite=()=>digest(db.invite({now:start,validMs:500,accessMs:2000}));
  assert.throws(()=>db.exchange(invite(),start+500),{status:401});
  const pass=db.exchange(invite(),start+499),key=digest(pass.token);
  assert.equal(pass.expires,start+2499);
  assert.ok(db.authorized(key,new Set(),pass.expires-1));
  assert.ok(!db.authorized(key,new Set(),pass.expires));
  assert.throws(()=>db.reserve(key,'tutor',limits,new Set(),new Date(pass.expires)),{status:401});
  assert.equal(db.status().calls,0);
});
test('pilot bounds and unaided mode reject requests before reservation and provider work',async t=>{
  const {db,post,count}=await fixture(t),token=db.issue();
  const scope={turnID:'turn',attemptID:'attempt',captureScope:'viewport'};
  const observation='2026-12-01 · unaided · learner supplied a sign';
  for(const body of [
    {...turn(),evaluation:true},turn({...scope,evaluation:true}),turn(scope,['undated']),
    turn(scope,Array(3).fill(observation)),turn(scope,[observation+'X'.repeat(200)]),
    turn({...scope,overflow:'X'.repeat(5000)}),
    {...turn(),context:{...turn().context,text:'{'}}]) {
    assert.equal((await post('tutor',token,body)).status,400);
  }
  assert.equal(db.status().calls,0);
  assert.match(await (await post('tutor',token,turn(scope,[observation,observation]))).text(),/Which term/);
  assert.match(await (await post('tutor',token,turn({},['a','b','c']))).text(),/Which term/);
  assert.equal(count(),2);
});
test('rolling minute, hour and daily cohort limits apply to every route and each tester',t=>{
  const db=ledger(t),a=digest(db.issue()),b=digest(db.issue()),c=digest(db.issue());
  const limitsHere={...limits,testerMinute:1,pilotMinute:2,testerHour:2,pilotHour:3,dailyLimit:3,pilotDaily:5,
    testerCents:100,pilotCents:100};
  const attempt=(hash,s,route='speech')=>{
    const id=db.reserve(hash,route,limitsHere,new Set(),new Date(Date.UTC(2026,11,10,0,0,s)));
    db.finish(id);
  };
  const deny=(hash,s)=>assert.throws(()=>attempt(hash,s),{status:429});
  attempt(a,0,'tutor');deny(a,59);attempt(b,59);deny(c,59);
  attempt(a,60);deny(a,120);deny(c,120);
  attempt(a,3600);deny(a,7300);attempt(c,7300);deny(b,7500);
  attempt(a,86400);
  assert.equal(db.status().calls,6);
});
test('simultaneous workers cannot bypass the in-flight or spending ceilings, even after restart',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pilot-')),file=join(dir,'test.sqlite');
  const db=new PilotLedger(file),worker=new PilotLedger(file);
  t.after(()=>{worker.close();rmSync(dir,{recursive:true,force:true});});
  const a=digest(db.issue()),b=digest(db.issue()),c=digest(db.issue());
  const cap={...limits,pilotConcurrent:2,testerCents:10,pilotCents:25};
  const pending=db.reserve(a,'tutor',cap);
  assert.throws(()=>worker.reserve(a,'speech',cap),{status:429});
  const other=worker.reserve(b,'tutor',cap);
  assert.throws(()=>db.reserve(c,'speech',cap),{status:429});
  db.finish(pending);db.close();
  const next=new PilotLedger(file);
  try {
    assert.throws(()=>next.reserve(a,'speech',cap),{status:429});
    assert.throws(()=>next.reserve(c,'tutor',cap),{status:429});
    assert.throws(()=>next.acknowledge(),/Pause/);
    next.pause(true);
    assert.throws(()=>worker.reserve(c,'speech',cap),{status:503});
    next.acknowledge();
    assert.throws(()=>worker.finish(other),/settled/);
    assert.equal(next.status().cents,20);
    next.pause(false);
    next.finish(next.reserve(c,'speech',cap));
    assert.equal(next.status().cents,22);
  } finally {next.close();}
});
test('valid completed provider usage refunds once and preserves calls, with integer ceiling pricing',async t=>{
  assert.throws(()=>fundedRates({},limits),/INPUT/);
  assert.equal(chargeCents({input:10000,output:1},rates),2);
  const stream=openAI('synthetic','fixture',async()=>{
    const events=[{type:'response.output_text.delta',delta:'Which term would change?'},
      {type:'response.completed',response:{usage:{input_tokens:1234,output_tokens:33}}}];
    return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''));
  });
  const {db,post}=await fixture(t,stream);
  const token=db.issue();
  assert.match(await (await post('tutor',token,turn())).text(),/Which term/);
  const row=db.db.prepare('SELECT * FROM dispatches').get();
  assert.equal(row.input_tokens,1234);assert.equal(row.output_tokens,33);
  assert.equal(row.reserved,10);assert.equal(row.charged,1);assert.ok(row.duration>=0);
  assert.throws(()=>db.finish(row.id),/settled/);
  assert.deepEqual(db.status(),{paused:0,fault:0,calls:1,cents:1,pending:0});
});
test('missing usage and excess charges freeze funded work without exposing the reply',async t=>{
  for (const counts of [undefined,{input:100000,output:1500}]) {
    let calls=0;
    const {db,post}=await fixture(t,{async *generate({recordUsage}){calls++;recordUsage(counts);yield 'Hidden response.';}});
    const token=db.issue();
    const result=await (await post('tutor',token,turn())).text();
    assert.match(result,/paused/);assert.doesNotMatch(result,/Hidden/);
    assert.equal(db.status().fault,1);
    assert.equal(db.status().cents,counts?11:10);
    db.pause(false);
    assert.equal((await post('tutor',token,turn())).status,503);
    assert.equal(calls,1);
  }
});
test('small reserve, service pause, and settlement I/O failure each close the paid path',async t=>{
  const {db,post,count}=await fixture(t),token=db.issue();
  const large={...turn(),history:Array(8).fill({role:'user',content:'汉'.repeat(1900)})};
  const guarded=await fixture(t,{rates:{...rates,input:300}});
  assert.equal((await guarded.post('tutor',guarded.db.issue(),large)).status,413);
  assert.equal(guarded.count(),0);
  db.pause(true);
  assert.equal((await post('tutor',token,turn())).status,503);
  assert.equal(count(),0);
  db.pause(false);
  db.db.exec("CREATE TRIGGER fail BEFORE UPDATE ON dispatches BEGIN SELECT RAISE(FAIL,'fixture'); END");
  const text=await (await post('tutor',token,turn())).text();
  assert.doesNotMatch(text,/Which term/);
  assert.equal(db.status().cents,10);assert.equal(db.status().pending,1);
  assert.equal((await post('tutor',db.issue(),turn())).status,503);
  assert.equal(count(),1);
});
test('interrupted provider work retains the full reservation and releases the slot',async t=>{
  const {db,post}=await fixture(t,{async *generate(){yield 'partial';throw Error('synthetic failure');}});
  const reply=await (await post('tutor',db.issue(),turn())).text();
  assert.doesNotMatch(reply,/partial|synthetic/);
  assert.equal(db.status().pending,0);
  assert.equal(db.status().cents,10);
  assert.equal(db.db.prepare('SELECT state FROM dispatches').get().state,'provider_error');
});

test('live ledger refuses a missing disk and preserves pre-upgrade reservations',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pilot-schema-')),file=join(dir,'test.sqlite');
  const open=()=>new PilotLedger(file,{existing:true});
  assert.throws(open,/Missing pilot ledger/);
  const old=new PilotLedger(file),a=digest(old.issue());
  old.db.exec("DROP TABLE enrollments; DROP TABLE dispatches; DROP TABLE pilot_control");
  old.db.prepare('INSERT INTO reservations(hash,day,calls,cents) VALUES(?,?,?,?)').run(a,'2026-12-01',1,20);
  old.close();
  const upgraded=open();
  t.after(()=>{upgraded.close();rmSync(dir,{recursive:true,force:true});});
  assert.equal(upgraded.status().cents,20);
  assert.throws(()=>upgraded.reserve(a,'tutor',limits),{status:429});
  upgraded.finish(upgraded.reserve(a,'speech',limits));
  upgraded.db.exec('DELETE FROM reservations');
  assert.throws(()=>upgraded.reserve(a,'speech',limits),{status:503});
});

test('replacement invite keeps lifetime cap, call count and in-flight work for the same tester',t=>{
  const db=ledger(t),first=digest(db.invite()),a=digest(db.exchange(first).token);
  const adjusted={...limits,testerCents:10};
  const work=db.reserve(a,'tutor',adjusted);
  assert.throws(()=>db.invite({previous:first}),/revoked/);
  db.revoke(first);
  const next=digest(db.invite({previous:first})),b=digest(db.exchange(next).token);
  assert.throws(()=>db.invite({previous:first}),/UNIQUE/);
  assert.throws(()=>db.reserve(b,'speech',adjusted),{status:429});
  db.finish(work);
  assert.throws(()=>db.reserve(b,'speech',adjusted),{status:429});
  assert.equal(db.status().calls,1);
});

test('guided pilot turns leave the operation to the learner without changing explicit solutions or legacy requests',async t=>{
  const prompts=[];
  const {db,post}=await fixture(t,{async *generate({system,plan,recordUsage}){
    prompts.push(system);
    recordUsage({input:600,output:70});
    const body='Which operation accounts for the sign?';
    yield plan.structured?JSON.stringify({title:'Clarify',body}):body;
  }});
  const code=db.invite(),{token}=await (await post('pair',code,{exchange:true})).json();
  for(const action of ['check','ask','steps','explain',null]){
    const data=turn(action?{turnID:'u1',attemptID:'a1'}:{});
    if(action)data.action=action;
    const response=await post('tutor',token,data);
    assert.equal(response.status,200);assert.match(await response.text(),/Which operation/);
  }
  assert.equal(prompts.length,5);
  for(const system of prompts.slice(0,2)){
    assert.match(system,/Leave the calculation and its conclusion open/);
    assert.match(system,/Do not supply the repaired expression/);
  }
  assert.match(prompts[0],/Reserve Try again/);
  assert.doesNotMatch(prompts[1],/Reserve Try again/);
  for(const system of prompts.slice(2))assert.doesNotMatch(system,/Leave the calculation/);
});
