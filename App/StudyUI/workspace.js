'use strict';
const S=NoesisStudy, P=NoesisTutorPolicy, $=id=>document.getElementById(id);
const native=(action,params={})=>window.webkit.messageHandlers.study.postMessage({action,...params});
const observation=new S.Observation();
let nativeNotebook=false,directAccount=false, pageWatch=null, nextCheck=0, lastCheckedHash=null;
function stopWatching(){
  if(!pageWatch)return;
  pageWatch=null;
  native('endFollow').catch(()=>{});
}
function mayWatch(watch){
  return watch===pageWatch && !state.paused && Pilot.allowed() && Pilot.scope() && Pilot.available() &&
    !request && !selecting && !dictation && !playing && !Pilot.following && !p().draft.trim();
}
async function checkPage(watch){
  if(watch.pending||!mayWatch(watch)||Date.now()<nextCheck)return;
  watch.pending=true;
  const tag=Pilot.stamp;
  let rev;
  const current=()=>mayWatch(watch)&&tag===Pilot.stamp&&rev===metrics.revision;
  try{
    const m=await native('metrics');
    if(!mayWatch(watch)||m.writing||!m.online||!m.active||m.lastEdit==null||
       m.revision<=watch.revision||Date.now()-m.lastEdit<4000||Date.now()-m.lastEdit>90000)return;
    rev=m.revision;
    if(metrics.revision>rev)return;
    metrics=m;
    const t=S.stamp(state,rev);
    const crop=await native('followCrop',{revision:rev});
    if(!current()||!crop||crop.revision!==rev)return;
    watch.revision=rev;
    if(crop.hash===lastCheckedHash)return;
    lastCheckedHash=crop.hash;nextCheck=Date.now()+20000;
    const result=await provider('observe',t,crop,'',{changes:m.changes});
    if(!current()||result.title!=='Hint available')return;
    const cue=result.body.replace(/^Possible question: [^\n]{1,160}\?\s*\n+/i,'').trim();
    if(!cue||cue.length>280||p().events.slice(-8).some(e=>e.kind==='hint'&&e.text===cue))return;
    const fresh=await native('metrics');
    if(!current()||!fresh.active||fresh.writing||fresh.revision!==rev||!S.matches(state,t))return;
    const shown=await native('showFollowHint',{revision:rev,problem:p().id,text:cue});
    if(!shown||!current())return;
    put('hint',cue,{origin:'Follow my writing',assistance:'assisted',evidence:result.evidence},t);
    render();await save();
  }catch(error){
    if(!current()||/cancel/i.test(error.message))return;
    stopAgent();render();status('Following stopped. '+error.message);
    await native('followError',{message:error.message}).catch(()=>{});
  }finally{watch.pending=false;}
}
let syncing=false,nextSync=0;
let sourceMessage='Open a synced page through the private library for a live tutor reply.';
let state, source, request=null, selecting=false, hintText='', metrics={}, active=true, dictation=null, lastSave=Promise.resolve();
let toolbar = {voice:false, practice:false};
let visualOpen = false;
let speechEpoch=0, playing=null, spokenTurn=null;
const speakEnabled=()=>Pilot.following||$('speakReplies').checked;
const speakable=e=>['reply','hint','solution','judgment'].includes(e.kind);
function speechControls(){
  Pilot.controls();
  const speaking=!!playing || !!spokenTurn?.prefix;
  $('listen').textContent=speaking?'Stop speaking':'Listen';
  $('listen').hidden = !speaking && !p().events.some(speakable);
  $('listen').disabled=!speaking && (!!dictation || !p().events.some(speakable));
}
function silence(){
  speechEpoch++;spokenTurn=null;playing=null;speechControls();
  native('stopPlayback').catch(e=>status(e.message));
}
function readAloud(text,automatic,after=null){
  if(!Pilot.allowed()||dictation||!text.trim()||(automatic&&Pilot.muted))return;
  const id=crypto.randomUUID();playing=id;speechControls();
  if(automatic)Pilot.requested(id);
  native('listen',{text,id,automatic,conversation:Pilot.following,tag:ticket(),after}).then(ok=>{
    if(!ok && playing===id){if(Pilot.following)Pilot.halt('Playback unavailable. Your reply is saved.');playing=null;spokenTurn=null;speechControls();}
  }).catch(e=>{if(playing===id){if(Pilot.following)Pilot.halt(e.message);playing=null;spokenTurn=null;speechControls();status(e.message);}});
  return id;
}
function firstSentence(text){
  // Require the next sentence to have started. A decimal point is not a boundary.
  if(!globalThis.Intl?.Segmenter)return '';
  const pieces=new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)[Symbol.iterator]();
  const first=pieces.next().value;
  return first && !pieces.next().done && /[.!?][”’"']?\s*$/u.test(first.segment) ? first.segment : '';
}
const p=()=>S.current(state);
const status=text=>{$('status').textContent=text;};
const ticket=()=>S.stamp(state,metrics.revision||0);
const exposed=()=>S.assisted(p());
function save(){
  const snapshot=JSON.stringify({...state,graph:S.learningGraph(state)});
  lastSave=lastSave.catch(()=>{}).then(()=>native('save',{snapshot}));lastSave.catch(e=>status('Study record could not save. '+e.message));
  return lastSave;
}
const displayKinds={evaluation:'Independent practice',resumeHelp:'Help resumed',worksheet:'Worksheet',sourceHelp:'Source',visualHelp:'Visual help viewed',question:'You asked',reply:'Tutor',hint:'Hint shown',solution:'Solution shown',attempt:'Original work',correction:'Work after assistance',explanation:'Your explanation',judgment:'Assessment',practice:'New problem',reviewAttempt:'Later response',reviewQueued:'Later review'};
let lastSentSelection=null,shownProblem=null,shownEvent=null;
function composerLabels(problem){
  $('ask').setAttribute('aria-label',problem.attachment&&!problem.draft.trim()?'Ask about this step':'Send');
  $('draft').rows=Math.min(4,Math.max(1,problem.draft.split('\n').length,Math.ceil(problem.draft.length/Math.max(14,Math.floor($('draft').clientWidth/9)))));
  const latestQuestion = problem.events.findLast(event => event.kind === 'question');
  const latestReply = problem.events.findLast(event => event.kind === 'reply');
  const context = [problem.prompt, problem.topic, problem.draft, latestQuestion?.text, latestReply?.text].join(' ');
  $('demo').hidden = visualOpen || (!toolbar.demos && !/\b(?:closest[- ]point|orthogonal projection|perpendicular distance|nearest[- ]point)\b/i.test(context));
}
function render(){
  const problem=p();$('problem').textContent=problem.prompt;
  $('problem').hidden=problem.prompt==='Current homework problem'||(problem.sampleID==='closest-point.v1'&&!problem.events.length);
  const history=$('history'),scroll=$('thread'),atEnd=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<12;
  const newMessage=shownProblem!==problem||shownEvent!==problem.events.at(-1);
  shownProblem=problem;shownEvent=problem.events.at(-1);
  history.replaceChildren();
  if(problem.sheetID){
    const sheet=state.problems.find(q=>q.id===problem.practiceOf)?.events.find(e=>e.sheet?.id===problem.sheetID)?.sheet;
    if(sheet){
      const article=document.createElement('article');
      Pilot.sheetActions(article,sheet);
      history.append(article);
    }
  }
  for(const event of problem.events){
    if(!speakable(event)&&!['question','worksheet','attempt','reviewAttempt','correction','explanation'].includes(event.kind))continue;
    if(event.kind==='attempt'&&event.text==='Attached before assistance.')continue;
    const article=document.createElement('article'),text=document.createElement('p');
    article.dataset.kind=event.kind;
    article.setAttribute('aria-label',displayKinds[event.kind]||event.kind);
    if(event.earlierStep){
      const label=document.createElement('small');label.textContent='Earlier step';article.append(label);
    }
    if(!event.sheet){text.textContent=event.text;article.append(text);}
    if(event.sheet)Pilot.sheetActions(article,event.sheet);
    if(event.work){const img=document.createElement('img');img.src=event.work.image;img.alt='Work submitted with this attempt';article.append(img);}
    if(event.evidence?.policy&&speakable(event)){
      const details=document.createElement('details'),summary=document.createElement('summary'),description=document.createElement('small');
      summary.setAttribute('aria-label','About this reply');
      const receipt=event.evidence;
      const inputs=[receipt.documentPage?'Page '+receipt.documentPage:'This page',receipt.crop?'ink at revision '+receipt.crop.revision:'typed context'];
      description.textContent=[receipt.policy.skill+' · '+receipt.policy.version,...inputs,receipt.reference?.locator,receipt.model||receipt.origin].filter(Boolean).join(' · ');
      details.append(summary,description);article.append(details);
    }
    if(nativeNotebook&&speakable(event)&&!event.earlierStep&&event.text.length<=600){
      const pin=document.createElement('button');
      pin.className='pin';pin.textContent='Add to page';
      pin.onclick=async()=>{
        if(p()!==problem||Pilot.locked())return;
        try{
          await native('pinNote',{event:event.id,text:event.text,problem:problem.id});
          status('Added to your page. Use the text tool to move or edit it.');
        }catch(e){status(e.message);}
      };
      article.append(pin);
    }
    if(speakable(event))Pilot.offerFigure(article,event);
    history.append(article);
  }

  if($('reason').value!==(problem.reason||''))$('reason').value=problem.reason||'';
  $('rating').hidden=!problem.awaitingRating;
  $('confidence').value=problem.confidence||'';
  $('aidLabel').hidden=!problem.reviewOf;$('aid').checked=!!problem.selfReportedUnaided;
  if($('draft').value!==problem.draft)$('draft').value=problem.draft;
  $('referencePreview').hidden=!problem.reference;
  $('quotedReference').textContent=problem.reference?problem.reference.locator+' · '+problem.reference.text:'';
  $('preview').hidden=!problem.attachment;
  const sent=lastSentSelection?.problem===problem && lastSentSelection.attachment===problem.attachment ? lastSentSelection.crop : null;
  if(problem.attachment)$('crop').src=(sent||problem.attachment).image;else $('crop').removeAttribute('src');
  $('cropCaption').textContent=sent?'Sent with your question':'Selected area · Ask uses the latest ink here.';
  $('observe').disabled=!source;
  const local=LocalAgent.active, observing=!state.paused;
  $('welcome').hidden=!Pilot.enabled||local||observing||!!problem.events.length||!!problem.attachment||problem.prompt!=='Current homework problem';
  $('startFollow').hidden=!source;
  $('followOption').hidden=!source||!!pageWatch||!Pilot.enabled;
  $('followInfo').textContent='After 4 seconds of quiet, send the problem and a crop around your latest visible writing to '+(directAccount?'OpenRouter and its model provider':'your relay and AI provider')+' at most once every 20 seconds. Charges may apply. Hints appear even with chat closed. This clears the circle. Questions you ask can also share recent chat, study notes and visible page context this session.';
  $('agentStrip').hidden=!(local||observing||hintText);
  $('agentLabel').textContent=hintText?'':local?'Local prompts on':pageWatch?'Following your writing':'Live ink checks on';
  $('showCue').hidden=!hintText;
  $('agentStop').hidden=!local&&!observing;
  $('agent').textContent=local||observing?'Proactive tutor · on':'Proactive tutor';
  $('observe').textContent=state.paused?'Start quiet observation':!source?'Observation offline':problem.attachment?'Observation on · pause':'Observation on · circle the problem area';
  const target=problem.attachment?$('selectionActions'):$('composerActions');
  if($('attach').parentNode!==target){
    if(problem.attachment)target.append($('attach'));else target.insertBefore($('attach'),$('listen'));
  }
  $('attach').textContent=selecting?'Cancel circle':problem.attachment?'Change selection':'Circle work';
  $('voice').textContent=dictation?'Stop dictation':'Dictate';
  $('quickVoice').hidden = !toolbar.voice && !dictation?.quick;
  $('practiceShortcuts').hidden = !toolbar.practice;
  $('quickVoice').textContent=dictation?.quick?'Send question':'Ask by voice';
  composerLabels(problem);$('solution').hidden=toolbar.practice;
  for(const id of ['ask','check','steps','hint','explain','formula','solution'])$(id).disabled=!!request;
  speechControls();
  $('prediction').hidden=!hintText?.question;
  if(!hintText?.question)$('prediction').open=false;
  $('suggestion').disabled=!!request;
  $('suggestion').textContent=hintText?.question?'Ask: '+hintText.question:'';
  // Position after the microphone row, status and composer take their final height.
  if(atEnd||newMessage){
    scroll.scrollTop=scroll.scrollHeight;
    requestAnimationFrame(()=>{if(shownProblem===problem)scroll.scrollTop=scroll.scrollHeight;});
  }
  native('summary',{pending:!!request,session:state.session,problemID:problem.id,finishedAttempt:!!problem.attemptID,region:problem.attachment?.rect||null,problem:problem.prompt,hint:!!hintText,localAgent:LocalAgent.active,paused:state.paused,followingPage:!!pageWatch,observing:!!source&&(!!pageWatch||!!problem.attachment)&&(!Pilot.enabled||Pilot.scope()),
    entries:state.problems.map((v,i)=>({index:i,prompt:v.prompt,topic:v.topic||'',due:v.review?.due||0,completed:v.review?.completed||false,
      events:(v.review&&state.outbox?.some(x=>x[0].card===v.review.id)?'Later review saved here · Recall sync pending.\n\n':'')+v.events.map(e=>(displayKinds[e.kind]||e.kind)+' · '+e.text).join('\n\n')})),index:state.index}).catch(e=>status(e.message));
}
function switchTo(index){
  if(Pilot.locked())return;stopAgent();Pilot.reset();Pilot.dismiss();
  $('referenceEntry').open=false;$('referenceText').value='';$('referenceLocator').value='';
  silence();request=null;selecting=false;hintText='';dictation=null;observation.reset();native('resetInput').catch(()=>{});
  state.index=index;status('');render();save();
}
function put(kind,text,more={},t=ticket()){return S.record(state,t,kind,text,more);}
async function blankCrop(){
  // The deployed route requires a JPEG for text questions. No page is read.
  const c=document.createElement('canvas');c.width=c.height=2;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,2,2);
  const image=c.toDataURL('image/jpeg');const digest=await crypto.subtle.digest('SHA-256',Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0)));
  return {image,hash:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),rect:{x:0,y:0,width:1,height:1}};
}
async function provider(action,t,crop,text,summary){
  if(!Pilot.available()||!Pilot.allowed())throw Error(source?'Enable private tutor or choose a lesson.':'Offline. Choose + → Lessons.');
  const body=S.payload(state,t,action,source,crop,text,summary);
  const plan=P.planTurn(body);
  const inputs=action==='observe'?{}:{evidenceEvents:S.evidenceTrail(p()).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,summary?.turnID?2:3).map(e=>e.id),...(body.study.reference?{reference:body.study.reference}:{})};
  const data=await native('request',{body,tag:t,turn:request,observation:action==='observe',...(directAccount?{plan:{system:plan.system,structured:plan.structured,receipt:plan.receipt}}:{})});
  if(data.accessEnded)throw Object.assign(Error(data.accessEnded),{accessEnded:true});
  if(data.source?.documentId!==source.id||data.source?.page!==source.page||data.source?.contentHash!==crop.hash)
    throw Error('The tutor returned a different source. Your draft is kept.');
  if(summary?.turnID&&!data.policy)throw Error('This tutor needs the pilot relay update. You can still use local lessons.');
  if(data.policy&&!samePolicy(data.policy,plan.receipt))throw Error('The tutor returned a different help level or turn.');
  const result=P.validateReply(plan,data.result);
  return {...result,model:data.model,evidence:{...S.evidence(source,t,crop.revision==null?null:crop,action,
    plan.receipt,data.policy&&!directAccount?'validated relay':'validated on device',data.model,'assistance'),...inputs}};
}
function samePolicy(received,expected){
  return ['version','skill','session','problem','revision','turnID','attemptID'].every(k=>received?.[k]===expected[k]);
}
async function dispatch(action, suggestion=null){
  if(!Pilot.allowed())return;
  if(action==='ask'&&!suggestion){
    const command=p().draft.trim();
    if(/^(?:please )?(?:let me try (?:it )?alone|try alone)[.!?]*$/i.test(command)){
      p().draft='';await Pilot.begin();return;
    }
    if(/^(?:please )?(?:find (?:me )?a source|find a reading|search (?:the )?web)\b/i.test(command)){
      p().draft='';await Pilot.sources(command);await save();return;
    }
    const model=Pilot.figureCommand(command);
    if(model&&!request){p().draft='';await Pilot.showModel(model);return;}
  }
  if(!Pilot.authorize(()=>dispatch(action,suggestion)))return;
  if(hintText?.local){hintText='';render();}
  Pilot.dismiss();
  const submitted=action==='ask'&&!suggestion;
  const stamp=Pilot.stamp, problem=p(),draft=suggestion?.question||problem.draft.trim();
  const valid=()=>Pilot.allowed()&&Pilot.stamp===stamp&&p()===problem;
  if(action==='ask' && /^((please )?(make|create|build|give me) (me )?(a )?worksheet)\b/i.test(draft))action='worksheet';
  if(action==='ask' && /^((please )?check (my|this|the) (step|work|line|answer))\b/i.test(draft))action='check';
  if(action==='ask' && /^(wait|hold on|let me think|pause|one moment)[.!… ]*$/i.test(draft)){Pilot.halt('Take your time.');return;}
  if(action==='ask'){
    if(/^((give me )?a? ?hint|help me start)[.!?]*$/i.test(draft))action='hint';
    if(/^(explain|why)\b/i.test(draft)&&Pilot.lesson()&&!Pilot.available())action='explain';
  }
  if(action==='ask'&&/^(?:please\s+)?(?:try another|give me another(?: problem)?)[.!]?$/i.test(draft))action='another';
  const localLesson=!Pilot.available()&&Pilot.lesson();
  if(action==='another'&&localLesson){
    S.practice(state,S.problem(localLesson.transfer),ticket(),{origin:'Local practice'});switchTo(state.index);return;
  }
  if(action==='another'&&problem.series!==null){
    const n=Math.max(...state.problems.map(q=>q.series??-1))+1,t=ticket();
    const plan=P.planTurn({action,context:{text:JSON.stringify({session:t.session,problemId:t.problem,revision:t.revision})}});
    S.practice(state,S.algebra(n),t,{origin:'Algebra practice',evidence:S.evidence(source,t,null,action,plan.receipt,'Algebra practice',null,'fresh problem')});
    switchTo(state.index);return;
  }
  if(action==='another'&&request){request=null;await native('cancelRequest');}
  if(request)return;
  if(action==='check'&&problem.reviewOf&&!problem.confidence){status('Choose your confidence in + → More.');return;}
  if(action==='check'&&!draft&&!Pilot.scope()&&!problem.attachment){status('Write or dictate your step and why it works.');return;}
  if(action==='ask'&&!draft&&!problem.attachment&&!problem.reference&&!Pilot.scope()){$('draft').focus();return;}
  if(dictation){dictation=null;await native('finishDictation');}
  metrics=await native('metrics');
  if(!valid()||request)return;
  if(suggestion && (hintText!==suggestion||metrics.revision!==suggestion.revision)){
    hintText='';render();status('Your work changed. Ask about the current step.');return;
  }
  if(directAccount&&Pilot.available()&&!Pilot.scope()&&problem.attachment){
    status('Remove the circled attachment or allow ink in Sharing settings.');return;
  }
  const attachment=problem.attachment,reference=problem.reference;
  let turnCrop=attachment,visible=null;
  if(Pilot.scope()&&!suggestion){
    // Only sample the viewport on demand, after the pen has lifted. If a
    // stroke lands during capture discard that image and sample once more.
    const deadline=performance.now()+2200;
    for(let attempt=0;attempt<2;attempt++){
      while(metrics.writing && performance.now()<deadline){
        await new Promise(resolve=>setTimeout(resolve,90));
        if(!valid()||request)return;
        metrics=await native('metrics');
      }
      if(!valid()||request||(!suggestion&&problem.draft.trim()!==draft))return;
      if(metrics.writing){Pilot.halt('Finish your stroke, then retry.');Pilot.setRetry(action);return;}
      const rev=metrics.revision;
      try{visible=await native('viewport',{includeInk:!attachment,revision:rev});}
      catch(e){
        if(!valid()||request)return;
        metrics=await native('metrics');
        if(!valid()||request)return;
        if(!attempt&&(metrics.writing||metrics.revision!==rev))continue;
        Pilot.halt('Couldn’t capture the current step.');Pilot.setRetry(action);return;
      }
      if(!valid()||request)return;
      if(metrics.revision===rev && (!visible?.crop||visible.crop.revision===rev))break;
      if(attempt){Pilot.halt('Finish your stroke, then retry.');Pilot.setRetry(action);return;}
      metrics=await native('metrics');
    }
    if(!valid()||request||problem.draft.trim()!==draft)return;
    if(!attachment&&visible?.crop)turnCrop=visible.crop;
    if(!draft&&!turnCrop&&!visible?.reference&&!visible?.figure&&!reference&&['ask','check'].includes(action)){
      status('Write a step in view or say what to check.');return;
    }
  }
  if(!suggestion&&problem.attachment&&problem.attachment.revision!==metrics.revision&&action!=='another'){
    const prior=problem.attachment,live=await native('captureForTurn',{rect:prior.rect});
    if(!valid()||problem.attachment!==prior||request)return;
    if(!live?.image){status('Finish your stroke and circle the current step again.');return;}
    turnCrop=live;metrics.revision=live.revision;
  }
  if(visible?.figure && !Pilot.figureCurrent(visible.figure.token)){
    Pilot.halt('The view changed. Ask again.');Pilot.setRetry(action);return;
  }
  const t=ticket(), crop=turnCrop, token=crypto.randomUUID(), wasAssisted=exposed(), reason=(problem.reason||'').trim();
  const isUnaidedReview=problem.reviewOf&&!wasAssisted&&problem.selfReportedUnaided;
  if(problem.prompt==='Current homework problem'&&!crop&&!draft&&!reference&&!visible?.reference&&!visible?.figure){status('Write a step or type a question.');return;}
  const evidenceKey=JSON.stringify([draft,reason,crop?.hash||'',reference||null,wasAssisted,!!isUnaidedReview]);
  let submission=problem.pendingCheck;
  silence();
  const summary=Pilot.enabled?{turnID:token,attemptID:problem.attemptID||problem.id,
    captureScope:attachment?'selected':crop?'visible step':'text',observedAt:new Date().toISOString(),reference:visible?.reference,figure:visible?.figure}:{};
  const plan=P.planTurn({action,question:draft,study:{goal:problem.prompt},context:{text:JSON.stringify({session:t.session,problemId:t.problem,revision:t.revision,...summary})}});
  const localEvidence=(origin,assistance)=>S.evidence(source,t,crop,action,plan.receipt,origin,null,assistance);
  const turn={token,epoch:speechEpoch,prefix:'',firstID:null,action,plan,crop:attachment,reference};
  if(speakEnabled() && !dictation && active)spokenTurn=turn;
  Pilot.startTurn(action,t.revision,summary.figure?.token);
  if(attachment&&crop && !suggestion)lastSentSelection={problem,attachment,crop};
  request=token;render();status('Working…');
  try{
    if(observation.pending||pageWatch?.pending){observation.reset();await native('cancelRequest');}
    if(!valid()||request!==token)return;
    if(action==='check'&&submission?.key!==evidenceKey){
      submission={id:crypto.randomUUID(),key:evidenceKey};
      problem.pendingCheck=submission;
      put(problem.reviewOf?'reviewAttempt':wasAssisted?'correction':'attempt',draft,{
        evidence:localEvidence('Learner',wasAssisted?'assisted':problem.reviewOf&&!isUnaidedReview?'unspecified':'unaided'),
        operation:submission.id,assistance:wasAssisted?'assisted':problem.reviewOf&&!isUnaidedReview?'unspecified':'unaided',
        origin:isUnaidedReview?'Self-reported unaided':wasAssisted?'After assistance':'Learner',work:crop},t);
      if(reason)put('explanation',reason,{operation:submission.id,origin:'Learner',evidence:localEvidence('Learner',wasAssisted?'assisted':'self-reported')},t);
      if(problem.reviewOf){
        const review=state.problems.find(v=>v.id===problem.reviewOf)?.review;
        if(review?.card){
          const at=new Date(),record={kind:'attempt',id:submission.id,card:review.id,at:at.toISOString(),day:day(at),
            text:draft,image:(crop||await blankCrop()).image,confidence:problem.confidence,
            assistance:isUnaidedReview?'unaided':wasAssisted?'answer_seen':'source_just_seen',blank:false};
          queue([review.card,record]);problem.awaitingRating=record;
        }
      }
      await save();
    }
    if(!valid()||request!==token)return;
    let result, origin='Private tutor';
    if(suggestion){result={body:suggestion.body,evidence:suggestion.evidence};hintText='';origin='Tutor observation';}
    else if(!Pilot.available()&&['ask','hint','check','steps','explain','formula'].includes(action)&&NoesisCoach.transferFor(problem.prompt)){
      result=NoesisCoach.transferReply(problem,action,draft);
      origin='Local transfer · text only';
    }else if(action==='worksheet'&&localLesson){
      result={title:localLesson.title,body:'Practice on paper. Explain your reasoning for each problem.',items:localLesson.questions};origin='Local lesson';
    }else if(localLesson&&action!=='another'){
      result=NoesisCoach.itemFor(problem)?NoesisCoach.itemReply(problem,action,draft):
        NoesisCoach.reply(localLesson.id,action,draft,problem.events);
      if(!result){Pilot.halt('Take your time.');return;}
      origin='Local lesson · text only';
    }else if(action==='steps'&&problem.solution){result={body:problem.solution};origin=problem.series===null?'Saved worked solution':'Algebra practice';}
    else if(action==='hint'&&hintText&&hintText.revision===metrics.revision){result={body:hintText.body,evidence:hintText.evidence};hintText='';}
    else if(!Pilot.available()&&problem.series!==null&&['ask','hint'].includes(action)&&
      (action==='hint'||/^(?:i(?: am|.m)? (?:stuck|blocked)|help(?: me)?|where (?:do i|to) start)[.!?]?$/i.test(draft))){
      result={body:'Which operation would undo the added constant, and what would you do to the other side?'};origin='Algebra practice';
    }else {
      const inputCrop=crop||await blankCrop();
      if(!valid()||request!==token)return;
      result=await provider(action,t,inputCrop,action==='check'?(draft+'\nLearner explanation: '+reason).slice(0,1750):draft||'Help with this step.',summary);
      origin=result.model||origin;
    }
    if(!valid()||request!==token||!S.matches(state,t))return;
    if(problem.attachment!==attachment||problem.reference!==reference){status('The selection changed. Ask again about the current work.');return;}
    const {model,evidence:receipt,...output}=result;
    result={model,evidence:receipt,...P.validateReply(plan,{...output,title:output.title||'Tutor'})};
    const evidence={operation:token,origin,...(Pilot.earlierStep()?{earlierStep:true}:{}),assistance:'assisted',evidence:{...(result.evidence||localEvidence(origin,'assistance')),
      ...(summary.figure?{figure:summary.figure.locator}:{}),level:action,kind:result.title,revealed:action==='steps',reason:draft.slice(0,160)||action,scope:summary.captureScope,observedAt:summary.observedAt}};
    if(action==='worksheet'){
      const sheet=Pilot.makeSheet(result.title,result.items,localLesson,result.body);
      if(submitted&&draft){put('question',draft,{operation:token,evidence:localEvidence('Learner','asked')},t);if(problem.draft.trim()===draft)problem.draft='';}
      put('worksheet',sheet.title,{...evidence,sheet},t);
      render();await save();
      if(valid())await Pilot.openSheet(sheet,true);
      status('');return;
    }
    if(action==='check')evidence.judgment=result.title;
    if(action==='another'){
      const q=result.questions?.[0];if(!q?.prompt?.trim()||!q?.answer?.trim()||q.prompt.trim()===problem.prompt.trim())throw Error('A different complete practice problem was not returned. Try again.');
      S.practice(state,S.problem(q.prompt,q.answer),t,evidence);switchTo(state.index);return;
    }
    if(!result.body?.trim())throw Error('The tutor returned no explanation. Retry your question.');
    const beforeHelp=wasAssisted;
    if(action==='check'){
      put('judgment',result.body,{...evidence,submission:submission.id},t);
      delete problem.pendingCheck;
      if(problem.reviewOf){
        const original=state.problems.find(v=>v.id===problem.reviewOf);
        if(original?.review){
          if(isUnaidedReview&&result.title==='Step supported')original.review.completed=true;
          else if(original.review.due<=Date.now()){
            problem.reviewDue??=original.review.due;
            original.review.due=Date.now()+86400000;
          }
        }
      }
      if(beforeHelp&&reason&&result.title==='Supported correction'&&problem.events.some(e=>e.kind==='attempt')&&!problem.review){
        S.review(state,t,problem.events.at(-1).id);
        if(source){
          const selected=crop||await blankCrop(),at=new Date(),review=problem.review;
          review.card={kind:'card',id:review.id,card:review.id,at:at.toISOString(),prompt:problem.prompt.slice(0,1500),
            reference:problem.solution.slice(0,3000),goal:problem.prompt.slice(0,1500),
            context:{documentId:source.id,sha256:source.sha,page:source.page,title:'Study follow-up',
              contentHash:selected.hash,image:selected.image,pageImage:selected.image,rect:selected.rect,selection:true}};
          queue([review.card,{kind:'exposure',id:crypto.randomUUID(),card:review.id,at:at.toISOString(),day:day(at)}]);
        }
        put('reviewQueued','Check this idea again tomorrow.',evidence,t);
      }
    }else{
      if(action==='ask'||(submitted&&draft))put('question',draft||'About the attached work',{operation:token,work:suggestion?null:crop,evidence:localEvidence('Learner','asked')},t);
      // Preserve explicitly submitted pre-help ink even when help was requested before a check.
      if(!suggestion&&!beforeHelp&&crop&&!problem.events.some(e=>e.kind==='attempt'))put('attempt','Attached before assistance.',{operation:token,work:crop,assistance:'unaided',evidence:localEvidence('Learner','unaided')},t);
      put(action==='steps'?'solution':action==='hint'?'hint':'reply',result.body,evidence,t);
    }
    if((submitted||action==='check')&&!suggestion&&p().draft.trim()===draft)p().draft='';
    if(action==='check'&&problem.reason===reason)problem.reason='';
    if(spokenTurn===turn && speechEpoch===turn.epoch && active && !dictation && speakEnabled()){
      const remainder=turn.prefix && result.body.startsWith(turn.prefix)?result.body.slice(turn.prefix.length):result.body;
      if(remainder.trim())readAloud(remainder,true,turn.firstID);
    }
    await save();if(request===token)status('');
  }catch(e){if(request===token){if(spokenTurn===turn)silence();Pilot.setRetry(e.accessEnded?'local':action);status(e.message);}}
  finally{if(spokenTurn===turn)spokenTurn=null;if(request===token){request=null;render();Pilot.later();void flushReviews();}}
}
const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function queue(records){
  if(source?.local){
    state.reviewRecords??={};
    for(const record of records)state.reviewRecords[record.id]=record;
  }else (state.outbox??=[]).push(records);
}
async function flushReviews(){
  if(!Pilot.allowed()||!Pilot.available()||source?.local||syncing||!source||!active||!state?.outbox?.length||Date.now()<nextSync)return;
  syncing=true;
  try{
    if(!(await native('metrics')).online)return;
    while(state.outbox.length){
      const batch=state.outbox[0];await native('recall',{records:batch});state.outbox.shift();await save();
    }
    render();
  }catch{nextSync=Date.now()+60000;}
  finally{syncing=false;}
}
$('rating').onclick=async e=>{
  const grade=Number(e.target.dataset.grade),problem=p(),attempt=problem.awaitingRating;
  if(![1,2,3].includes(grade)||!attempt)return;
  const parent=state.problems.find(v=>v.id===problem.reviewOf);
  const record={kind:'review',id:crypto.randomUUID(),card:attempt.card,at:new Date().toISOString(),attempt:attempt.id,grade,note:''};
  queue([parent.review.card,attempt,record]);delete problem.awaitingRating;
  const rated=problem.events.find(e=>e.operation===attempt.id&&e.kind==='reviewAttempt');
  put('rating',['','Again','Hard','Good'][grade],{origin:'Learner',submission:attempt.id,assistance:rated?.assistance,
    ...(rated?.evidence?{evidence:{...rated.evidence,action:'rate recall',origin:'Learner'}}:{})});
  await save();render();void flushReviews();
};
function stopAgent(){
  stopWatching();
  if(!state.paused)native('cancelObservation').catch(()=>{});
  LocalAgent.stop();state.paused=true;hintText='';observation.reset();
}
$('agentStop').onclick=()=>{stopAgent();render();status('Proactive tutor off.');};
$('agent').onclick=()=>{
  Pilot.card('agentCard');$('transient').scrollTop=0;
  const live=Pilot.scope()&&Pilot.available();
  $('agentConsent').hidden=!directAccount||live;
  $('inkAgent').hidden=!live||!p().attachment;
  $('agentCircle').hidden=!live||!!p().attachment;
  $('inkInfo').textContent=live?(p().attachment?
    'Live checks send the problem and changed ink in the circled area to '+(directAccount?'OpenRouter and its model provider':'your relay and AI provider')+' up to once every two minutes. Charges may apply. Keep chat open.':
    'For checks limited to a fixed area, circle it first.') :
    directAccount?'For checks limited to a circle, allow ink sharing first.':source?'Choose + → '+(Pilot.available()?'Sharing settings':'Private tutor')+', enable ink sharing and allow this session.':'For handwriting analysis, choose Connect your AI account on the Notebooks screen.';
};
$('agentConsent').onclick=()=>{Pilot.reviewInk();};
$('agentCircle').onclick=async()=>{
  Pilot.dismiss();
  const target=p();
  await $('attach').onclick();
  if(directAccount&&p()===target&&target.attachment&&Pilot.allowed()&&Pilot.scope())$('agent').click();
};
$('localAgent').onclick=async()=>{
  const target=p();
  const current=await native('metrics');
  if(p()!==target||!Pilot.allowed()||!current.active||$('agentCard').hidden)return;
  stopAgent();LocalAgent.start(target,current.revision);
  Pilot.dismiss();render();status('Write a step, then pause. Tap the bulb for a prompt.');
};
$('inkAgent').onclick=()=>{
  if(!Pilot.scope()||!Pilot.available()||!Pilot.allowed()||!p().attachment)return;
  stopAgent();state.paused=false;observation.digest=p().attachment.hash;
  Pilot.dismiss();render();status('Write in the circled area. Only changed ink is checked.');
};
async function openCue(){
  const cue=hintText,problem=p();
  if(!cue||request||!Pilot.allowed())return;
  if(!cue.local&&cue.question)return dispatch('ask',cue);
  const m=await native('metrics');
  if(cue!==hintText||problem!==p()||!Pilot.allowed()||!m.active||m.writing||request)return;
  hintText='';
  if(m.revision!==cue.revision){render();return;}
  const tag=S.stamp(state,m.revision),origin=cue.local?'Local proactive tutor':'Tutor observation';
  put('hint',cue.body,{origin,assistance:'assisted',
    evidence:cue.evidence||S.evidence(null,tag,null,'hint',null,origin,null,'assisted')},tag);
  render();status(cue.local?'Local prompt · based on your lesson, no ink analysis.':'Hint from your circled work.');
  await save();
}
$('showCue').onclick=()=>openCue().catch(e=>status(e.message));
async function tick(){
  void flushReviews();
  if(!state||!Pilot.allowed()||request||selecting||dictation||playing||Pilot.following)return;
  if(pageWatch)return checkPage(pageWatch);
  if(LocalAgent.active){
    const target=p(),current=await native('metrics');
    if(target!==p()||request||!Pilot.allowed()||!LocalAgent.active||dictation||playing||selecting)return;
    if(hintText&&hintText.revision!==current.revision){hintText='';render();}
    if(hintText)return;
    const cue=LocalAgent.offer(target,Pilot.lesson(),current);
    if(cue){hintText=cue;render();status('');}
    return;
  }
  if(!Pilot.available()||state.paused||!p().attachment||(Pilot.enabled&&!Pilot.scope()))return;
  metrics=await native('metrics');
  if(state.paused||!p().attachment||!Pilot.allowed())return;
  if(hintText && hintText.revision!==metrics.revision){hintText='';render();}
  await observation.sample({s:state,rev:metrics.revision,active:metrics.active,online:metrics.online,
    region:p().attachment.rect,busy:!!request||metrics.writing,lastEdit:metrics.lastEdit,
    capture:rect=>native('capture',{rect}),send:(crop,t)=>provider('observe',t,crop,'',{changes:metrics.changes}),
    valid:t=>active&&metrics.active&&Pilot.allowed()&&(!Pilot.enabled||Pilot.scope())&&S.matches(state,t)&&!request&&metrics.revision===t.revision,
    signal:(hint,question,evidence)=>{hintText={body:hint,question,evidence,revision:metrics.revision};render();}});
}
window.studyEvent=async function(kind,v){
  if(state&&kind==='finishEvaluation')return Pilot.finish(v);
  if(Pilot.locked()&&!['active','flush'].includes(kind))return;
  if(state&&kind==='beginEvaluation')return Pilot.begin();
  if(state&&kind==='openLessons'){Pilot.card('examples');return;}
  if(state&&kind==='talk')return Pilot.talk();
  if(state&&kind==='figureChanged'){Pilot.figureChanged(v);return;}
  if(state&&kind==='pageChanged'){Pilot.changed();return;}
  if(state&&kind==='followSettings'){$('agent').click();return;}
  if(state&&kind==='stopFollow'){$('agentStop').click();return;}
  if(state&&kind==='collapseTutor'&&pageWatch){
    Pilot.dismiss();Pilot.reset();silence();request=null;dictation=null;selecting=false;render();return;
  }
  if(state&&kind==='pauseTutor'){Pilot.halt('',false,true);return;}
  if(kind==='visualHelp'){
    if(v.session!==state.session || v.problem!==p().id || v.id!=='closest-point.v1')return;
    const names={animation:'Closest-point demonstration',simulation:'Closest-point distance simulation'};
    if(!Object.hasOwn(names,v.mode))return;
    const added=put('visualHelp',names[v.mode],{origin:'Offline visual lesson',assistance:'assisted',operation:v.id+'/'+v.mode});
    if(added){render();await save();}
    return;
  }
  if(kind==='visualPresentation'){visualOpen=!!v;if(state)composerLabels(p());return;}
  if(kind==='tools'){toolbar=v;if(state)render();return;}
  if(!state)return;
  if(kind==='flush'){await save();return true;}
  if(kind==='tick'){try{await tick();}catch(e){if(!state.paused){stopAgent();render();status('Ink checks stopped. '+e.message);}}return;}
  if(kind==='permissionSheet'){active=false;observation.reset();return;}
  if(kind==='active'){active=v;if(!v)Pilot.halt();return;}
  if(kind==='revision'){Pilot.staleInk(v);metrics.revision=v;if(hintText && hintText.revision!==v){hintText='';render();}return;}
  if(kind==='learnerSpeaking'){
    if(playing===v || spokenTurn?.firstID===v){const resume=Pilot.following;Pilot.halt(resume?'':'Speech stopped.');if(resume)await Pilot.talk();}
    return;
  }
  if(kind==='speechError'){if(playing===v.id)Pilot.halt(v.message);return;}
  if(kind==='speechBegan'){Pilot.began(v);return;}
  if(kind==='speechEnded'){Pilot.ended(v);if(playing===v){playing=null;speechControls();Pilot.later();}return;}
  if(kind==='voiceStopped'){Pilot.reset();speechEpoch++;spokenTurn=null;playing=null;dictation=null;render();return;}
  if(kind==='select'){if(v!==state.index)switchTo(v);return;}
  if(kind==='review'){
    const original=state.problems[v];if(!original?.review||original.review.completed||Date.now()<original.review.due)return;
    const existing=state.problems.findIndex(q=>q.reviewOf===original.id&&(q.reviewDue==null||q.reviewDue===original.review.due));
    if(existing>=0){switchTo(existing);return;}
    const q=S.reviewProblem(state,original);S.add(state,q);switchTo(state.index);
    status(q.reviewCue==='changed example'?'Try the new example from memory.':'Retry this same problem from memory.');return;
  }
  if(kind==='topic'){p().topic=String(v).trim().slice(0,150);await save();render();return;}
  if(kind==='geometrySample'){
    const existing=state.problems.findIndex(problem=>problem.sampleID==='closest-point.v1');
    if(existing>=0){if(existing!==state.index)switchTo(existing);return;}
    S.add(state,S.geometrySample());switchTo(state.index);return;
  }
  if(kind==='problem'){const prompt=String(v).trim().slice(0,1500);if(prompt){S.add(state,S.problem(prompt));switchTo(state.index);}return;}
  if(kind==='hint'){await openCue();return;}
  if(kind==='dictationError'){
    if(dictation?.id===v.id)Pilot.halt(v.message);
    return;
  }
  if(kind==='dictation'){
    if(!dictation || v.id!==dictation.id || p().id!==dictation.problem)return;
    if(Number.isInteger(v.revision)){
      if(v.revision<=(dictation.revision||0))return;
      dictation.revision=v.revision;
    }
    clearTimeout(window.endSpeech);
    const prefix=dictation.prefix, send=v.done && dictation.quick && !!v.text.trim();
    p().draft=(dictation.prefix+' '+v.text).trim().slice(0,1800);
    if(v.done)dictation=null;
    else if(Pilot.following&&v.text.trim()&&Pilot.voiceIntent(v.text,prefix)!=='hold'){
      // End the input stream only after both stable wording and a quiet
      // microphone. Never invent a final transcript from this partial one.
      const current=()=>Pilot.following&&dictation?.id===v.id&&dictation.revision===v.revision&&Pilot.allowed();
      const finish=async()=>{
        if(!current())return;
        try{
          const result=await native('endIfQuiet',{id:v.id,revision:v.revision});
          if(current()&&result==='waiting')window.endSpeech=setTimeout(finish,260);
        }catch(e){if(current())Pilot.halt(e.message);}
      };
      window.endSpeech=setTimeout(finish,1250);
    }
    render();save();
    if(v.done&&!send&&Pilot.following)Pilot.halt();
    if(send&&Pilot.voiceFinal(v.text,prefix,v.wordEndMs)){
      await dispatch('ask').catch(e=>Pilot.halt(e.message));
      Pilot.settled();
    }
    else if(v.done){render();await save();}
    return;
  }
  if(kind==='partial' && request && v.turn===request && v.problem===p().id){
    if(!v.confirmed||!spokenTurn||!samePolicy(v.policy,spokenTurn.plan.receipt)||p().attachment!==spokenTurn.crop||p().reference!==spokenTurn.reference)return;
    if(spokenTurn.action==='ask' && spokenTurn.token===request && !spokenTurn.prefix && !dictation && active){
      try{if(P.validateReply(spokenTurn.plan,{title:'Tutor',body:v.text}).body!==v.text.trim())return;}catch{return;}
      status(v.text);
      const first=firstSentence(v.text);
      if(first){spokenTurn.prefix=first;spokenTurn.firstID=readAloud(first,true);}
    }
    return;
  }
  if(kind==='error'){Pilot.halt(v);}
};
$('reason').oninput=()=>{p().reason=$('reason').value;save();};
$('confidence').onchange=()=>{p().confidence=$('confidence').value;save();};
$('aid').onchange=()=>{p().selfReportedUnaided=$('aid').checked;save();};
$('draft').oninput=()=>{
  p().draft=$('draft').value;
  // An explicit edit owns the composer. A late recognizer callback must
  // never overwrite it or submit an amended thought without a tap.
  if(dictation||Pilot.following)Pilot.halt();
  composerLabels(p());save();
};
for(const action of ['ask','steps','another','check','hint','explain','formula'])$(action).onclick=()=>dispatch(action).catch(e=>status(e.message));
function attachReference(problem,selection){
  if(p()!==problem)return;
  const text=String(selection?.text||'').trim().slice(0,500);
  if(!text){status('Select words in the reference, or enter an excerpt.');return;}
  problem.reference={text,locator:String(selection.locator||'Selected reference').trim().slice(0,120)};
  $('referenceEntry').open=false;$('referenceText').value='';$('referenceLocator').value='';
  render();save();status('Reference excerpt attached to this problem.');
}
$('attachReference').onclick=async()=>{
  const problem=p();try{attachReference(problem,await native('readReferenceSelection'));}
  catch{if(p()===problem)status('Select text in the reference, or enter an excerpt.');}
};
$('saveReference').onclick=()=>attachReference(p(),{text:$('referenceText').value,locator:$('referenceLocator').value});
$('removeReference').onclick=()=>{delete p().reference;render();save();};
$('solution').onclick=()=>dispatch('steps').catch(e=>status(e.message));
$('demo').onclick=()=>native('openDemo',{id:'closest-point.v1'}).catch(e=>status(e.message));
$('set').onclick=()=>{if(p().draft.trim())studyEvent('problem',p().draft);else status('Type the homework problem first.');};
$('attach').onclick=async()=>{
  if(selecting){await native('cancelCircle');return;}
  const problem=p();selecting=true;render();status('Circle a small area on the notebook.');
  try{const crop=await native('circle');if(problem!==p())return;if(!crop){status('No ink attached. Circle a written step.');return;}
    stopAgent();problem.attachment=crop;observation.digest=crop.hash;await save();status('');}
  catch(e){status(e.message);}finally{selecting=false;render();}
};
$('clear').onclick=()=>{stopAgent();p().attachment=null;observation.reset();hintText='';render();save();};
$('listen').onclick=()=>{
  if(playing||spokenTurn?.prefix){silence();return;}
  silence();const reply=p().events.filter(speakable).at(-1);if(reply)readAloud(reply.text,false);
};
$('suggestion').onclick=()=>{if(hintText?.question)dispatch('ask',hintText).catch(e=>status(e.message));};
function saveSpeechOptions(){
  silence();
  native('speechOptions',{enabled:$('speakReplies').checked,choice:$('speechVoice').value}).catch(e=>status(e.message));
}
$('speakReplies').onchange=saveSpeechOptions;
$('speechVoice').onchange=saveSpeechOptions;
$('interruptible').onchange=async()=>{
  const control=$('interruptible');silence();control.disabled=true;
  try{await native('interruptible',{enabled:control.checked});}
  catch(e){control.checked=false;status(e.message);}
  finally{control.disabled=false;}
};
async function dictate(quick){
  if(!Pilot.allowed())return;
  if(dictation){
    const submit=quick && dictation.quick && !!p().draft.trim();
    dictation=null;await native('finishDictation');render();
    if(submit)await dispatch('ask');
    return;
  }
  silence();
  if(quick && request){request=null;await native('cancelRequest');}
  const id=crypto.randomUUID(),problem=p();
  dictation={id,problem:problem.id,prefix:problem.draft,quick};render();
  try{await native('voice',{id});}
  catch(e){if(dictation?.id===id){dictation=null;Pilot.halt(e.message+' You can type here.');}}
}
$('quickVoice').onclick=()=>dictate(true).catch(e=>status(e.message));
$('voice').onclick=()=>dictate(false).catch(e=>status(e.message));
$('observe').onclick=()=>{if(Pilot.enabled)return;state.paused=!state.paused;observation.reset();if(state.paused){hintText='';native('cancelObservation');}render();save();};
(async()=>{const config=await native('load');toolbar=config.tools||toolbar;if(config.speech){
    $('interruptible').checked=!!config.speech.interruptible;
    $('speakReplies').checked=config.speech.enabled;
    $('speechVoice').replaceChildren(...config.speech.choices.map(c=>new Option(c.label,c.id)));
    $('speechVoice').value=config.speech.choice;
  }
  nativeNotebook=config.notebook===true;
  directAccount=config.direct===true;
  if(directAccount){
    $('sharingNote').textContent='OpenRouter and its model provider receive questions, recent turns, study notes and shared attachments. Each request can use credits. Choose Stay local for offline lessons.';
    $('shareInk').checked=false;
  }
  source=config.source;
  sourceMessage=config.sourceMessage||sourceMessage;
  $('connectionNote').hidden=!!source;
  if(!source)$('connectionNote').textContent='Offline study. '+sourceMessage;
  state=config.state||S.create(config.key,config.sample);
  if(state.version!==1||state.key!==config.key)throw Error('Saved session could not be opened.');
  state.paused=true;Pilot.setup(config);
  metrics=await native('metrics');render();
  if(config.initialReviewProblemID){const index=state.problems.findIndex(q=>q.id===config.initialReviewProblemID);if(index>=0)await studyEvent('review',index);}
  await save();
})().catch(e=>status(e.message));
