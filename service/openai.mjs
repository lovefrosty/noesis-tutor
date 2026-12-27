// Never forward a provider body, key, request ID or the learner's input.
export class ProviderFailure extends Error {
  constructor(status,error) {
    const reason=error?.code;
    const detail=String(error?.message||'');
    const safe=status===0?'The Mac could not connect to the tutor provider.':
      status===200?'The tutor provider did not finish the response.':
      reason==='insufficient_quota'?'The tutor provider has no remaining quota.':
      status===401?'The tutor provider rejected the Mac credential.':
      reason==='model_not_found'||status===403?'The Mac cannot access this tutor model.':
      status===429?'The tutor provider is busy. Try again shortly.':
      status===400 && /json/i.test(detail)?'The tutor provider rejected the requested JSON format.':
      status===400 && /image/i.test(detail)?'The tutor provider could not read the ink image.':
      status===400 && /effort|reasoning/i.test(detail)?'The tutor provider rejected the reasoning setting.':
      'The tutor provider returned HTTP '+Number(status)+'.';
    super(safe);
  }
}
export function openAI(key,model,send=fetch){
  async function request(route,body,signal){
    let r;
    try {r=await send('https://api.openai.com/v1/'+route,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal});}
    catch(error){
      if(signal?.aborted)throw error;
      throw new ProviderFailure(0);
    }
    if(!r.ok){
      const data=await r.json().catch(()=>null);
      throw new ProviderFailure(r.status,data?.error);
    }
    return r;
  }
  return {
    async *generate({messages,system,structured,recordUsage},signal){
      const input=messages.map(({role,content})=>({role,content:typeof content==='string'?content:content.map(block=>block.type==='text'?{type:'input_text',text:block.text}:{type:'input_image',image_url:'data:image/jpeg;base64,'+block.source.data,detail:'low'})}));
      const options=structured?{text:{format:{type:'json_object'}}}:{};
      // Validate the full structured reply before offering a cue.
      if(options.text)input.unshift({role:'developer',content:'Return the requested JSON object only.'});
      const r=await request('responses',{model,input,instructions:system,store:false,stream:!structured,max_output_tokens:1800,...options},signal);
      if(r.headers.get('content-type')?.includes('application/json')){
        const chunks=[];let size=0;
        for await(const part of r.body){
          size+=part.byteLength;
          if(size>2000000)throw new ProviderFailure(200);
          chunks.push(part);
        }
        let result;
        try { result=JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch {throw new ProviderFailure(200);}
        const usage=result?.usage;
        if(usage)recordUsage?.({input:usage.input_tokens,output:usage.output_tokens});
        if(result?.status!=='completed'||!Array.isArray(result.output))throw new ProviderFailure(200);
        const blocks=result.output.filter(m=>m.type==='message'&&m.role==='assistant').flatMap(m=>m.content);
        if(!blocks.length||blocks.some(b=>b?.type!=='output_text'||typeof b.text!=='string'))
          throw new ProviderFailure(200);
        yield blocks.map(b=>b.text).join('');
        return;
      }
      let pending='';
      for await(const part of r.body.pipeThrough(new TextDecoderStream())){
        pending+=part;
        if(pending.length>2000000)throw Error('Oversized provider frame');
        const lines=pending.split('\n');pending=lines.pop();
        for(const line of lines){
          if(!line.startsWith('data:'))continue;
          const data=line.slice(5).trim();if(data==='[DONE]')break;
          const e=JSON.parse(data);
          if(e.type==='response.output_text.delta')yield e.delta;
          if(e.type==='response.completed'){
            const usage=e.response?.usage;
            recordUsage?.({input:usage?.input_tokens,output:usage?.output_tokens});
            return;
          }
          if(['error','response.failed','response.incomplete'].includes(e.type))throw new ProviderFailure(200);
        }
      }
      throw new ProviderFailure(200);
    },
    async speech({text,voice},signal){
      const r=await request('audio/speech',{model:'gpt-4o-mini-tts',input:text,voice,response_format:'mp3'},signal);
      if(!r.headers.get('content-type')?.startsWith('audio/'))throw Error('Invalid provider audio');
      const chunks=[]; let size=0;
      for await (const part of r.body) {
        size+=part.byteLength;
        if(size>4194304)throw Error('Oversized audio');
        chunks.push(part);
      }
      const bytes=Buffer.concat(chunks);
      if(!bytes.length||bytes.length>4194304)throw Error('Invalid audio size');
      return bytes;
    }
  };
}
