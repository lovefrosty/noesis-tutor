'use strict';
// Models are functions of the controls. One set of quantities drives every
// readout, diagram, and accessible description. Never execute generated code.
const by=id=>document.getElementById(id), canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
const fmt=v=>Number(v.toFixed(3)),sigmoid=z=>1/(1+Math.exp(-z));
const mint='#76dbd2',gold='#ffd486', blue='#8ebfff', muted='#899bbd';
const models={
  sigmoid:{
    prompt:'Where will a small change in weight have the biggest effect?',
    controls:[['Weight w',-5,5,0.1,-1],['Input x',-3,3,0.1,1],['Bias b',-3,3,0.1,0]],
    explain:'Teal shows p = σ(wx + b). The gold tangent shows the local slope with respect to w. The outer rate is p(1 − p). Multiply it by x to measure the effect of changing w. Try x = 0, then try a negative input.',
    plot([w,x,b]){
      const f=u=>sigmoid(u*x+b),p=f(w),slope=p*(1-p)*x;
      axes(-5,5,-0.1,1.1,'w','p');
      path([-5,0.5],[5,0.5],muted,true);curve(f,mint);
      path([w,0],[w,p],blue,true);curve(u=>p+(u-w)*slope,gold);
      dot(w,p,'p',gold);
      return 'p = '+fmt(p)+'    ·    z = '+fmt(w*x+b)+'\ndp/dw = '+fmt(slope);
    }
  },
  cycles:{
    prompt:'Can you change the decay rate without changing the period?',
    controls:[['Period index t',0,12,1,3],['Recurrence modulus r',0.5,1.12,0.01,0.8],['Angle θ in degrees',30,150,5,60]],
    explain:'The sequence is rᵗ cos(tθ). Dashed lines mark ±rᵗ. A lag-polynomial root has the reciprocal modulus. Moving r through one changes decay to growth. A full rotation takes 360°/θ periods here. Dots mark the discrete observations.',
    plot([t,r,degrees]){
      const f=u=>r**u*Math.cos(u*degrees*Math.PI/180),h=Math.max(1.2,1.2*r**12);
      axes(0,12,-h,h,'t','y');
      curve(u=>r**u,blue,true);curve(u=>-(r**u),blue,true);curve(f,mint);
      for(let k=0;k<=12;k++)dot(k,f(k),'',mint,3);
      dot(t,f(t),'y',gold);
      return 'y = '+fmt(f(t))+'    ·    |lag root| = '+fmt(1/r)+'\nCycle = '+fmt(360/degrees)+' periods';
    }
  },
  projection:{
    prompt:'Move Q along the axis. When is the segment shortest?',
    controls:[['Position of Q',-2,8,0.1,1],['Height of P',1,6,0.1,4]],
    explain:'P is at (3,h) and Q is at (q,0). The squared distance is (q − 3)² + h². You can only change the horizontal part by sliding Q. At q = 3 the horizontal gap disappears.',
    plot([q,h]){
      axes(-2,8,-0.7,6.3,'q','h');
      path([3,0],[3,h],blue,true);path([3,0],[q,0],mint);path([q,0],[3,h],gold);
      dot(3,h,'P',mint);dot(q,0,'Q',gold);
      return 'Distance = '+fmt(Math.hypot(q-3,h))+'\nHorizontal gap = '+fmt(Math.abs(q-3));
    }
  }
};
let lo,hi,X,Y,frame=0,inputs=[];
function path(a,b,c,dashed=false,weight=3){
  ctx.beginPath();ctx.strokeStyle=c;ctx.lineWidth=weight;ctx.setLineDash(dashed?[8,7]:[]);
  ctx.moveTo(X(a[0]),Y(a[1]));ctx.lineTo(X(b[0]),Y(b[1]));ctx.stroke();
}
function axes(a,b,c,d,x,y){
  lo=a;hi=b;X=v=>50+500*(v-a)/(b-a);Y=v=>360-310*(v-c)/(d-c);
  ctx.clearRect(0,0,600,420);ctx.font='23px system-ui';ctx.fillStyle=muted;
  for(let i=0;i<=10;i++){
    const u=a+i*(b-a)/10;path([u,c],[u,d],'#1d2b47',false,1);
  }
  for(let i=0;i<=6;i++){
    const v=c+i*(d-c)/6;path([a,v],[b,v],'#1d2b47',false,1);
  }
  path([a,0],[b,0],muted,false,2);path([0,c],[0,d],muted,false,2);
  ctx.fillText(x,565,Y(0)+7);ctx.fillText(y,X(0)-8,31);
  ctx.fillText(String(a),36,395);ctx.fillText(String(b),537,395);
}
function curve(fn,color,dashed=false){
  ctx.save();ctx.beginPath();ctx.rect(49,48,503,315);ctx.clip();
  ctx.beginPath();ctx.setLineDash(dashed?[10,8]:[]);ctx.lineWidth=dashed?2:4;ctx.strokeStyle=color;
  for(let i=0;i<=360;i++){const t=lo+(hi-lo)*i/360;ctx.lineTo(X(t),Y(fn(t)));}
  ctx.stroke();ctx.restore();
}
function dot(x,y,name,color,r=8){
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(X(x),Y(y),r,0,2*Math.PI);ctx.fill();
  ctx.fillText(name,X(x)+9,Y(y)-13);
}
// A learner question freezes the trace on the frame the tutor receives.
// The first change after a snapshot invalidates its speech. No slider values
// or animation frames leave this view as the learner experiments.
let snapshotID=null;
window.readFigure=()=>{
  pause();
  const id=by('type').value, model=models[id];
  const settings=model.controls.map(([label],i)=>label+' = '+inputs[i].value);
  snapshotID=crypto.randomUUID();
  return {id,token:snapshotID,text:settings.join(', ')+'\n'+by('value').textContent};
};
function plot(){
  if(snapshotID){
    const old=snapshotID;snapshotID=null;
    window.webkit?.messageHandlers?.figureChange?.postMessage(old)?.catch(()=>{});
  }
  const values=inputs.map(input=>{input.labels[0].lastChild.textContent=input.value;return +input.value;});
  const text=models[by('type').value].plot(values);
  by('value').textContent=text;canvas.setAttribute('aria-label',by('type').selectedOptions[0].text+' · '+text);
}
function pause(){cancelAnimationFrame(frame);frame=0;by('play').textContent='Trace';}
function load(id){
  pause();by('type').value=Object.hasOwn(models,id)?id:'sigmoid';
  const model=models[by('type').value];
  by('prompt').textContent=model.prompt;by('explain').textContent=model.explain;
  by('sliders').replaceChildren();
  inputs=model.controls.map(([text,min,max,step,value],i)=>{
    const label=document.createElement('label'),input=document.createElement('input');
    label.htmlFor='variable'+i;label.append(text,document.createElement('strong'));
    Object.assign(input,{id:label.htmlFor,type:'range',min,max,step,value});
    input.oninput=()=>{pause();plot();};by('sliders').append(label,input);return input;
  });
  plot();
}
by('play').onclick=()=>{
  if(frame){pause();return;}
  const input=inputs[0],start=performance.now();
  function trace(now){
    const t=Math.min(1,(now-start)/6500);
    input.value=String(+input.min+(input.max-input.min)*t);plot();
    if(t<1)frame=requestAnimationFrame(trace);else pause();
  }
  by('play').textContent='Pause';frame=requestAnimationFrame(trace);
};
by('play').hidden=matchMedia('(prefers-reduced-motion: reduce)').matches;
by('step').onclick=()=>{pause();const input=inputs[0];if(+input.value===+input.max)input.value=input.min;else input.stepUp();plot();};
by('type').onchange=by('reset').onclick=()=>load(by('type').value);
document.addEventListener('visibilitychange',pause);
window.onhashchange=()=>load(location.hash.slice(1));window.pauseLab=pause;
load(location.hash.slice(1));
