// Synthetic end-to-end transport, with deterministic provider and microphone edges.
// Runs the exact bundled scripts and local HTTP relay. Never reads pairing files.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {randomBytes,createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {lessons}=require('../App/StudyUI/coach.js');
const hash=b=>createHash('sha256').update(b).digest('hex');
const file=name=>pathToFileURL(path.resolve(__dirname,'../App/StudyUI/',name)).href;
(async()=>{
  const {createTutorServer}=await import('../service/tutor.mjs');
  const credential=randomBytes(32).toString('hex');
  let providerCalls=0,waitFor=null,pageReference=null,figure=null;
  const server=createTutorServer({model:'synthetic',tokenHashes:new Set([hash(credential)]),
    // Several study sessions run back to back in this synthetic minute.
    // The production budget and default rates are tested in pilot-relay.
    limits:{dailyLimit:60,testerMinute:14,testerCents:60,pilotCents:60,cost:{tutor:1}},
    async *generate({plan,messages}){
      providerCalls++;
      const [text,image]=messages.at(-1).content;
      assert.match(text.text,/Original problem/);
      assert(image.source.data);
      if(plan.skill==='worksheet')yield JSON.stringify({title:'Practice',body:'Work these on paper.',items:lessons[0].questions});
      else if(plan.skill==='check')yield JSON.stringify({title:'Clarify',body:'Which subscript is on your second line?'});
      else yield 'Which feature does that weight multiply?';
    }});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined});
    const page=await browser.newPage({viewport:{width:320,height:690},colorScheme:'dark'});
    page.setDefaultTimeout(4500);
    const errors=[],calls=[],speech=[],sheets=[],web=[],models=[],ends=[];
    let saved=null,exam=null,rev=8,voiceID=null,consent=false,fail=false,writing=false,recapture=false;
    const source={id:'c'.repeat(64),sha:'c'.repeat(64),page:1,local:true};
    page.on('pageerror',e=>errors.push(e.message));
    await page.exposeFunction('bridge',async({action,...a})=>{
      switch(action){
        case 'load':consent=false;return {key:'fixture',pilot:true,tools:{voice:true},source,sample:false,state:saved,evaluation:exam,
          speech:{enabled:false,choice:'default',choices:[{id:'default',label:'System voice'}]},
          catalog:lessons.map(l=>({id:l.id,title:l.title,note:'Public topic'}))};
        case 'grant':consent=a.enabled;return true;
        case 'metrics':return {active:true,revision:rev,online:true,writing};
        case 'save':saved=JSON.parse(a.snapshot);return true;
        case 'voice':voiceID=a.id;return true;
        case 'endIfQuiet':ends.push(a);return ends.length===1?'waiting':'finishing';
        case 'listen':speech.push(a);return true;
        case 'sheet':sheets.push(a.sheet);return true;
        case 'model':models.push(a.id);return true;
        case 'beginEvaluation':exam=a.attempt;return true;
        case 'visibleReference':return pageReference;
        case 'publicTopic':web.push(a);return true;
        case 'viewport':{
          assert(consent&&!exam&&!writing);
          if(recapture){recapture=false;rev++;throw Error('Stroke arrived');}
          const bytes=Buffer.from('fixture ink '+rev);
          return {...(figure?{figure}:{reference:pageReference||{locator:'Handout · p. 2',text:'Original problem'}}),crop:{image:'data:image/jpeg;base64,'+bytes.toString('base64'),
            revision:rev,hash:hash(bytes),rect:{x:4,y:2,width:160,height:40}}};
        }
        case 'request':{
          assert(consent&&!exam);calls.push(a);
          if(fail)throw Error('Simulated disconnect');
          const result=await fetch('http://127.0.0.1:'+server.address().port+'/v1/tutor',{method:'POST',
            headers:{authorization:'Bearer '+credential},body:JSON.stringify(a.body)});
          if(!result.ok)throw Error('Unexpected HTTP '+result.status);
          const data=(await result.text()).trim().split('\n').map(JSON.parse).at(-1).final;
          if(waitFor)await waitFor;
          return data;
        }
        default:return true;
      }
    });
    await page.addInitScript(()=>{window.webkit={messageHandlers:{study:{postMessage:v=>window.bridge(v)}}};});
    const locate=async id=>{
      const item=page.locator('#'+id);
      if(await item.evaluate(el=>!!el.closest('#tray'))){
        if(!await page.locator('#tools').evaluate(el=>el.open))await page.locator('#tools>summary').click();
        if(await item.evaluate(el=>!!el.closest('#studyActions'))&&!await page.locator('#studyActions').evaluate(el=>el.open))
          await page.locator('#studyActions>summary').click();
      }
      return item;
    };
    const click=async id=>(await locate(id)).click();
    const fill=async text=>{if(await page.locator('#tools').evaluate(el=>el.open))await page.locator('#tools>summary').click();await page.locator('#draft').fill(text);};
    const until=async code=>{
      try{
        for(let k=0;k<100;k++){
          if(await page.evaluate('Boolean('+code+')'))return;
          await page.waitForTimeout(40);
        }
        throw Error('timeout');
      }
      catch(e){throw Error(e.message+' '+code+' — '+await page.locator('main').innerText()+' / '+errors.join(', '));}
    };
    async function finish(help=false,strokes=3){
      assert(exam);const id=exam.id;
      assert(await page.evaluate(v=>studyEvent('finishEvaluation',v),{id,help,strokes,file:'Practice.pdf'}));
      exam=null;
    }
    await page.goto(file('index.html'));await until('!!state');
    assert.match(await page.locator('#study').innerText(),/Follow my writing/);
    assert.equal(await page.locator('#study button:visible').count(),4);
    assert.equal(await page.locator('#draft').getAttribute('placeholder'),'Ask the tutor');
    pageReference={locator:'Task · p. 1',text:'What is the period of the orbit?'};
    await click('alone');await until("!$('goalEditor').hidden");
    assert.equal(await page.locator('#goalInput').inputValue(),pageReference.text);
    assert.equal(providerCalls,0);assert.equal(web.length,0);pageReference=null;
    await page.locator('#goalInput').fill('Why does the orbit repeat?');
    await click('applyGoal');await until('!!state.evaluation');await page.waitForTimeout(100);
    assert.equal(exam.prompt,'Why does the orbit repeat?');await finish();
    await click('privacy');await click('local');await until("$('consent').hidden");
    const openItem=async i=>{
      const list=page.locator('#history article details').filter({hasText:'Questions'}).first();
      await list.locator('summary').click();await list.locator('button').nth(i).click();
      await until('p().sheetIndex==='+i);
    };
    for(const [index,l] of lessons.entries()){
      await click('chooseLesson');await page.locator('#topics button').nth(index).click();
      await until('p().lessonID==='+JSON.stringify(l.id));
      await fill('Give me a hint');await click('ask');
      await until("!request && p().events.some(e=>e.kind==='hint')");
      await click('worksheet');await until("!request && p().events.some(e=>e.sheet)");
      assert.deepEqual(sheets.at(-1).items,l.questions);
      await page.locator('#history button').first().click();
      assert.equal(sheets.at(-1).id,sheets.at(-2).id);
      assert.equal(sheets.at(-1).context,l.prompt);
      await openItem(0);
      await fill('Give me a hint');await click('ask');await until("!request&&p().events.some(e=>e.kind==='hint')");
      const original=await page.evaluate(()=>p().id);
      await fill('unfinished item 1');
      await openItem(1);await until("!p().draft");
      await fill('Explain');await click('ask');await until("!request&&p().events.some(e=>e.kind==='reply')");
      await openItem(0);
      assert.equal(await page.evaluate(()=>p().id),original);
      assert.equal(await page.locator('#draft').inputValue(),'unfinished item 1');
      assert.equal(await page.evaluate(()=>p().events.filter(e=>e.kind==='hint').length),1);
      if(l.model){await click('suggestModel');await until("p().events.some(e=>e.kind==='visualHelp')");assert.equal(models.at(-1),l.model);}
      await click('alone');await until('!!state.evaluation');await page.waitForTimeout(80);
      assert.equal(exam.prompt,l.transfer);
      await page.evaluate(async()=>{for(const a of ['ask','hint','check','steps','another','worksheet'])await dispatch(a);await Pilot.showModel();await Pilot.talk();await Pilot.sources('sigmoid');});
      assert.equal(voiceID,null);assert.equal(calls.length,0);assert.equal(speech.length,0);
      if(!index){await page.reload();await until('!!state?.evaluation');assert(await page.locator('#study').isHidden());}
      await finish(index===1,index===2?0:3);
      assert.equal(saved.problems.at(-1).events.at(-1).assistance,index===1?'assisted':index===2?'not observed':'unaided');
      const evaluation=saved.problems.at(-1).events.at(-1);
      // The first attempt was reloaded. Session grants must start off.
      if(index===0){assert(!consent);await click('privacy');await click('local');}
      await fill('Give me a hint');await click('ask');
      await until("!request && p().events.some(e=>e.kind==='hint')");
      const followUp=saved.problems.at(-1);
      assert.equal(followUp.prompt,l.transfer);
      assert.equal(followUp.events.at(-1).origin,'Local transfer · text only');
      assert.equal(followUp.events[0].assistance,evaluation.assistance);
      assert(!followUp.events.some(e=>e.kind==='solution'));
      if(index===0){
        await page.evaluate(()=>studyEvent('select',state.problems.findIndex(q=>q.lessonID==='sigmoid'&&!q.sheetID)));
        await click('alone');await until('!!state.evaluation');await page.waitForTimeout(80);
        assert.equal(exam.fresh,false);assert.equal(exam.priorHelp,true);
        await finish(false,3);
        assert.equal(saved.problems.at(-1).events.at(-1).assistance,'assisted');
      }
      console.log('Local',l.id,'→ hint → worksheet → transfer →',evaluation.assistance,'→ follow-up');
    }
    assert.equal(providerCalls,0);assert.equal(web.length,0);
    await page.evaluate(()=>studyEvent('select',0));
    await click('chooseLesson');await page.locator('#topics button').first().click();
    const say=async(text,ms=1200)=>{
      await until('!!dictation');
      const id=voiceID,base=speech.length;
      await page.evaluate(async v=>{await studyEvent('dictation',{...v,done:false});await studyEvent('dictation',v);await studyEvent('dictation',v);},{id,text,done:true,wordEndMs:10000});
      await until('!request && !!playing');
      assert.equal(speech.length,base+1);
      await page.evaluate(async ({id,ms})=>{
        await studyEvent('speechBegan',{id:'earlier',route:'device',startedMs:10010});
        await studyEvent('speechBegan',{id,route:'device',startedMs:10000+ms});
        await studyEvent('speechBegan',{id,route:'device',startedMs:12000+ms});
        await studyEvent('speechEnded',id);
      },{id:speech.at(-1).id,ms});
    };
    await click('talk');await until('!!dictation');
    const input=(id,text,done=true)=>page.evaluate(v=>studyEvent('dictation',v),{id,text,done});
    await input(voiceID,'p minus',false);
    await page.waitForTimeout(1950);
    assert.equal(speech.length,0);assert.equal(providerCalls,0);
    assert(await page.evaluate(()=>!!dictation));
    for(const words of ['p minus p squared','w sub j times x sub j','x sub j'])await say(words);
    assert.match(speech[0].text,/only wⱼ/);assert.match(speech[2].text,/stack/);
    await until('!!dictation');await click('pause');await until('!dictation && Pilot.paused');
    await page.evaluate(id=>studyEvent('dictation',{id,text:'Check my step',done:true}),voiceID);
    assert.equal(speech.length,3);await click('stop');
    assert(!saved.timings);
    await page.evaluate(()=>$('measure').checked=true);
    await click('privacy');assert(await page.locator('#consent').isVisible());await click('connect');await until('Pilot.available()');
    await click('talk');
    await until('!!dictation');
    await page.evaluate(v=>studyEvent('dictation',v),{id:voiceID,text:'Why take the earlier words?',done:false,revision:1});
    await page.waitForTimeout(1750);
    assert.equal(ends.length,2);assert.equal(providerCalls,0);
    assert(await page.evaluate(()=>!!dictation),'Waiting for final speech result');
    for(const [i,text] of ['Why take this derivative?', 'What changes with w?', 'Check this step'].entries()){rev++;await say(text,[1750,4450,2140][i]);}
    assert(!JSON.stringify(calls[0].body).includes('earlier words'));
    assert.deepEqual(saved.timings.map(t=>t.msToOutput),[1750,4450,2140]);
    assert(saved.timings.every(t=>Object.keys(t).sort().join(',')==='msToOutput,msToPlaybackRequest,outcome'));
    assert.equal(await page.locator('#timingStats').textContent(),'Median 2140 ms · 1 over 3 s · 3/3 measured');
    await until('!!dictation');await click('stop');
    assert.equal(providerCalls,3);assert.equal(calls.length,3);
    assert.equal(new Set(calls.map(c=>c.body.context.contentHash)).size,3);
    assert.equal(new Set(calls.map(c=>JSON.parse(c.body.context.text).turnID)).size,3);
    for(const {body} of calls){
      assert(body.history.length<=8);assert(body.study.evidence.length<=2);
      assert.equal(body.study.reference.locator,'Handout · p. 2');assert.equal(body.context.pageImage,'');
    }
    assert.equal(calls.at(-1).body.action,'check');
    assert.equal(await page.locator('#speakReplies').isChecked(),false,'Talk must not opt future typed messages into speech');
    await click('talk');await until('!!dictation');
    const edited=voiceID;
    await input(edited,'my unfinished thought',false);await fill('Typed correction');
    await input(edited,'Why did it change?',true);
    assert.equal(await page.locator('#draft').inputValue(),'Typed correction');
    assert.equal(providerCalls,3);
    await fill('');await click('talk');await until('!!dictation');
    let resume;
    waitFor=new Promise(resolve=>resume=resolve);
    const incident=speech.length;
    const pendingTurn=input(voiceID,'Check this step');
    await until('!!request');
    const oldRevision=rev;
    rev++;
    await page.evaluate(r=>studyEvent('revision',r),rev);
    resume();waitFor=null;await pendingTurn;
    await until('!!dictation');
    assert.equal(speech.length,incident,'Do not read a stale check aloud');
    assert.equal(saved.problems[saved.index].events.at(-1).revision,oldRevision);
    assert(saved.problems[saved.index].events.at(-1).earlierStep);
    assert.equal(saved.timings.at(-1).outcome,'ink changed');
    assert(await page.getByText('Earlier step',{exact:true}).isVisible());
    writing=true;recapture=true;
    const firstCount=providerCalls,firstVoice=voiceID;
    const nextTurn=input(firstVoice,'Why does the next line work?');
    await page.waitForTimeout(170);
    assert.equal(providerCalls,firstCount,'No provider dispatch mid-stroke');
    writing=false;rev++;
    await nextTurn;await until('!!playing');
    assert.equal(providerCalls,firstCount+1);assert(!recapture);
    assert.equal(JSON.parse(calls.at(-1).body.context.text).revision,rev);
    const speaking=speech.at(-1).id;
    await page.evaluate(r=>studyEvent('revision',r),++rev);
    await page.evaluate(id=>studyEvent('speechEnded',id),speaking);
    await until('!!dictation');
    assert.notEqual(voiceID,firstVoice);assert.equal(speech.length,incident+1);
    const beforePlot=providerCalls;
    const actions=await page.evaluate(()=>['Show me the nearest point','Graph the sigmoid','Open the cycle envelope','Show me how to derive the sigmoid','Show me the derivative of the sigmoid'].map(Pilot.figureCommand));
    assert.deepEqual(actions,['projection','sigmoid','cycles',null,null]);
    await input(voiceID,'Graph the sigmoid.');
    await until("!!dictation && Pilot.following && p().events.at(-1).kind==='visualHelp'");
    assert.equal(models.at(-1),'sigmoid');assert.equal(providerCalls,beforePlot);
    figure={token:'frame-1',locator:'Model · Sigmoid and slope',text:'Original problem, x = 2'};
    const beforeMove=speech.length;
    waitFor=new Promise(resolve=>resume=resolve);
    const graphAsk=input(voiceID,'Why does this curve change?');
    await until('!!request');
    await page.evaluate(()=>studyEvent('figureChanged','frame-1'));
    resume();waitFor=null;await graphAsk;await until('!!dictation');
    assert.equal(speech.length,beforeMove,'Never play an answer about a previous frame');
    assert.equal(saved.timings.at(-1).outcome,'model changed');
    assert(saved.problems[saved.index].events.at(-1).earlierStep);
    assert.equal(calls.at(-1).body.study.reference.text,figure.text);
    figure={...figure,token:'frame-2',text:'Original problem, x = -2'};
    await input(voiceID,'Why is the slope negative?');await until('!!playing');
    assert.equal(speech.length,beforeMove+1);
    assert.equal(calls.at(-1).body.study.reference.text,figure.text);
    await page.evaluate(()=>studyEvent('figureChanged','frame-1'));
    assert(await page.evaluate(()=>!!playing),'Late callback interrupted an unrelated frame');
    await page.evaluate(()=>studyEvent('figureChanged','frame-2'));
    await until('!playing && !!dictation');
    assert.equal(providerCalls,beforePlot+2);
    figure=null;
    await input(voiceID,'Stop listening.');
    assert(await page.evaluate(()=>!Pilot.following&&!dictation));
    await click('worksheet');await until("!request && p().events.some(e=>e.sheet&&e.sheet.title==='Practice')");
    assert.equal(sheets.at(-1).context,'Work these on paper.');
    await openItem(1);
    await fill('How do I start?');await click('ask');await until("!request&&p().events.some(e=>e.kind==='reply')");
    assert.equal(calls.at(-1).body.study.goal,'Work these on paper.\nCurrent worksheet item: '+lessons[0].questions[1]);
    await (await locate('speakReplies')).check();
    const old=speech.length;
    let release;
    waitFor=new Promise(resolve=>release=resolve);
    await fill('Why this symbol?');await click('ask');await until('!!request');
    await page.evaluate(()=>studyEvent('pageChanged',true));release();waitFor=null;
    await page.waitForTimeout(150);assert.equal(speech.length,old);
    assert.equal(await page.locator('#draft').inputValue(),'Why this symbol?');
    fail=true;await click('ask');await until("!$('retry').hidden");fail=false;
    await click('retry');await until("!request&&!p().draft");
    assert.equal(speech.length,old+1);
    await click('sourceStrip');await click('searchWeb');await page.waitForTimeout(100);
    assert.deepEqual(web,[{topic:'sigmoid',search:true}]);assert.deepEqual(errors,[]);
    const callsBeforeSources=providerCalls;
    await page.reload();await until('!!state');assert(!consent);
    assert(!await page.locator('#measure').isChecked());
    await (await locate('timingPanel')).locator('summary').click();
    await until("$('timingRows').children.length>=4");
    await click('clearTimings');await until('!state.timings');
    await page.waitForTimeout(80);assert(!saved.timings);
    await page.evaluate(()=>studyEvent('problem','Compare star catalogues'));
    await click('sourceStrip');await until("!$('sources').hidden");
    assert.equal(await page.locator('#catalog').inputValue(),'');
    assert(await page.locator('#openSource').isDisabled());assert(await page.locator('#searchWeb').isDisabled());
    await click('closeCard');
    pageReference={locator:'Private lecture · p. 4',text:'PRIVATE-FILE. Let us use AR(2) lag polynomial roots instead.'};
    await fill('Find a source');await click('ask');await until("!$('sources').hidden");
    assert.equal(await page.locator('#catalog').inputValue(),'cycles');
    assert.equal(await page.locator('#courseLocator').textContent(),pageReference.locator);
    await click('courseLocator');await click('useCourse');await until("!!p().reference");
    await fill('Find a source on Python range for PRIVATE-QUESTION');await click('ask');await until("!$('sources').hidden");
    assert.equal(await page.locator('#catalog').inputValue(),'programming');
    await click('openSource');await until("p().events.some(e=>e.kind==='sourceHelp')");
    assert.deepEqual(web.at(-1),{topic:'programming',search:false});
    assert.equal(web.length,2);assert.deepEqual(await page.evaluate(()=>p().reference),pageReference);
    assert.equal(providerCalls,callsBeforeSources);assert(!consent);
    assert.equal(await page.evaluate(()=>p().events.at(-1).reading.status),'catalog link opened');
    await fill('Let me try alone');await click('ask');await until('!!state.evaluation');await page.waitForTimeout(100);
    assert.equal(exam.prompt,'Compare star catalogues');await finish(true);
    assert.equal(web.length,2);assert.deepEqual(errors,[]);
    // With no goal form, the first PDF conversation lives under the default
    // prompt. Reusing that excerpt for an exam must keep its assistance history.
    saved=null;figure=null;
    pageReference={locator:'Handout · p. 2',text:'Original problem\nFind the slope with x fixed.'};
    await page.reload();await until('!!state');
    await fill('Give me a hint');await click('ask');await until("!$('consent').hidden");await click('connect');
    await until("!request && p().events.some(e=>e.kind==='hint')");
    assert.deepEqual(await page.evaluate(()=>p().events.at(-1).evidence.reference),pageReference);
    const callsBeforeExam=providerCalls;
    await page.reload();await until('!!state');
    await click('alone');await until("!$('goalEditor').hidden");
    await page.evaluate(()=>studyEvent('pageChanged',true));
    assert(await page.locator('#goalEditor').isHidden(),'A previous page remained in the attempt editor');
    const tryExcerpt=async text=>{
      await click('alone');await until("!$('goalEditor').hidden");
      assert.equal(await page.locator('#goalInput').inputValue(),pageReference.text);
      if(text)await page.locator('#goalInput').fill(text);
      await click('applyGoal');await until('!!state.evaluation');await page.waitForTimeout(80);
      await finish();
      return saved.problems.at(-1).events.at(-1).assistance;
    };
    assert.equal(await tryExcerpt(),'assisted','Prior PDF help lost on entering Try alone');
    assert.equal(saved.problems.at(-1).events.at(-1).evidence.helpEventID,saved.problems[0].events.find(e=>e.kind==='hint').id);
    await page.evaluate(()=>studyEvent('problem','Current homework problem'));
    assert.equal(await tryExcerpt('Find the slope with x fixed.'),'assisted','Trimming a heading discarded prior help');
    await page.evaluate(()=>studyEvent('problem','Current homework problem'));
    pageReference={locator:'Handout · p. 3',text:'Original problem\nFind the slope with w fixed.'};
    assert.equal(await tryExcerpt(),'unaided','A different page inherited prior help');
    assert.equal(providerCalls,callsBeforeExam);
    console.log('Imported problem passed: prior hint survives reload and trimmed title, independent page stays unaided.');
    for(const width of [245,320,375,768]){
      await page.setViewportSize({width,height:640});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Panel overflow '+width);
    }
    console.log('Speech timing passed with synthetic intervals: final words, quiet retry, opt-in, late callbacks, missed start, median, overrun and deletion.');
    console.log('Local and relay conversation, silent older revision, capture race, pen lift, unfinished phrase, edit, source, restart and retry passed. Speech and provider simulated.');
    for(const id of ['sigmoid','cycles','projection']){
      await page.goto(file('Lab/index.html')+'#'+id);
      await page.waitForFunction(id=>document.querySelector('select').value===id,id);
      const read=()=>page.locator('output').innerText();
      const initial=await read();
      const frame=await page.evaluate(()=>window.readFigure());
      assert.equal(frame.id,id);
      assert(frame.text.replace(/\s+/g,' ').includes(initial.trim().replace(/\s+/g,' ')),frame.text+' vs '+initial);
      assert(frame.text.length<=260);
      assert.match(frame.text,{sigmoid:/Input x = 1/,cycles:/Recurrence modulus r = 0.8/,projection:/Height of P = 4/}[id]);
      assert.match(initial,{sigmoid:/0.269/,cycles:/0.512/,projection:/4.472/}[id]);
      await click('step');assert.notEqual(await read(),initial);await click('reset');assert.equal(await read(),initial);
      await click('play');await page.waitForTimeout(120);await click('play');assert.equal(await page.locator('#play').innerText(),'Trace');
    }
    assert.deepEqual(errors,[]);console.log('Model values, trace, step and reset passed.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
