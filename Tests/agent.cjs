// Exercise the actual iPad tutor UI. The bridge emulates edit timestamps and
// responses. No device permissions, network connection or provider required.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {planTurn}=require('../App/StudyUI/tutor-policy.js');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
  try {
    const page=await browser.newPage({viewport:{width:330,height:580},offline:true,colorScheme:'dark'});
    const errors=[],calls=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url())});
    const home=pathToFileURL(path.resolve(__dirname,'../App/StudyUI/index.html')).href;
    let direct=false,revision=1,lastEdit=null,saved=null,source=null,summary=null,writing=false;
    const crop=ch=>({rect:{x:10,y:12,width:100,height:80},revision,hash:ch.repeat(64),image:'data:image/jpeg;base64,YWJj'});
    await page.exposeFunction('fixture',async({action,...args})=>{
      calls.push(action);
      if(action==='load')return {direct,key:'lab',pilot:true,sample:false,source,state:saved};
      if(action==='metrics')return {active:true,online:true,revision,lastEdit,writing,changes:revision};
      if(action==='summary')summary=args;
      if(action==='save')saved=JSON.parse(args.snapshot);
      if(action==='capture')return crop('c');
      if(action==='circle')return crop('b');
      if(action==='request'){
        requests.push(args);
        return {source:{documentId:source.id,page:source.page,contentHash:args.body.context.contentHash},model:'fixture',
          policy:planTurn(args.body).receipt,result:direct?JSON.stringify({title:'Hint available',body:'Which term changes?'}):{title:'Hint available',body:'Which term depends on this weight?'}};
      }
      return true;
    });
    await page.addInitScript(()=>window.webkit={messageHandlers:{study:{postMessage:v=>window.fixture(v)}}});
    page.setDefaultTimeout(5000);
    await page.clock.install();
    const tap=id=>page.locator('#'+id).click(),menu=async id=>{await tap('tools>summary');await tap(id)};
    const on=id=>page.locator('#'+id).isVisible();
    const tick=()=>page.evaluate(()=>studyEvent('tick',true));
    const write=async()=>{lastEdit=await page.evaluate(()=>Date.now());await page.evaluate(n=>studyEvent('revision',n),++revision)};
    await page.goto(home);
    await menu('chooseLesson');await tap('topics button:first-child');await menu('agent');
    if(process.argv.includes('--preview'))await page.screenshot({path:'dist/agent.png'});
    await tap('localAgent');await page.locator('#agentStrip').waitFor();
    await page.clock.fastForward(15000);await tick();assert(!await on('showCue'));
    await write();await tick();assert(!await on('showCue'));
    writing=true;await page.clock.fastForward(11000);await tick();assert(!await on('showCue'));
    writing=false;await tick();assert(await on('showCue'));
    assert.equal(saved.problems.at(-1).events.length,0);
    await write();assert(!await on('showCue'));
    await page.clock.fastForward(65000);await tick();await tap('showCue');
    await page.locator('article[data-kind=hint]').waitFor();
    const hint=saved.problems.at(-1).events.at(-1);
    assert.equal(hint.assistance,'assisted');assert.match(hint.text,/dot product/);
    assert.equal(hint.evidence.crop,null);
    assert(!calls.some(a=>['voice','capture','viewport','request','listen'].includes(a)));
    await page.reload();await page.locator('#history article').waitFor();assert(!await on('agentStrip'));
    await menu('agent');await tap('localAgent');await menu('alone');await page.locator('#locked').waitFor();
    await write();await page.clock.fastForward(125000);await tick();assert(!await on('showCue'));
    assert.equal(requests.length,0);
    console.log('Local prompt followed new work, respected pen-up, invalidation, cooldown, explicit reveal, reload and Try alone.');
    saved=null;source={id:'a'.repeat(64),sha:'a'.repeat(64),page:1,local:true};
    await page.reload();await menu('agent');assert(!await on('inkAgent'));
    await tap('closeCard');await menu('privacy');await tap('connect');
    await menu('agent');await tap('agentCircle');await page.locator('#preview').waitFor();
    await write();await page.clock.fastForward(125000);await tick();assert.equal(requests.length,0);
    await menu('agent');await tap('inkAgent');await page.locator('#agentStrip').waitFor();
    await write();await page.clock.fastForward(125000);await tick();await page.locator('#showCue').waitFor();
    assert.equal(requests.length,1);assert.equal(requests[0].body.context.contentHash,'c'.repeat(64));
    assert.deepEqual(requests[0].body.history,[]);assert.equal(requests[0].body.study.reference,undefined);
    assert(summary.hint);
    await page.evaluate(()=>studyEvent('hint',true));assert.equal(requests.length,1);
    assert.match(saved.problems.at(-1).events.at(-1).text,/depends/);
    await tap('agentStop');await write();await page.clock.fastForward(125000);await tick();
    assert.equal(requests.length,1);assert.deepEqual(errors,[]);
    console.log('Live mode required separate consent, selection and start. A cue without a suggested question opened with no duplicate call.');
    direct=true;saved=null;requests.length=0;
    await page.reload();await menu('agent');await tap('agentConsent');
    assert.match(await page.locator('#sharingNote').innerText(),/OpenRouter/);
    assert(!await page.locator('#shareInk').isChecked());
    await tap('shareInk');await tap('connect');await tap('agentCircle');
    await page.locator('#inkAgent').waitFor();
    await write();await page.clock.fastForward(125000);await tick();assert.equal(requests.length,0);
    await tap('inkAgent');await write();await page.clock.fastForward(125000);await tick();
    await page.locator('#showCue').waitFor();await tap('showCue');
    assert.equal(requests.length,1);
    assert.equal(requests[0].plan.receipt.skill,'observe');
    assert.match(requests[0].plan.system,/Hint available/);
    assert.deepEqual(requests[0].body.history,[]);
    await page.locator('article[data-kind=hint]').waitFor();
    assert.equal(saved.problems.at(-1).events.at(-1).text,'Which term changes?');
    await page.reload();await menu('agent');assert(!await on('inkAgent'));
    await write();await page.clock.fastForward(125000);await tick();
    assert.equal(requests.length,1);assert.deepEqual(errors,[]);
    console.log('Direct account passed: consent off by default, guided circle, explicit start, validated JSON prompt and no automatic restart.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
