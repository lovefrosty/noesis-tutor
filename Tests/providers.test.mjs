import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {ProviderFailure} from '../service/openai.mjs';
test('provider errors distinguish request and account issues without echoing private messages',()=>{
  for (const [status,code,detail,match] of [
    [400,'invalid_request_error','request must contain json',/JSON/],
    [401,'invalid_api_key','key',/credential/],
    [429,'insufficient_quota','balance',/quota/],
    [429,'rate_limit_exceeded','slow down',/busy/],
    [403,'model_not_found','denied',/model/],
    [502,null,'other',/502/]]){
    const err=new ProviderFailure(status,{code,message:detail+' PRIVATE-KEY-OR-WORK'});
    assert.match(err.message,match);
    assert(!String(err).includes('PRIVATE'));
  }
});

import {openAI} from '../service/openai.mjs';
test('a completed JSON response uses only assistant text and reconciles usage, partial answers never reach speech',async()=>{
  const envelope={status:'completed',usage:{input_tokens:503,output_tokens:43},output:[
    {type:'reasoning',summary:[]},{type:'message',role:'assistant',content:[{type:'output_text',text:'Which term changes?'}]}]};
  const provider=openAI('fixture','fixture-model',async(url,options)=>{
    assert.equal(JSON.parse(options.body).stream,false);
    return Response.json(envelope);
  });
  let usage;
  const input={structured:true,messages:[],system:'Test',recordUsage:v=>{usage=v;}};
  assert.deepEqual(await Array.fromAsync(provider.generate(input)),['Which term changes?']);
  assert.deepEqual(usage,{input:503,output:43});
  envelope.status='incomplete';
  await assert.rejects(Array.fromAsync(provider.generate(input)),ProviderFailure);
});
