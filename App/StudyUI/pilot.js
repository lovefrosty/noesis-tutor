'use strict';
// Keep all capability grants in memory. A saved session never starts listening.
const Pilot = (() => {
  let enabled=false, decided=false, deferred=null, granted=false, following=false, muted=false, paused=false, retry=null;
  let pendingTest=null;
  let generation=0, returning=null, pendingAudio=null, contextStamp=0;
  const lesson=()=>NoesisCoach.itemFor(p())?.lesson||NoesisCoach.lessons.find(l=>(l.id===p().lessonID || (l.id==='projection'&&p().sampleID==='closest-point.v1')) && l.prompt===p().prompt);
  const scope=()=>enabled && granted && $('shareInk').checked;
  const locked=()=>!!state?.evaluation;
  const available=()=>!!source && (!enabled||granted);
  const allowed=()=>!locked() && active && !paused;
  function later(){
    clearTimeout(returning);
    if(!following||!allowed()||playing||dictation||request)return;
    returning=setTimeout(()=>{
      if(following&&allowed()&&!playing&&!dictation&&!request)dictate(true).catch(e=>halt(e.message));
    },350);
  }
  function controls(){
    if(!state)return;
    $('study').hidden=locked();$('locked').hidden=!locked();
    $('lockedQuestion').textContent=state.evaluation?.prompt||'';
    $('tools').hidden=locked();
    $('pause').hidden=!following&&!paused;
    $('pause').setAttribute('aria-label',paused?'Resume':'Pause');
    $('pause').title=paused?'Resume':'Pause';
    $('stop').hidden=!(playing||dictation||following||request||paused);
    $('mute').hidden=!following;
    $('mute').setAttribute('aria-label',muted?'Unmute':'Mute');
    $('mute').title=muted?'Unmute':'Mute';
    $('privacy').hidden=!enabled||!source||!$('consent').hidden;
    $('pageScope').hidden=!enabled||!source||!granted||locked()||!$('consent').hidden;
    $('pageScope').textContent=pageWatch?'Following this page · Sharing settings':scope()?(p().attachment?'Circled work · Sharing settings':'Current page · Shared on ask'):'Page sharing off';
    $('pageScope').onclick=()=>$('privacy').click();
    $('privacy').textContent=granted?'Sharing settings':'Private tutor';
    for(const option of $('speechVoice').options)option.disabled=option.value.startsWith('openai-')&&!available();
    const label=locked()?'Unaided':paused?'Paused':dictation?'Listening':playing?'Speaking':request?'Thinking':following?'Ready':'Off';
    $('voiceState').textContent=label;
    $('talk').dataset.state=label;
    $('talk').title=label==='Off'?'Talk':label==='Listening'?'Send voice message':label==='Speaking'?'Interrupt':label;
    $('talk').setAttribute('aria-label',$('talk').title);
    $('talk').setAttribute('aria-pressed',String(following));
    $('stateBar').hidden=label==='Off';
    $('voiceState').dataset.live=String(!!dictation);
    $('observe').disabled=!available()||!allowed();
    $('model').disabled=!!request;
    $('worksheet').disabled=!!request;
    const demo=modelForProblem();
    $('suggestModel').hidden=!demo;
    $('suggestModel').textContent=demo?'Explore '+({'sigmoid':'the S-curve','cycles':'the cycle envelope','projection':'the nearest point'})[demo]:'';
  }
  function interrupt(){
    generation++;clearTimeout(window.endSpeech);clearTimeout(returning);endTiming('stopped');pendingAudio=null;
    request=null;dictation=null;hintText='';selecting=false;observation.reset();silence();
    native('resetInput').catch(()=>{});
  }
  function halt(message='',pause=false,keepLocal=false){
    if(!keepLocal)LocalAgent.stop();
    stopWatching();following=false;paused=pause;state.paused=true;
    interrupt();render();status(message);
  }
  function reset(){
    generation++;following=false;paused=false;muted=false;retry=null;
    pendingAudio=null;endTiming('stopped');clearTimeout(window.endSpeech);clearTimeout(returning);$('retry').hidden=true;
  }
  function changed(){
    if(!state)return;
    stopAgent();
    contextStamp++;excerpt=null;if(pendingTest||!$('sources').hidden)dismiss();
    if(request||playing||dictation||following)halt('The page changed. Ask again when ready.');
    hintText='';observation.reset();render();
  }
  function staleInk(rev){
    if(!enabled||!scope()||!pendingAudio||pendingAudio.revision===rev)return;
    // Keep the frozen text response with its original step. Suppress all
    // playback for the old revision without switching off the conversation.
    suppressOldAudio('ink changed');
  }
  function suppressOldAudio(reason){
    if(request || playing){
      pendingAudio.changed=true;endTiming(reason);
      silence();status('');later();
    }
  }
  let invalidFigure=null;
  function figureChanged(token){
    invalidFigure=token;
    if(token && token===pendingAudio?.figure)suppressOldAudio('model changed');
  }
  function startTurn(action,rev,figure){
    retry=null;$('retry').hidden=true;
    pendingAudio={action,revision:rev,figure};
  }
  function earlierStep(){return !!pendingAudio?.changed;}
  function setRetry(action){
    following=false;endTiming('failed');
    retry=action;$('retry').textContent=action==='local'?'Stay local':'Retry';$('retry').hidden=false;
  }
  // Only durations and a small set of outcome labels enter the local notebook.
  // The two native times share a monotonic clock. No wall clock or speech content.
  let sample=null;
  function showTimings(){
    const rows=Array.isArray(state.timings)?state.timings.slice(-100):[];
    const times=rows.filter(r=>['device','hosted'].includes(r?.outcome)&&Number.isFinite(r?.msToOutput))
      .map(r=>r.msToOutput).sort((a,b)=>a-b);
    const n=times.length;
    const median=n?Math.round((times[(n-1)>>1]+times[n>>1])/2):null;
    const summary=n?'Median '+median+' ms · '+times.filter(t=>t>3000).length+' over 3 s':'No output estimates';
    $('timingStats').textContent=summary+' · '+n+'/'+rows.length+' measured';
    $('clearTimings').hidden=!rows.length;
    $('timingRows').replaceChildren();
    for(const r of rows){
      const item=document.createElement('li');
      const label=r?.outcome||'legacy request';
      const duration=Number.isFinite(r?.msToOutput)?r.msToOutput+' ms':Number.isFinite(r?.msToPlaybackRequest)?r.msToPlaybackRequest+' ms to request':'';
      item.textContent=[duration,label].filter(Boolean).join(' · ');
      $('timingRows').append(item);
    }
  }
  function endTiming(outcome,ms){
    if(!sample)return;
    const current=sample;sample=null;
    if(!$('measure').checked)return;
    const row={outcome};
    if(Number.isFinite(ms))row.msToOutput=ms;
    if(Number.isFinite(current.request))row.msToPlaybackRequest=current.request;
    state.timings=[...(Array.isArray(state.timings)?state.timings:[]).slice(-99),row];
    showTimings();void save().catch(()=>{});
  }
  function requested(id){
    if(!sample||sample.id)return;
    sample.id=id;
    sample.request=Math.round(performance.now()-sample.sent);
  }
  function began(v){
    if(!sample?.id||sample.id!==v.id||!['hosted','device','buffer'].includes(v.route))return;
    const ms=Math.round(v.startedMs-sample.wordEnd);
    if(!Number.isFinite(ms)||ms<0||ms>180000)endTiming('no word time');
    else endTiming(v.route,ms);
  }
  function ended(id){
    if(sample?.id===id)endTiming('no start signal');
  }
  function settled(){
    if(sample&&!sample.id)endTiming(muted?'muted':'text only');
  }
  function voiceIntent(words,prefix=''){
    const part=words.trim().replace(/[.!?…]+$/,'').trim();
    if(/^(pause|stop|stop listening|let me think|wait|hold on|one moment)$/i.test(part))return 'stop';
    if(/^(?:let me )?try (it )?alone$/i.test(part))return 'alone';
    const text=(prefix+' '+part).trim();
    if(!part || /^(um+|uh+|hmm+|so|well|er+|let me see)$/i.test(part) ||
       /(?:[+\-−×÷=,]|\b(?:and|because|but|then|times|plus|minus|divided by|equals|multiplied by|if|when|the|my|this is|I think|let me))$/i.test(text))return 'hold';
    const last=p().events.filter(speakable).at(-1);
    if(figureCommand(text)||/\?\s*$/.test(words)||/\b(check|help|explain|why|when|which|how|who|where|what|hint|tell me|can you|is this|am i|does|worksheet|show me|find (?:me )?a source|find a reading|search (?:the )?web|try another)\b/i.test(text))return 'send';
    if(/\?\s*$/.test(last?.text||''))return 'send';
    // A lesson is an explicit invitation to answer its first question.
    return !last&&lesson()?'send':'hold';
  }
  function voiceFinal(words,prefix,wordEnd){
    if(!following)return true;
    const intent=voiceIntent(words,prefix);
    if(intent==='stop'){p().draft=prefix;halt();return false;}
    if(intent==='alone'){p().draft=prefix;void begin().catch(e=>halt(e.message));return false;}
    if(intent==='hold'){
      following=false;status('Draft saved. Tap send when ready.');return false;
    }
    endTiming('superseded');
    if($('measure').checked&&!figureCommand((prefix+' '+words).trim()))sample={sent:performance.now(),wordEnd:Number.isFinite(wordEnd)?wordEnd:NaN};
    return true;
  }
  // Match locally. Network actions can only pass an ID from the native catalog.
  // This is deliberately conservative when two different subjects are present.
  const topics=[
    ['sigmoid',/sigmoid|logistic function|logistic regression|σ\s*\(/i],
    ['cycles',/lag polynomial|arima|autoregress|\b(?:ar|ma)\s*\(\s*\d+\s*\)|cyclicality|recurrence root|unit circle.*root/i],
    ['projection',/projection|orthogonal|closest point|residual vector|perpendicular distance/i],
    ['stats',/linear regression|regression slope|least squares|fitted line|slope.*predict/i],
    ['programming',/python|range\s*\(|for loop|off.by.one|list index/i],
    ['philosophy',/logical validity|soundness|premise|modus ponens|counterexample.*argument/i],
    ['biology',/pulmonary|atrium|ventricle|blood flow|capillar/i],
    ['trig',/hypotenuse|right triangle|trigonomet|sine and cosine/i]
  ];
  function topicFrom(text){
    const matches=topics.filter(([,pattern])=>pattern.test(text));
    return matches.length===1?matches[0][0]:null;
  }
  let excerpt=null;
  function note(){
    const option=$('catalog').selectedOptions[0];
    const usable=!!option?.value;
    $('openSource').disabled=!usable;$('searchWeb').disabled=!usable;
    $('sourceNote').textContent=usable?option.dataset.note:'No clear match. Choose a topic.';
    $('readingSite').textContent=usable?option.dataset.site:'';
  }
  async function sources(query=''){
    if(!allowed())return;
    halt();
    const key=ticket(), page=contextStamp;
    excerpt=null;
    $('courseExcerpt').hidden=true;
    const current=p();
    const material=current.reference||await native('visibleReference').catch(()=>null);
    if(!allowed()||!S.matches(state,key)||contextStamp!==page)return;
    if(typeof material?.text==='string'&&material.text.trim()){
      excerpt={text:material.text.slice(0,500),locator:String(material.locator||'Current page').slice(0,120)};
      $('courseExcerpt').hidden=false;
      $('courseLocator').textContent=excerpt.locator;
      $('courseText').textContent=excerpt.text;
      $('useCourse').hidden=!!current.reference;
    }
    const topic=topicFrom(query)||lesson()?.id||topicFrom(current.prompt+' '+(current.topic||''))||
      topicFrom(excerpt?.text||'')||topicFrom(current.draft);
    $('catalog').value=topic||'';
    card('sources');note();
  }
  const figureLabels={sigmoid:'S-curve',cycles:'Cycle envelope',projection:'Nearest point'};
  function figureTopic(text){
    const matches=[
      ['sigmoid',/sigmoid|logistic (?:function|regression|curve)|s[- ]curve/i],
      ['cycles',/\bcycles?\b|cyclical|lag polynomial|recurrence root|decay (?:rate|envelope)|\bar\s*\(2\)/i],
      ['projection',/\bprojection\b|closest[- ]point|nearest[- ]point|perpendicular distance/i]
    ].filter(([,test])=>test.test(text));
    return matches.length===1?matches[0][0]:null;
  }
  function modelForProblem(){
    return lesson()?.model||figureTopic([p().prompt,p().topic].join(' '))||
      figureTopic(p().events.filter(speakable).at(-1)?.text||'');
  }
  function figureCommand(words){
    const cmd=words.trim().replace(/[.!?…]+$/,'').replace(/^(?:please |can you |could you )/i,'');
    if(/^(?:show|open|plot) (?:me )?(?:a |the )?(?:model|visualization|graph|plot|model lab)$/i.test(cmd))
      return modelForProblem()||'sigmoid';
    // Only direct commands open a model. Preserve ordinary why/how questions.
    if(!/^(?:(?:show|open) (?:me )?|plot |graph |visuali[sz]e )(?:a |the )?(?:(?:graph|plot|model|visualization) (?:of|for) (?:a |the )?)?(?:sigmoid|s[- ]curve|logistic (?:curve|function)|cycles?|cycle envelope|projection|nearest point|closest point)(?: (?:graph|plot|curve|model|visualization))?$/i.test(cmd))return null;
    return figureTopic(cmd);
  }
  function offerFigure(article,event){
    if(!enabled||event!==p().events.at(-1)||event.earlierStep||event.evidence?.figure)return;
    const id=figureTopic(event.text)||modelForProblem();
    if(!id)return;
    const b=document.createElement('button');b.type='button';b.className='figureLink';
    b.textContent=figureLabels[id]+' ↗';b.setAttribute('aria-label','Open '+figureLabels[id]+' model');
    b.disabled=!!request;
    b.onclick=()=>showModel(id).catch(e=>halt(e.message));article.append(b);
  }
  async function showModel(id=modelForProblem()||'sigmoid'){
    if(!allowed()||request||!Object.hasOwn(figureLabels,id))return;
    const t=ticket();
    interrupt();pendingAudio=null;dismiss();status('');
    if(await native('model',{id}) && S.matches(state,t) && allowed()){
      put('visualHelp','Interactive model · '+id,{operation:id+'/lab',origin:'Model lab',assistance:'assisted'},t);
      render();await save();
    }
    later();
  }
  function makeSheet(title,items,localLesson,directions){
    return {id:crypto.randomUUID(),title:String(title).slice(0,90),
      ...(localLesson?{lessonID:localLesson.id,context:localLesson.prompt}:{context:directions}),items:items.map(x=>x.trim().slice(0,1200))};
  }
  async function openSheet(sheet,delivered=false){
    if(!allowed())return;
    await native('sheet',{sheet,delivered});
  }
  function selectItem(index){
    // Switch the problem before listening again. Old utterances and replies
    // cannot enter the new question. Never resume someone who stopped Talk.
    const resume=following && allowed(), quiet=muted;
    switchTo(index);
    if(resume && allowed()){
      following=true;muted=quiet;controls();later();
    }
  }
  function sheetActions(article,sheet){
    const b=document.createElement('button');b.textContent=sheet.title+' ↗';b.setAttribute('aria-label','Open worksheet');
    b.onclick=()=>openSheet(sheet).catch(e=>status(e.message));article.append(b);
    const list=document.createElement('details'),heading=document.createElement('summary');
    heading.textContent='Questions';list.append(heading);
    sheet.items.forEach((q,i)=>{
      const button=document.createElement('button');button.textContent=(i+1)+'. '+q;
      button.onclick=()=>{
        if(!allowed())return;
        const prior=state.problems.findIndex(problem=>problem.sheetID===sheet.id&&problem.sheetIndex===i&&problem.prompt===q);
        if(prior!==-1){selectItem(prior);return;}
        const problem=S.problem(q);
        const parent=state.problems.find(entry=>entry.events.some(e=>e.sheet?.id===sheet.id));
        problem.sheetID=sheet.id;problem.sheetIndex=i;
        if(parent)problem.practiceOf=parent.id;
        const bundled=NoesisCoach.lessons.find(l=>l.id===sheet.lessonID&&l.prompt===sheet.context&&l.questions[i]===q);
        if(typeof sheet.context==='string')problem.sheetContext=sheet.context;
        if(bundled){problem.lessonID=bundled.id;problem.topic=bundled.subject;}
        S.add(state,problem);selectItem(state.index);
      };list.append(button);
    });article.append(list);
  }
  async function begin(excerpt=null){
    if(locked())return;
    const original=p(), fresh=lesson()?.transfer;
    if(!fresh && original.prompt==='Current homework problem'){
      halt();
      const page=contextStamp,stamp=generation;
      const draft=original.draft.trim();
      const material=draft ? null : original.reference||await native('visibleReference').catch(()=>null);
      if(locked()||!active||p()!==original||page!==contextStamp||stamp!==generation)return;
      card('goalEditor');pendingTest={material};
      $('goalInput').value=draft||material?.text?.trim().slice(0,500)||'';
      $('applyGoal').textContent='Start attempt';return;
    }
    halt();
    const prompt=fresh||original.prompt;
    const help=S.previousHelp(state,prompt,excerpt);
    const seen=state.problems.some(q=>q.prompt===prompt);
    const attempt={id:crypto.randomUUID(),problem:original.id,prompt,
      fresh:!!fresh&&!seen&&!help,priorHelp:!!help,...(help?.id?{helpEventID:help.id}:{}),started:new Date().toISOString()};
    state.evaluation=attempt;render();
    try{await save();await native('beginEvaluation',{attempt});}
    catch(e){delete state.evaluation;render();await save();throw e;}
  }
  async function finish(result){
    const attempt=state.evaluation;
    if(!attempt||result.id!==attempt.id)return false;
    const assisted=!!result.help||(!attempt.fresh&&attempt.priorHelp);
    const outcome=result.help?'help requested':result.strokes>0?'submitted':'not observed';
    const assistance=assisted?'assisted':result.strokes>0?'unaided':'not observed';
    const original=state.problems.find(q=>q.id===attempt.problem);
    let q=state.problems.find(q=>q.attemptID===attempt.id);
    if(!q){
      q=S.problem(attempt.prompt);q.practiceOf=original?.id;q.attemptID=attempt.id;S.add(state,q);
      put(result.help?'resumeHelp':'evaluation',attempt.prompt+' · '+outcome+' · '+assistance,{
        operation:attempt.id,attemptID:attempt.id,outcome,assistance,origin:attempt.fresh?'Transfer':'Same question',
        evidence:{...S.evidence(null,ticket(),null,'evaluation',{skill:'unaided',version:'2026-12-23.1'},'On device',null,assistance),
          started:attempt.started,priorHelp:attempt.priorHelp,...(attempt.helpEventID?{helpEventID:attempt.helpEventID}:{}),
          strokes:result.strokes,file:result.file||null}});
    }
    delete state.evaluation;
    try{await save();}catch(e){state.evaluation=attempt;throw e;}
    reset();render();status('');return true;
  }
  function dismiss(){
    pendingTest=null;$('applyGoal').textContent='Use problem';
    for(const card of ['consent','sources','examples','goalEditor','agentCard'])$(card).hidden=true;
    $('closeCard').hidden=true;$('tools').open=false;
  }
  function card(id){
    dismiss();$(id).hidden=false;$('closeCard').hidden=false;
  }
  function authorize(fn){
    if(!enabled||!source||decided)return true;
    deferred=fn;card('consent');return false;
  }
  function reviewInk(){
    halt();
    deferred=()=>{if(scope())$('agent').click()};
    card('consent');
  }
  async function allow(value){
    halt();granted=false;retry=null;$('retry').hidden=true;
    await native('grant',{enabled:value,viewport:value&&$('shareInk').checked});
    granted=value;decided=true;dismiss();$('connectionNote').hidden=value;
    $('connectionNote').textContent=value?'':'Local practice only. Say your step aloud. Offline lessons cannot read handwriting.';
    render();const next=deferred;deferred=null;if(next)await next();
  }
  async function followPage(){
    if(!enabled||!source||locked()||!active||request||pageWatch)return;
    const target=p(), context=contextStamp;
    halt();
    const stamp=generation;
    const revision=await native('beginFollow',{session:state.session,problem:target.id});
    if(!Number.isSafeInteger(revision)||generation!==stamp||contextStamp!==context||target!==p()||!allowed()||$('agentCard').hidden){
      await native('endFollow');return;
    }
    granted=decided=true;$('shareInk').checked=true;deferred=null;
    $('connectionNote').hidden=true;
    target.attachment=null;dismiss();
    pageWatch={revision, pending:false};
    state.paused=false;render();status('');
    await save();
  }
  async function talk(){
    if(locked()||!authorize(talk))return;
    if(following&&dictation){if(!p().draft.trim())halt();else await dictate(true);return;}
    if(request||playing||dictation)interrupt();
    paused=false;following=true;muted=false;
    // Conversation speech is session-scoped. Starting Talk never opts later
    // typed questions or a future launch into automatic playback.
    status('');
    if(following&&allowed())await dictate(true);
  }
  function setup(config){
    enabled=!!config.pilot;
    $('observe').hidden=enabled;
    if(enabled&&source){$('consent').hidden=true;$('local').hidden=false;}
    if(enabled&&!source)$('connectionNote').textContent='Offline · text and voice lessons';
    if(config.evaluation)state.evaluation=config.evaluation;
    else if(enabled)delete state.evaluation;
    const act=(name,fn)=>$(name).onclick=()=>Promise.resolve().then(fn).catch(e=>status(e.message));
    $('measure').checked=false;
    $('measure').onchange=()=>{if(!$('measure').checked)sample=null;};
    $('timingPanel').ontoggle=showTimings;
    act('clearTimings',async()=>{sample=null;delete state.timings;showTimings();await save();});
    act('followPage',followPage);
    act('startFollow',()=>$('agent').click());
    act('tryLesson',()=>$('chooseLesson').click());
    act('connect',()=>allow(true));act('local',()=>allow(false));
    act('privacy',()=>{halt();deferred=null;card('consent');});
    act('closeCard',()=>{deferred=null;dismiss();controls();});
    act('upload',async()=>{halt();await native('upload');});
    $('tools').addEventListener('toggle',()=>{
      if(!$('tools').open)$('tray').scrollTop=0;
    });
    $('tray').addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(button && !['attachReference','saveReference','clear','removeReference','clearTimings'].includes(button.id))$('tools').open=false;
    });
    document.addEventListener('pointerdown',e=>{if(!e.target.closest('#tools'))$('tools').open=false;});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){deferred=null;dismiss();}});
    $('draft').addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();$('ask').click();}
    });
    act('talk',talk);act('mute',()=>{muted=!muted;if(muted){endTiming('muted');silence();later();}controls();});
    act('pause',()=>paused?talk():halt('Microphone and capture paused.',true));
    act('stop',()=>halt());act('retry',()=>retry==='local'?allow(false):retry&&dispatch(retry));
    act('alone',begin);
    act('editGoal',()=>{$('goalInput').value=p().prompt==='Current homework problem'?'':p().prompt;card('goalEditor');});
    act('applyGoal',async()=>{
      const problem=$('goalInput').value.trim(), test=pendingTest;
      if(!problem){$('goalInput').focus();return;}
      dismiss();await studyEvent('problem',problem);
      if(test)await begin(test.material);
    });
    act('chooseLesson',()=>{card('examples');});
    for(const entry of NoesisCoach.lessons){
      const b=document.createElement('button');b.textContent=entry.subject;b.title=entry.title;
      b.onclick=()=>{
        if(locked())return;
        const q=S.problem(entry.prompt);q.lessonID=entry.id;q.topic=entry.subject;
        S.add(state,q);switchTo(state.index);$('examples').hidden=true;
      };$('topics').append(b);
    }
    act('worksheet',()=>dispatch('worksheet'));act('model',showModel);act('suggestModel',showModel);
    $('catalog').append(new Option('Choose topic',''));
    act('useCourse',()=>{
      if(!allowed()||!excerpt||$('sources').hidden)return;
      attachReference(p(),excerpt);dismiss();
    });
    for(const item of config.catalog||[]){
      const option=new Option(item.title,item.id);option.dataset.note=item.note;
      option.dataset.site=item.url?new URL(item.url).hostname:'';
      $('catalog').append(option);
    }
    $('catalog').onchange=note;
    act('sourceStrip',()=>sources());
    for(const id of ['openSource','searchWeb'])act(id,async()=>{
      const topic=$('catalog').value;if(!allowed()||!topic)return;
      const item=(config.catalog||[]).find(v=>v.id===topic);
      if(!item)return;
      const t=ticket(),search=id==='searchWeb';halt();dismiss();
      if(await native('publicTopic',{topic,search})){
        put('sourceHelp',(search?'Searched for ':'Opened ')+item.title,{
          assistance:'assisted',origin:'Learner requested',
          reading:{topic,title:item.title,locator:search?null:item.url,reason:item.note,
            status:search?'unreviewed results':'catalog link opened',course:excerpt?.locator||null}
        },t);await save();render();
      }else status('Couldn’t open the browser.');
    });
  }
  return {setup,card,dismiss,sources,authorize,controls,halt,reset,available,scope,allowed,locked,lesson,voiceIntent,voiceFinal,earlierStep,changed,staleInk,begin,finish,talk,
    reviewInk,makeSheet,sheetActions,openSheet,showModel,offerFigure,figureCommand,figureChanged,figureCurrent:token=>token!==invalidFigure,later,startTurn,setRetry,requested,began,ended,settled,
    get stamp(){return generation+'/'+contextStamp;},get following(){return following;},get muted(){return muted;},
    get enabled(){return enabled;},get paused(){return paused;}};
})();
