"use strict";
const $=id=>document.getElementById(id);
let lesson,clips=[],starts=[],idx=0,total=0,playing=false,epoch=0,snapshot=null,pdf=null,revision=0;
let hold=false;
const bridge=window.webkit?.messageHandlers?.videoLesson;
const clock=n=>Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");
const clip=()=>clips[idx];
const time=()=>starts[idx]+clip().currentTime;
async function api(body){
  if(bridge)return await bridge.postMessage(body);
  const r=await fetch("/api/video-creator",{method:"POST",headers:{"Content-Type":"application/json","X-Noesis-Video":"1"},body:JSON.stringify(body)});
  if(!r.headers.get("content-type")?.includes("json"))throw Error("Open this lesson through Noesis on your Mac.");
  const value=await r.json();if(!r.ok)throw Error(value.error||"Mac unavailable.");return value;
}
function paint(){
  const a=clip();
  const note=(playing?renderAt:draw)(lesson,idx,clamp(a.currentTime/a.duration));
  $("words").textContent=note.caption;
  const s=lesson.scenes[idx];
  $("step").textContent=(s.source||"Step "+(idx+1))+"   /   "+["Predict","Set up","Work it out","Check"][note.b];
  $("time").value=clock(time())+" / "+clock(total);
  $("seek").value=time();
  return note;
}
function outline(){
  snapshot=null;$("panel").hidden=true;$("outline").hidden=false;
}
function pause(){
  playing=false;epoch++;document.body.classList.remove("watching");
  clip()?.pause();$("play").textContent="▶ Play";
  if(total)paint();
}
async function run(){
  if(!total)return;
  outline();
  if(hold){
    hold=false;
    clip().currentTime=lesson.scenes[idx].marks[1]*clip().duration+.005;
  }
  if(time()>=total-.01)jump(0,false);
  else if(clip().ended)jump(starts[idx+1],false);
  const current=++epoch;
  playing=true;document.body.classList.add("watching");$("play").textContent="Ⅱ Pause";$("status").textContent="";
  clip().playbackRate=+$("rate").value;clip().muted=$("mute").dataset.off==="1";
  try{await clip().play()}catch(e){
    if(epoch===current){pause();$("status").textContent="Tap Play to restart the voice."}
    return;
  }
  let previous=clip().currentTime;
  function tick(){
    if(current!==epoch)return;
    const a=clip(),s=lesson.scenes[idx];
    const stop=s.pauses[0]*a.duration+.3;
    if($("wait").checked&&previous<stop&&a.currentTime>=stop){
      a.currentTime=stop;pause();hold=true;$("play").textContent="▶ Reveal";
      $("status").textContent="Take a moment to predict the next line. Choose Reveal when ready.";
      return;
    }
    previous=a.currentTime;
    paint();
    if(clip().ended){
      if(idx===clips.length-1)pause();else jump(starts[idx+1],true);
    }else requestAnimationFrame(tick);
  }
  tick();
}
function jump(position,autoplay=playing){
  if(!total)return;
  pause();outline();hold=false;$("status").textContent="";
  position=Math.min(total,Math.max(0,position));
  idx=starts.findLastIndex(x=>x<=position);
  clip().currentTime=position-starts[idx];
  const s=lesson.scenes[idx];

  [...$("scenes").children].forEach((b,j)=>b.classList.toggle("active",j===idx));
  paint();if(autoplay)run();
}
async function loadLesson(id){
  pause();outline();const ticket=++revision;
  total=0;$("play").disabled=true;$("status").textContent="Loading narration…";
  const data=lessons[id];
  try{
    const ready=await Promise.all(data.scenes.map((s,i)=>new Promise((resolve,reject)=>{
      const a=new Audio();a.preload="auto";
      a.onloadedmetadata=()=>{if(Number.isFinite(a.duration)&&a.duration>0)resolve(a);else reject()};
      a.onerror=()=>reject();a.src=s.audio||"audio/"+id+i+".mp3";a.load();
    })));
    if(ticket!==revision)return;
    clips=ready;idx=0;lesson=data;
    starts=clips.map(a=>{const start=total;total+=a.duration;return start});
    $("seek").max=total;$("title").textContent=lesson.title;$("source").textContent=lesson.source;
    $("scenes").replaceChildren(...lesson.scenes.map((s,i)=>{
      const b=document.createElement("button"),n=document.createElement("span");n.textContent=clock(starts[i]);b.append(n,s.title);
      b.onclick=()=>jump(starts[i]);return b;
    }));
    for(const key of Object.keys(lessons))$(key).classList.toggle("active",id===key);
    $("play").disabled=false;$("status").textContent="";jump(0);
  }catch(e){$("status").textContent="Could not open the audio. Reopen the lesson in Noesis."}
}
for(const key of ["laplace","sarimax","custom"])$(key).onclick=()=>loadLesson(key);
$("play").onclick=canvas.onclick=()=>playing?pause():run();
$("replay").onclick=()=>jump(starts[idx],true);
$("rate").onchange=()=>{if(total)clip().playbackRate=+$("rate").value};
$("mute").onclick=()=>{
  const off=$("mute").dataset.off!=="1";$("mute").dataset.off=off?"1":"0";
  $("mute").textContent=off?"Voice off":"Voice on";if(total)clip().muted=off;
};
function changeLine(delta){
  if(!total)return;
  const marks=lesson.scenes.flatMap((s,i)=>s.marks.slice(0,4).map(m=>starts[i]+m*clips[i].duration));
  const target=Math.max(0,Math.min(marks.length-1,marks.findLastIndex(x=>x<=time()+.02)+delta));
  const scene=Math.floor(target/4);
  const end=starts[scene]+lesson.scenes[scene].pauses[target%4]*clips[scene].duration;
  jump(playing?marks[target]+.003:end+.02,playing);
}
$("prev").onclick=()=>changeLine(-1);
$("next").onclick=()=>changeLine(1);
$("seek").oninput=()=>jump(+$("seek").value,false);
document.addEventListener("visibilitychange",()=>{if(document.hidden)pause()});
document.addEventListener("keydown",e=>{
  if($("chooser").open||e.target.closest("input,textarea,select,button"))return;
  if(e.key===" "){e.preventDefault();$("play").click()}
  if(total&&e.key.startsWith("Arrow")&&["Left","Right"].includes(e.key.slice(5)))jump(time()+(e.key==="ArrowRight"?5:-5));
});
$("ask").onclick=()=>{
  if(!total)return;
  pause();const note=paint(),s=lesson.scenes[idx],stamp=clock(time()),buffer=document.createElement("canvas");
  buffer.width=960;buffer.height=540;buffer.getContext("2d").drawImage(canvas,0,0,960,540);
  snapshot={action:"ask",page:idx+1,frame:buffer.toDataURL("image/jpeg",.82),
    context:[lesson.title,stamp,time().toFixed(2)+" seconds",s.title,note.detail,...note.board,"Current explanation: "+note.said,s.source].join("\n")};
  $("panel").hidden=false;$("outline").hidden=true;$("stamp").textContent=stamp;
  $("topic").textContent=[s.title,...note.board.slice(-1)].join(" · ");$("answer").textContent="";$("question").value="";
  $("question").focus({preventScroll:true});
  $("panel").scrollIntoView({block:"nearest"});
};
$("back").onclick=outline;$("resume").onclick=run;
$("chat").onsubmit=async e=>{
  e.preventDefault();
  const frozen=snapshot,question=$("question").value.trim();
  if(!question||!frozen||$("send").disabled)return;
  $("send").disabled=true;$("answer").textContent="Checking the paused frame…";
  try{
    const result=await api({...frozen,question});
    if(snapshot===frozen){renderReply(result.answer);$("answer").scrollIntoView({block:"nearest"})}
  }catch(e){if(snapshot===frozen)$("answer").textContent=e.message}
  finally{$("send").disabled=false}
};
$("new").onclick=()=>{pause();$("chooser").showModal()};
$("close").onclick=()=>$("chooser").close();
let pdfLib;
function loadPDF(){
  if(!pdfLib)pdfLib=new Promise((ok,fail)=>{
    const script=document.createElement("script");script.src="pdf.js";script.onload=ok;script.onerror=fail;document.head.append(script);
  });
  return pdfLib;
}
$("file").onchange=async()=>{
  const f=$("file").files[0];
  $("range").hidden=true;$("notes").value="";$("progress").textContent="";pdf=null;
  if(!f)return;
  $("generate").disabled=true;$("file").disabled=true;
  try{
    if(f.size>80e6)throw Error("Choose a file under 80 MB.");
    if(/\.pdf$/i.test(f.name)){
      await loadPDF();
      pdf=await window.pdfjsLib.getDocument({data:await f.arrayBuffer(),isEvalSupported:false}).promise;
      $("from").value=1;$("to").value=Math.min(5,pdf.numPages);
      $("from").max=$("to").max=pdf.numPages;$("total").textContent="of "+pdf.numPages;
      $("range").hidden=false;
    }else{
      const txt=await f.text();$("notes").value=txt.slice(0,12000);
      if(txt.length>12000)$("progress").textContent="Only the first 12,000 characters are selected. Edit before generating.";
    }
  }catch(e){$("progress").textContent="Could not open file. "+e.message}
  finally{$("generate").disabled=false;$("file").disabled=false}
};
async function selected(){
  const pages=[];let text=$("notes").value.trim();
  if(pdf){
    const lo=+$("from").value,hi=+$("to").value;
    if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo<1||hi<lo||hi>pdf.numPages||hi-lo>=5)throw Error("Choose one to five consecutive pages.");
    for(let n=lo;n<=hi;n++){
      const page=await pdf.getPage(n),size=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:1280/Math.max(size.width,size.height)});
      const c=document.createElement("canvas");c.width=viewport.width;c.height=viewport.height;
      await page.render({canvasContext:c.getContext("2d"),viewport}).promise;
      let image=c.toDataURL("image/jpeg",.83);
      if(image.length>400000)image=c.toDataURL("image/jpeg",.52);
      if(image.length>400000)throw Error("Page too detailed. Paste a smaller section.");
      pages.push(image);
    }
    text=("Pages "+lo+" through "+hi+" in order. "+text).slice(0,12000);
  }else if(text.length<12)throw Error("Select a lecture or enter a longer passage.");
  return {action:"generate",text,pages};
}
let pending;
$("generate").onclick=async()=>{
  const progress=$("progress"),dialog=$("chooser");
  for(const el of dialog.querySelectorAll("button,input,textarea"))el.disabled=true;
  dialog.oncancel=e=>e.preventDefault();
  try{
    progress.textContent="Preparing your lecture…";
    const request=await selected(),fingerprint=JSON.stringify(request);
    if(pending?.fingerprint!==fingerprint){
      progress.textContent="Planning the visual steps…";
      const {lesson}=await api(request);
      pending={lesson,fingerprint};
    }
    const data=pending.lesson;
    data.source="AI lesson · Check details against your lecture";
    for(const s of data.scenes){
      if(!s.beats||!s.lines)throw Error("Restart the Mac relay to enable guided steps.");
      if(!s.title.includes("?")&&s.beats[0].endsWith("?")&&s.beats[0].length<=78)s.title=s.beats[0];
    }
    for(const [i,s] of data.scenes.entries()){
      if(s.audio)continue;
      progress.textContent="Recording step "+(i+1)+" of "+data.scenes.length+"…";
      const result=await api({action:"voice",style:"guided",input:s.narration});
      if(!result.marks)throw Error("Restart the Mac relay to enable guided steps.");
      s.marks=result.marks;s.pauses=result.pauses;
      s.audio="data:audio/wav;base64,"+result.audio;
    }
    lessons.custom=data;pending=null;$("custom").hidden=false;dialog.close();progress.textContent="";
    await loadLesson("custom");
  }catch(e){progress.textContent=e.message+" You can retry without re-recording completed steps."}
  finally{dialog.oncancel=null;for(const el of dialog.querySelectorAll("button,input,textarea"))el.disabled=false}
};
loadLesson(location.hash==="#sarimax"?"sarimax":"laplace");

function renderReply(reply){
  const node=$("answer");node.replaceChildren();
  let start=0;
  for(const match of reply.matchAll(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([^$]+)\$\$/g)){
    node.append(reply.slice(start,match.index));
    const el=document.createElement("span");
    try{
      katex.render(match[1]??match[2]??match[3],el,{displayMode:!match[1],trust:false,maxExpand:300,maxSize:8});
      node.append(el);
    }catch{node.append(match[0])}
    start=match.index+match[0].length;
  }
  node.append(reply.slice(start));
}
