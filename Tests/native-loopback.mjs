// Use the real HTTP request handler behind an ephemeral TLS listener on this Mac.
// Never read a saved invitation, send a live turn, or change the system trust store.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:https';
import {once} from 'node:events';
import {join} from 'node:path';
import {createTutorServer} from '../service/tutor.mjs';
const [executable,scratch]=process.argv.slice(2);
const cert=join(scratch,'loopback.pem'),key=join(scratch,'loopback.key'),config=join(scratch,'test.cnf');
writeFileSync(config,'[req]\ndistinguished_name=dn\nx509_extensions=san\nprompt=no\n[dn]\nCN=localhost\n[san]\nsubjectAltName=DNS:localhost,IP:127.0.0.1\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature,keyEncipherment\n');
execFileSync('/usr/bin/openssl',['req','-new','-x509','-nodes','-days','1','-config',config,'-newkey','rsa:2048','-keyout',key,'-out',cert,'-sha256'],{stdio:'ignore'});
const digest=value=>createHash('sha256').update(value).digest('hex');
const pin=digest(execFileSync('/usr/bin/openssl',['x509','-in',cert,'-outform','DER']));
const session=randomBytes(32).toString('hex');
const receipts=[],crops=new Set(),history=[];
const cycles=process.env.NOESIS_QA_TOPIC==='cycles';
const handout=process.env.NOESIS_QA_TOPIC==='handout';
const sheet=process.env.NOESIS_QA_TOPIC==='worksheet';
const review=process.env.NOESIS_QA_TOPIC==='review';
const answers=cycles?[
  {title:'Clarify',body:'Which equation did you solve?'},
  'What is the reciprocal of this radius?',
  'How many angular steps complete one revolution?'
]:[
  {title:'Clarify',body:'Which factor changes when you move one weight?'},
  'What is the derivative of that term?',
  'How would you stack the components?'
];
async function* generate({plan,messages,source}){
    const [text,image]=messages.at(-1).content;
    if(review){
      assert.doesNotMatch(text.text,/EXCLUDED PRIVATE NOTE/);
      assert.equal(messages.some(v=>v.role==='assistant'),receipts.length===6);
      receipts.push(plan.receipt);
      const body='What did you use for the next step?';
      yield plan.structured?JSON.stringify({title:'Clarify',body}):body;
      return;
    }
    if(sheet){
      assert.doesNotMatch(text.text,/EXCLUDED PRIVATE NOTE/);
      if(receipts.length===0){
        assert.equal(plan.skill,'worksheet');
        assert.match(text.text,/Synthetic calculus/);
        yield JSON.stringify({title:'A changing slope',body:'Use the sigmoid.',items:['Locate the outer factor.','Check a negative input.','Sketch the curve.']});
      }else{
        assert.equal(plan.skill,'hint');
        assert.match(text.text,/Current worksheet item: Locate the outer factor/);
        assert.match(text.text,/Input x = -2/);
        assert.match(text.text,/dp\/dw = -0.21/);
        assert.doesNotMatch(text.text,/Synthetic calculus/);
        yield 'The input is −2. How does it change the sign of your positive outer factor?';
      }
      receipts.push(plan.receipt);crops.add(source.contentHash);
      return;
    }
    if(receipts.length===3){
      assert.match(text.text,/What changed in this graph/);
      assert.match(text.text,cycles?/Model · Cycles and decay/:/Model · Sigmoid and slope/);
      assert.match(text.text,cycles?/Recurrence modulus r = 0\.75/:/Input x = -2/);
      assert.doesNotMatch(text.text,/Synthetic calculus|Synthetic time series/);
    }else if(handout){
      assert.match(text.text,/Noesis-Practice.pdf · p. 1/);
      assert.match(text.text,/Move one weight/);
      assert.doesNotMatch(text.text,/A different rhythm|Change the input|The popular rule/);
    }else assert.match(text.text,cycles?/Synthetic time series/:/Synthetic calculus/);
    assert.doesNotMatch(text.text,/EXCLUDED PRIVATE NOTE|wrong partial/);
    if(!receipts.length)assert.match(text.text,/Check this step/i);
    const bytes=Buffer.from(image.source.data,'base64');
    assert.equal(bytes[0],255);assert.equal(bytes[1],216);
    assert.equal(source.contentHash,digest(bytes));
    assert.equal(source.page,1);
    assert.equal(plan.skill,receipts.length===0?'check':'hint');
    if(receipts.length)assert(messages.some(v=>v.role==='assistant'));
    const answer=receipts.length===3?'Which slider did you move?':answers[receipts.length];
    history.push(messages.length);
    crops.add(source.contentHash);receipts.push(plan.receipt);
    yield typeof answer==='string'?answer:JSON.stringify(answer);
  }
const relay=createTutorServer({model:'fixture-native',tokenHashes:new Set([digest(session)]),generate});
const requests=[];
const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},(request,response)=>{
  requests.push(request.url);
  relay.emit('request',request,response);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
try{
  const app=spawn(executable,[],{stdio:'inherit',timeout:75000,env:{
    ...process.env,NOESIS_REVIEW_DIR:process.env.NOESIS_REVIEW_DIR||join(scratch,'review'),
    NOESIS_QA_PIN:pin,NOESIS_QA_BEARER:session,NOESIS_QA_PORT:String(server.address().port)
  }});
  const [exit,signal]=await once(app,'exit');
  assert.equal(exit,0,'Native loop failed or timed out '+(signal||''));
  const replies=receipts;
  if(review){
    assert.deepEqual(requests,['/v1/pair',...Array(9).fill('/v1/tutor')]);
    assert.equal(replies.length,9);
    assert.equal(new Set(replies.map(t=>t.problem)).size,8);
    assert.equal(new Set(replies.map(t=>t.turnID)).size,9);
    console.log('Native review passed: ten cases, one quiet pause, nine turns, only the linked exercise shared history.');
  }else if(sheet){
    assert.deepEqual(requests,['/v1/pair','/v1/tutor','/v1/tutor']);
    assert.equal(receipts.length,2);assert.equal(crops.size,2);
    assert.notEqual(receipts[0].problem,receipts[1].problem);
    assert.equal(receipts[0].session,receipts[1].session);
    console.log('Two requests only: new worksheet, then a question about the selected item and graph.');
  }else{
    const n=handout?3:4;
    assert.deepEqual(requests,['/v1/pair',...Array(n).fill('/v1/tutor')]);
    assert.equal(receipts.length,n);
    for(const field of ['session','problem','attemptID','turnID','revision']){
      const values=receipts.map(r=>r[field]);assert(values.every(v=>v!=null));
      assert.equal(new Set(values).size,field==='turnID'?n:field==='revision'?3:1,field);
    }
    assert.equal(crops.size,3);
    assert(history[2]>history[1]&&history[1]>history[0]);
    console.log(handout?'Handout passed: three separate crop hashes and matching page, no extra dispatch in exam.':'Pinned loopback passed: 3 PencilKit crops, one model follow-up, distinct turns, one session, cumulative history, local TLS and simulated provider.');
  }
}finally{
  server.closeAllConnections();
  server.close();

}
