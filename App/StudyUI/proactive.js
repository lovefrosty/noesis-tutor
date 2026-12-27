// This agent receives only the edit clock, a revision number and local lesson context.
// A prompt is an invitation to think, never a judgment about the handwriting.
const LocalAgent = (() => {
  let session=null;
  function start(problem,revision) {
    session={problem,revision,after:Date.now(),count:0};
  }
  function offer(problem,lesson,metrics) {
    if(!session||session.problem!==problem||!metrics.active||metrics.writing||
       metrics.lastEdit==null||metrics.revision===session.revision)return;
    const now=Date.now(),age=now-metrics.lastEdit;
    if(age<10000||age>90000||now<session.after)return;
    session.revision=metrics.revision;
    session.after=now+60000;
    const item=NoesisCoach.itemFor(problem);
    const cues=item?[item.guide[0],'What rule connects your last two lines? Try saying it without reading the question again.']:
      lesson?.cues || (problem.series!=null?
      ['What operation can you undo on both sides first?', 'How could you check your answer in the original equation?']:
      ['What is the quantity or claim you are trying to find? Mark it before choosing a method.',
       'Pick the step you are least sure of. What assumption does it depend on?',
       'Can you test that step with a simpler example or a boundary case?']);
    const seen=new Set(problem.events.filter(e=>e.kind==='hint'||e.kind==='reply').map(e=>e.text));
    const cue=cues.find(text=>text&&!seen.has(text));
    if(!cue)return;
    return {body:cue,revision:metrics.revision,local:true};
  }
  return {start,offer,stop(){session=null},get active(){return !!session}};
})();
