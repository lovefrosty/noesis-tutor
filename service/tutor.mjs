// Run behind the owner's private HTTPS endpoint. The listener is loopback only.
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {PilotLedger, digest, fundedSettings, fundedRates, chargeCents} from './ledger.mjs';
import {openAI,ProviderFailure} from './openai.mjs';
import {limited,prepare} from './prepare.mjs';
import {validateReply} from './policy.mjs';

async function readBody(req, limit, allowEmpty=false) {
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>limit) throw Object.assign(Error('Body too large'), {status:413});
    chunks.push(chunk);
  }
  return allowEmpty && !size ? {} : JSON.parse(Buffer.concat(chunks).toString());
}
function voiceInput(body) {
  const text=limited(body.text,4096).trim();
  if (body.evaluation || !text || !['coral','onyx'].includes(body.voice)) throw Error('Invalid speech request');
  return {text, voice:body.voice};
}

// Rate bounds use UTF-8 bytes for text plus the operator's worst-case image and framing allowance.
function ceiling(input,rates) {
  let tokens=rates.overhead+Buffer.byteLength(input.system);
  for (const {content} of input.messages) {
    if (typeof content==='string') tokens+=Buffer.byteLength(content);
    else for (const block of content) if (block.type==='text') tokens+=Buffer.byteLength(block.text);
  }
  return chargeCents({input:tokens,output:1800},rates);
}

export function createTutorServer({tokenHashes=new Set(), model, generate, speech, ledger, limits, rates, dailyLimit=60}) {
  // In-process fixtures can supply a generator and an ephemeral ledger. The CLI requires explicit funding.
  const db=ledger ?? new PilotLedger(':memory:');
  const budget=limits ?? {dailyLimit,testerCents:dailyLimit,pilotCents:Number.MAX_SAFE_INTEGER,cost:{speech:1,tutor:1}};
  let accountingFailed=false;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const reject=code=>{res.writeHead(code);res.end();};
    if (req.method!=='POST' || !['/v1/tutor','/v1/pair','/v1/speech'].includes(req.url)) return reject(404);
    const match=/^Bearer ([A-Za-z0-9_-]{32,160})$/.exec(req.headers.authorization||'');
    const key=match && digest(match[1]);
    const route=req.url.slice(4);
    const stop=new AbortController();
    const timeout=setTimeout(()=>{stop.abort();if(!res.writableEnded)res.destroy();},85000);
    res.on('close',()=>stop.abort());
    let reservation,usage,phase='provider_error';
    function settle(state) {
      if (reservation==null) return;
      const id=reservation;
      reservation=null;
      try { db.finish(id,{state,usage,rates}); }
      catch(error) {
        // A pricing fault is persisted by finish(). An I/O failure also trips this process.
        if (error.status!==503) accountingFailed=true;
        throw Object.assign(Error('Accounting unavailable.'),{status:503});
      }
    }
    try {
      if (!key) return reject(401);
      if (route==='pair') {
        let body;
        try { body=await readBody(req,1024,true); } catch(error) { return reject(error.status??400); }
        const credential=db.authorized(key,tokenHashes)?{}:body?.exchange===true?db.exchange(key):null;
        if (!credential) return reject(401);
        res.setHeader('Content-Type','application/json');
        return res.end(JSON.stringify({paired:true,speech:typeof speech==='function',...credential}));
      }
      if (accountingFailed) return reject(503);
      if (!db.authorized(key,tokenHashes)) return reject(401);
      if (route==='speech' && !speech) return reject(404);
      let input;
      try {
        const body=await readBody(req,route==='speech'?26000:365000);
        input=route==='speech'?voiceInput(body):prepare(body);
      } catch (error) {return reject(error.status??400);}
      if (stop.signal.aborted) return;
      if (accountingFailed) return reject(503);
      if (route==='tutor' && rates && ceiling(input,rates)>budget.cost.tutor) return reject(413);
      reservation=db.reserve(key,route,budget,tokenHashes);
      if (route==='speech') {
        const audio=await speech(input,stop.signal);
        if (!audio?.byteLength || audio.byteLength>4194304) throw Error('Invalid audio');
        stop.signal.throwIfAborted();
        settle('ok');
        res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':audio.byteLength});
        return res.end(audio);
      }
      res.writeHead(200,{'Content-Type':'application/x-ndjson','X-Accel-Buffering':'no'});
      res.flushHeaders();
      let answer='';
      for await (const part of generate({...input,recordUsage:counts=>{usage=counts;}},stop.signal)) {
        stop.signal.throwIfAborted();
        if (typeof part!=='string' || answer.length+part.length>60000) throw Error('Invalid response');
        answer+=part;
      }
      stop.signal.throwIfAborted();
      phase='policy_error';
      const result=validateReply(input.plan,answer);
      settle('ok');
      const evidence={source:input.source,policy:input.plan.receipt};
      const frame=value=>res.write(JSON.stringify(value)+'\n');
      if (!input.structured) frame({delta:result.body,...evidence});
      frame({final:{result,model,...evidence}});
      res.end();
    } catch (error) {
      try { settle(stop.signal.aborted?'interrupted':phase); } catch(accountingError) { error=accountingError; }
      if (!res.destroyed) {
        if (res.headersSent) res.end(JSON.stringify({error:error.status===503?'Tutor access is paused. Your work is kept.':error instanceof ProviderFailure?error.message:'Tutor interrupted. Please retry.'})+'\n');
        else reject([401,429,503].includes(error.status)?error.status:error.code==='ERR_SQLITE_ERROR'?503:502);
      }
    } finally { clearTimeout(timeout); }
  });
  server.requestTimeout=90000;
  if (!ledger) server.once('close',()=>db.close());
  return server;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const env=process.env, limits=fundedSettings(env), rates=fundedRates(env,limits);
  const tokenHashes=new Set((env.NOESIS_TESTER_HASHES||'').split(',').filter(Boolean));
  if ([...tokenHashes].some(hash=>!/^[a-f0-9]{64}$/.test(hash))) throw Error('Invalid legacy tester hash.');
  let model, provider;
  if (env.OPENAI_API_KEY) {
    model=env.NOESIS_AGENT_MODEL;
    if (!model) throw Error('Set NOESIS_AGENT_MODEL to the image-capable Responses model used for your reservation calculation.');
    provider=openAI(env.OPENAI_API_KEY,model);
    if (env.NOESIS_REMOTE_SPEECH==='off') delete provider.speech;
  } else if (env.ANTHROPIC_API_KEY) {
    model=env.ANTHROPIC_MODEL||'claude-sonnet-4-6';
    const {default:Anthropic}=await import('@anthropic-ai/sdk');
    const client=new Anthropic({maxRetries:0});
    provider={async *generate({messages,system,recordUsage},signal) {
      const events=await client.messages.create({model,messages,system,max_tokens:1800,stream:true},{signal});
      let input,output,complete=false;
      for await (const e of events) {
        if (e.type==='content_block_delta' && e.delta.type==='text_delta') yield e.delta.text;
        if (e.type==='message_start' || e.type==='message_delta') {
          const u=e.type==='message_start'?e.message.usage:e.usage;
          if (u.input_tokens!=null) input=u.input_tokens+(u.cache_creation_input_tokens??0)+(u.cache_read_input_tokens??0);
          if (e.type==='message_delta') output=u.output_tokens;
        }
        if (e.type==='message_stop') complete=true;
      }
      if (!complete) throw Error('Incomplete provider stream.');
      recordUsage({input,output});
    }};
  } else throw Error('Configure the funded provider credential on the relay host.');
  const ledger=new PilotLedger(limits.file,{existing:true});
  const port=Number(env.NOESIS_PORT||8789);
  if (!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid NOESIS_PORT.');
  createTutorServer({tokenHashes,model,...provider,ledger,limits,rates}).listen(port,'127.0.0.1',()=>console.log('Private tutor listening on loopback.'));
}
