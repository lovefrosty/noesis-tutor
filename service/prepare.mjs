import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {planTurn} from './policy.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');

export function limited(value, limit) {
  if (typeof value !== 'string' || value.length > limit) throw Error('Invalid field');
  return value;
}
export function prepare(body) {
  const {context:c, study, history, question, task} = body;
  if (!['question','feedback','practice'].includes(task) || c.pageImage !== '' ||
      !Array.isArray(history) || history.length > 8 || !/^[0-9a-f]{64}$/.test(c.documentId) ||
      !Number.isSafeInteger(c.page) || c.page < 1) throw Error('Invalid page context');
  const scope=JSON.parse(limited(c.text||'{}',5000));
  if (!scope || typeof scope!=='object' || Array.isArray(scope) || scope.evaluation || body.evaluation || study.evaluation)
    throw Error('Invalid study mode');
  const pilot=scope.turnID!=null || scope.attemptID!=null || scope.captureScope!=null;
  const image = limited(c.image,270000);
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image)) throw Error('Invalid crop');
  const data = image.slice(image.indexOf(',')+1);
  const bytes = Buffer.from(data,'base64');
  if (bytes.length>200000 || digest(bytes)!==c.contentHash) throw Error('Invalid attachment');
  const messages = history.map(h=>{
    if (!['user','assistant'].includes(h.role)) throw Error('Invalid turn');
    return {role:h.role,content:limited(h.content,1900)};
  });
  const goal = limited(study.goal,1500), instruction = limited(question,2000);
  const plan = planTurn(body);
  const notes=[];
  if (plan.skill!=='observe') {
    if (study.reference!=null) {
      const text=limited(study.reference.text,500), locator=limited(study.reference.locator,120);
      notes.push('Learner-selected reference evidence: '+JSON.stringify({locator,text}));
    }
    if (study.evidence!=null) {
      if (!Array.isArray(study.evidence) || study.evidence.length>(pilot?2:3) ||
          (pilot && study.evidence.some(item=>!/^\d{4}-\d{2}-\d{2}/.test(item)))) throw Error('Invalid learning history');
      notes.push('Selected problem history: '+JSON.stringify(study.evidence.map(item=>limited(item,200))));
    }
  }
  messages.push({role:'user',content:[
    {type:'text',text:['Current problem: '+goal,instruction,...notes].join('\n')},
    {type:'image',source:{type:'base64',media_type:'image/jpeg',data}}
  ]});
  // Apply coaching before the cost ceiling so every instruction is metered.
  // Practice, solutions, detailed explanations and older clients keep their
  // existing delivery contract. No generated code or learner text is trusted.
  let system=plan.system;
  if(pilot && ['hint','check'].includes(plan.skill)){
    const guide=[
      'Write the body for speech in plain text. Use at most two short sentences.',
      'A correct intermediate step deserves specific credit. If only part is complete, ask about the smallest missing operation.',
      'When a sign or factor is wrong, locate the operation that could explain it. Do not supply the repaired expression and then ask the learner to repeat it.',
      'When a number, direction or horizon is the exercise target, give the governing relationship and ask the learner to apply it. Leave the calculation and its conclusion open, even for a yes or no prompt.',
      'For a direct conceptual why or definition, give the mechanism briefly. If the learner already gave a result, verify it against the evidence before confirming.',
      'If a convention or mark is missing, ask only about that uncertainty. For roots establish the equation before judging stability.',
      'End any unfinished step with one specific question. Let the learner do that operation. Stop before the answer.'
    ];
    if(plan.skill==='check')guide.push('Use Clarify for an incomplete but plausible step. Reserve Try again for a demonstrated error.');
    system+=' '+guide.join(' ');
  }
  return {messages, plan, system, structured:plan.structured,
    source:{documentId:c.documentId, page:c.page, contentHash:c.contentHash}};
}
