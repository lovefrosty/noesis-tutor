const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../App/StudyUI/session.js');
const S=globalThis.NoesisStudy;
const sID='a'.repeat(64),source={id:sID,sha:sID,page:7},rect={x:22,y:50,width:120,height:80};
const crop={image:'data:image/jpeg;base64,YWJj',hash:'b'.repeat(64),rect};
function clock(){
  let now=0,captures=0,sends=0,signals=0;
  const s=S.create('doc/r/7'), gate=new S.Observation(()=>now);
  assert.equal(s.paused,true);
  s.paused=false; // The learner enabled observation for this test.
  const args={s,rev:1,active:true,online:true,region:rect,busy:false,lastEdit:10,
    capture:async()=>{captures++;return crop},send:async()=>{sends++;return {title:'Hint available',body:'Why subtract from both sides?'}},
    valid:()=>true,signal:()=>signals++};
  return {s,args,gate,at:n=>{now=n},counts:()=>[captures,sends,signals]};
}
test('sampling respects the first two minutes, active changes, empties and crop digest',async()=>{
  const c=clock();c.at(119999);await c.gate.sample(c.args);assert.deepEqual(c.counts(),[0,0,0]);
  c.at(120000);
  for(const override of [{active:false},{online:false},{busy:true},{region:null},{lastEdit:null}])await c.gate.sample({...c.args,...override});
  c.s.paused=true;await c.gate.sample(c.args);c.s.paused=false;assert.deepEqual(c.counts(),[0,0,0]);
  await c.gate.sample(c.args);assert.deepEqual(c.counts(),[1,1,1]);
  c.at(240000);await c.gate.sample(c.args);assert.deepEqual(c.counts(),[1,1,1]);
  await c.gate.sample({...c.args,rev:2});assert.deepEqual(c.counts(),[2,1,1]);
  c.at(360000);await c.gate.sample({...c.args,rev:3,lastEdit:355000,capture:async()=>null});assert.deepEqual(c.counts(),[2,1,1]);
  assert.equal(JSON.stringify(c.s).includes(crop.image),false);
});
test('one pending observer; switching the problem discards its hint',async()=>{
  const c=clock();c.at(120000);
  let finish,entered;const waiting=new Promise(r=>entered=r);
  const result=new Promise(r=>finish=r);
  const run=c.gate.sample({...c.args,send:()=>{entered();return result}});await waiting;
  await c.gate.sample(c.args);assert.equal(c.counts()[0],1);
  S.add(c.s,S.algebra(1));finish({title:'Hint available',body:'stale'});await run;assert.equal(c.counts()[2],0);
});
test('an obsolete ink revision or pause suppresses pending hint',async()=>{
  for(const invalidate of ['edit','pause']){
    const c=clock();c.at(120000);let current=true;
    await c.gate.sample({...c.args,valid:()=>current,send:async()=>{if(invalidate==='edit')current=false;else c.s.paused=true;return {title:'Hint available',body:'stale'}}});
    assert.equal(c.counts()[2],0);
  }
});
test('observation uses only the selected crop and omits conversation history',()=>{
  const state=S.create('page-key'), tag=S.stamp(state,44);
  S.record(state,tag,'question','Previous question');
  const request=S.payload(state,tag,'observe',source,crop,'',{changes:985});
  assert.deepEqual(request.history,[]);
  assert.equal(request.context.image,crop.image);
  assert.equal(request.context.pageImage,'');
  assert.equal(JSON.parse(request.context.text).changes,99);
  S.add(state,S.algebra(1));
  assert.throws(()=>S.payload(state,tag,'ask',source,crop,'stale'));
});
test('original response, solution exposure, correction, judgment and later review preserve provenance',()=>{
  const s=S.create('doc/r/7'),t=S.stamp(s,3);
  S.record(s,t,'attempt','x=7',{operation:'submit-1'});S.record(s,t,'attempt','x=7',{operation:'submit-1'});
  S.record(s,t,'solution',S.current(s).solution);S.record(s,t,'correction','x=4');S.record(s,t,'explanation','Subtract 3 from both sides.');
  S.record(s,t,'judgment','Supported correction');const p=S.current(s);const id=p.events.at(-1).id;
  S.review(s,t,id,100);const review=p.review;S.review(s,t,id,5000);
  assert.equal(review,p.review);assert.equal(review.due,86400100);
  assert.equal(p.events[0].text,'x=7');assert.equal(p.events.length,5);assert.equal(S.assisted(p),true);
  S.add(s,S.algebra(1));assert.notEqual(S.current(s).prompt,p.prompt);assert.equal(S.current(s).events.length,0);assert.equal(S.assisted(S.current(s)),false);
});
test('saved learning graph retains practice, original work, assistance and later review provenance',()=>{
  const state=S.create('local-writing-pad'), t=S.stamp(state,4);
  S.record(state,t,'attempt','First attempt',{operation:'try1',assistance:'unaided'});
  S.record(state,t,'solution','Shown steps');
  S.record(state,t,'judgment','Supported correction',{submission:'try1'});
  const original=S.current(state), [attempt,,judgment]=original.events;
  S.review(state,t,judgment.id,100);
  S.practice(state,S.algebra(1),t);
  const graph=S.learningGraph(JSON.parse(JSON.stringify(state)));
  assert.ok(graph.nodes.some(n=>n.id===attempt.id && n.assistance==='unaided'));
  for(const [from,to,kind] of [[judgment.id,attempt.id,'assesses'],[judgment.id,original.review.id,'scheduled'],[S.current(state).id,original.id,'practiceOf']]){
    assert.ok(graph.edges.some(e=>e.from===from&&e.to===to&&e.kind===kind));
  }
  assert.equal(new Set(graph.nodes.map(n=>n.id)).size,graph.nodes.length);
});

test('quiet prediction separates the suggested learner question from the requested hint',async()=>{
  const c=clock(),signals=[];c.at(120000);
  await c.gate.sample({...c.args,send:async()=>({title:'Hint available',body:'Possible question: Why subtract three?\nUndo the constant on each side.'}),signal:(...s)=>signals.push(s)});
  assert.deepEqual(signals,[['Undo the constant on each side.','Why subtract three?']]);
  assert.deepEqual(c.s.problems[0].events,[]);
});

test('reference and graph evidence are bounded to an explicit turn on this problem',()=>{
  const state=S.create('page'), t=S.stamp(state,3), problem=S.current(state);
  problem.reference={locator:'Handout p2',text:'A'.repeat(700)};
  S.record(state,t,'attempt','learner '+ 'x'.repeat(202));
  S.record(state,t,'solution','prior help');
  S.record(state,t,'explanation','own reasoning');
  const ask=S.payload(state,t,'explain',source,crop,'Why?'), observe=S.payload(state,t,'observe',source,crop,'');
  assert.equal(ask.study.reference.text.length,500);
  assert.equal(ask.study.evidence.length,3);assert(ask.study.evidence.every(e=>e.length<=200));
  assert.equal(observe.study.evidence,undefined);assert.equal(observe.study.reference,undefined);
  S.add(state,S.algebra(1));
  const fresh=S.payload(state,S.stamp(state,3),'ask',source,crop,'Why?');
  assert.deepEqual(fresh.study.evidence,[]);assert.equal(fresh.study.reference,undefined);
});

test('changed-cue review and same-problem retry cannot be confused in the graph',()=>{
  const state=S.create('page'), original=S.current(state);
  const fresh=S.reviewProblem(state,original);assert.notEqual(original.prompt,fresh.prompt);
  assert.equal(fresh.reviewOf,original.id);assert.equal(fresh.reviewCue,'changed example');
  S.add(state,fresh);
  assert.equal(S.learningGraph(state).edges.find(e=>e.from===fresh.id&&e.kind==='reviewOf').cue,'changed example');
  const handout=S.problem('Explain this recorded outcome.');
  const repeat=S.reviewProblem(state,handout);
  assert.equal(repeat.prompt,handout.prompt);assert.equal(repeat.reviewCue,'same problem');
});

test('new sample starts with the projection handout and independent evidence',()=>{
  const first=S.current(S.create('local-writing-pad','projection'));
  assert.equal(first.sampleID,'closest-point.v1');
  assert.equal(first.topic,'Orthogonal projection');
  assert.equal(S.assisted(first),false);
  assert.deepEqual(first.events,[]);
  assert.equal(S.current(S.create('blank',false)).topic,undefined);
  assert.match(S.current(S.create('legacy',true)).prompt,/Solve 2x/);
});

test('an explicitly shared figure stays bounded with a pinned passage and is absent from quiet observations',()=>{
  const s=S.create('model',false), t=S.stamp(s,4);
  const passage={locator:'Class handout · p. 8',text:'Teacher notation '+ 'a'.repeat(482)};
  S.current(s).reference=passage;
  const figure={locator:'Model · Cycles and decay',text:'Recurrence modulus r = 0.75',token:'private-token-for-stale-playback'};
  const context={figure,turnID:'turn',attemptID:'attempt',captureScope:'visible step'};
  const sent=S.payload(s,t,'ask',source,crop,'Why?',context);
  assert.match(sent.study.reference.locator,/Class handout · p. 8 \/ Model · Cycles/);
  assert.match(sent.study.reference.text,/^Teacher notation/);
  assert.match(sent.study.reference.text,/Recurrence modulus r = 0.75/);
  assert(sent.study.reference.text.length<=500);
  assert(!JSON.stringify(sent).includes(figure.token));
  assert.deepEqual(S.current(s).reference,passage);
  assert.deepEqual(S.payload(s,t,'ask',source,crop,'Why?',{}).study.reference,passage);
  const background=S.payload(s,t,'observe',source,crop,'',context);
  assert(!JSON.stringify(background).includes(figure.text));
  assert(!JSON.stringify(background).includes(figure.locator));
  s.evaluation={id:'closed'};
  assert.throws(()=>S.payload(s,t,'ask',source,crop,'Why?',context),/disabled/);
});
test('an imported exercise inherits its actual help, without matching other symbols or a later selection',()=>{
  const s=S.create('sheet',false),t=S.stamp(s,1);
  const text='Question 1\nFind the slope with x fixed.\nUse x₁ = 3.';
  const evidence={reference:{locator:'Calculus · p. 1',text}};
  for(const kind of ['question','attempt','worksheet'])S.record(s,t,kind,'', {evidence});
  assert.equal(S.previousHelp(s,text),null);
  S.record(s,t,'hint','Which factor changes?',{evidence});
  const hint=S.current(s).events.at(-1);
  S.current(s).reference={locator:'Calculus · p. 2',text:'A different exercise.'};
  assert.equal(S.previousHelp(s,text.replaceAll('\n','  ')),hint);
  assert.equal(S.previousHelp(s,'Find the slope with x fixed.',evidence.reference),hint);
  assert.equal(S.previousHelp(s,'Find the slope with x fixed. Use x₁ = 3.',evidence.reference),hint);
  assert.equal(S.previousHelp(s,'Find the slope with x fixed.',{locator:'Other page',text}),null);
  assert.equal(S.previousHelp(s,'Find the slope',evidence.reference),null);
  for(const different of ['A different exercise.','the slope',text.replace('x₁','x1'),text.replace('x fixed','X fixed'),text.replace('3','−3')]){
    assert.equal(S.previousHelp(s,different),null);
  }
});

test('paused lecture focuses an explicit question while keeping the notebook intact',()=>{
  const s=S.create('lecture',false), t=S.stamp(s,4);
  const p=S.current(s);p.prompt='Differentiate the sigmoid.';
  const figure={locator:'Lecture · Laplace',text:'Step 1 · f(t) = 3t²',token:'only-for-local-playback'};
  const context={figure,turnID:'turn',attemptID:'attempt',captureScope:'visible step'};
  const turn=S.payload(s,t,'ask',source,crop,'How would I estimate the area?',context);
  assert.match(turn.study.goal,/^Active view: Lecture · Laplace/);
  assert.match(turn.study.goal,/prediction/);
  assert.equal(turn.study.reference.text,figure.text);
  assert(!JSON.stringify(turn).includes(figure.token));
  assert.equal(p.prompt,'Differentiate the sigmoid.');
  assert.equal(S.payload(s,t,'ask',source,crop,'What next?',{}).study.goal,p.prompt);
  assert(!JSON.stringify(S.payload(s,t,'observe',source,crop,'',context)).includes('Laplace'));
});
