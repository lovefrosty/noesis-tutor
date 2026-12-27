import {lessons} from "./timing.js"; import {fit} from "./orders.js"; export function renderer(canvas){const g=canvas.getContext("2d");
const paper="#07131f", ink="#f5f7fa",teal="#61eccb",gold="#ffcd79",blue="#80bafa",muted="#9fb4c8",grid="#213547";
const clamp=x=>Math.max(0,Math.min(1,x)), ease=x=>(1-Math.cos(Math.PI*clamp(x)))/2;
const mix=(a,b,t)=>a+(b-a)*t,range=n=>Array.from({length:n},(_,i)=>i);
const fmt=x=>Number(x.toPrecision(5)).toString();
function text(v,x,y,size,color=ink,align="left",w=1180,font="system-ui",weight=500){
  g.fillStyle=color;g.font=weight+" "+size+"px "+font;g.textAlign=align;g.textBaseline="middle";g.fillText(v,x,y,w);
}
function path(points,color,width=3,fill=false,dash=[]){
  g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
  g.lineCap="round";g.lineJoin="round";g.lineWidth=width;g.setLineDash(dash);
  if(fill){g.fillStyle=color;g.fill()}else{g.strokeStyle=color;g.stroke()}g.setLineDash([]);
}
function dot(x,y,color,r=7){
  g.fillStyle=color+"36";g.beginPath();g.arc(x,y,r+7,0,Math.PI*2);g.fill();
  g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
}
const gray="#64809b",chalk="#d7e4f1";
function axis(min,max,lo,hi,label,unit,left=104,right=715,top=216,bottom=508){
  const X=x=>mix(left,right,(x-min)/(max-min)),Y=y=>mix(bottom,top,(y-lo)/(hi-lo));
  text(label,left,top-38,24,muted,"left",right-left);
  for(const f of [0,.25,.5,.75,1]){
    const y=mix(lo,hi,f);
    path([[left,Y(y)],[right,Y(y)]],grid,1.5);
    if(f*2%1===0)text(fmt(y),left-12,Y(y),22,muted,"right",75);
    const x=mix(min,max,f);
    path([[X(x),bottom],[X(x),top]],grid,1);
    if(unit&&f*2%1===0)text(fmt(x),X(x),bottom+25,22,muted,"center",80);
  }
  if(lo<=0&&hi>=0)path([[left,Y(0)],[right,Y(0)]],gray,2);
  text(unit,(left+right)/2,bottom+57,21,muted,"center",right-left);
  const pts=a=>a.map(([x,y])=>[X(x),Y(y)]);
  function trace(fn,color,end=max,fill=false,thickness=4){
    const xy=pts(range(160).map(i=>{const x=mix(min,end,i/159);return [x,fn(x)]}));
    if(fill)path([[left,Y(0)],...xy,[X(end),Y(0)]],color+"35",0,true);
    path(xy,color,thickness);
  }
  return {X,Y,pts,trace,line:(a,c,w,d)=>path(pts(a),c,w,false,d)};
}
function tag(str,x,y,c=gold,size=25,max=310){
  g.font="600 "+size+"px system-ui";
  const w=Math.min(max,g.measureText(str).width),h=size+12;
  x=Math.min(733-w/2,Math.max(80+w/2,x));
  g.fillStyle="#07131ff5";g.beginPath();g.roundRect(x-w/2-8,y-h/2,w+16,h,7);g.fill();
  text(str,x,y,size,c,"center",max,"system-ui",600);
}
function arrow(x,y,a,b,t,c=gold){
  if(t<.02)return;
  const m=mix(x,a,t),n=mix(y,b,t),angle=Math.atan2(b-y,a-x);
  path([[x,y],[m,n]],c,3);
  g.save();g.translate(m,n);g.rotate(angle);path([[-10,-6],[0,0],[-10,6]],c,3);g.restore();
}
function guide(a,x,y,c=gold){
  a.line([[x,0],[x,y]],c,2,[5,6]);dot(a.X(x),a.Y(y),c);
}
function mapping(b,u){
  const z=ease((u-.03)/.46);
  const setting=b<2?1:b===2?1+z:2+2*z;
  // Use the displayed dial position in both domains, including in a paused frame.
  const s=Math.round(setting*100)/100;
  return {s,h:1/(1+s)};
}
function laplace(mode,b,u){
  const z=ease((u-.03)/.46);
  if(mode==="strips"){
    const {X,Y,trace}=axis(1,2,0,12,"Height     3t²","time  t");
    const n=b<2?8:b===2?8+Math.round(48*z*z):56;
    if(b)for(let j=0;j<n;j++){
      if(b===1&&j!==4)continue;
      const h=3*(1+(j+.5)/n)**2;
      g.fillStyle=b===1?gold:"#23595c";
      const height=(Y(0)-Y(h))*(b===1?z:1);
      g.fillRect(X(1+j/n)+1,Y(0)-height,611/n-2,height);
    }
    trace(x=>3*x*x,teal,b?2:1+ease(u/.65));
    if(b===1&&z>.75){
      tag("height",X(1.38),Y(4));tag("Δt",X(1.5625),Y(8.6));
      arrow(X(1.5),Y(7.9),X(1.625),Y(7.9),1);
    }
    if(b>=2)tag(b===2?n+" strips":"Area = 7",X(1.23),Y(10));
    return;
  }
  if(mode==="map"){
    const {s,h}=mapping(b,u);
    const a=axis(0,6,0,1,"e⁻ᵗ   ×   weight","time  t",98,363);
    a.trace(x=>Math.exp(-(1+s)*x),teal,6,true);
    tag("Area  "+h.toFixed(3),245,271,teal,22);
    if(b===0)return;
    const r=axis(0,4,0,1,"Area   F(s)","setting  s",483,724);
    const p=b===1?ease((u-.32)/.54):1;
    if(b===1){
      const x=mix(247,r.X(s),p),y=mix(301,r.Y(h),p);
      path([[247,301],[x,y]],gold,2,false,[4,7]);dot(x,y,gold);
    }
    if(p>.95){
      if(b>=2)r.trace(v=>1/(1+v),gold,s);
      r.line([[0,h],[s,h],[s,0]],gold,2,[4,6]);dot(r.X(s),r.Y(h),gold);
      tag("("+s.toFixed(2)+", "+h.toFixed(3)+")",604,276,gold,22,218);
    }
    return;
  }
  if(["decay","weight","half","boundary"].includes(mode)){
    const boundary=mode==="boundary";
    const s=mode==="decay"?0:mode==="weight"?(b===0?0:b===1?z:1):
      boundary?(b===0?1:b===1?1-z:b===2?-z:-1):1;
    const a=axis(0,6,0,1,boundary?"Effective decay rate   ·   "+(1+s).toFixed(2):
      mode==="decay"?"Signal   e⁻ᵗ":"Weighted signal   ·   s = "+s.toFixed(2),"time  t");
    const {X,Y,trace,line}=a,f=x=>Math.exp(-(1+s)*x);
    const end=mode==="decay"?(b===0?0:b===1?1:b===2?1+z:2+4*z):boundary&&b===3?1+5*z:6;
    trace(x=>Math.exp(-x),s===0?teal:gray);
    if(end>0)trace(f,teal,end,true);
    if(mode==="decay"&&b){
      guide(a,end,f(end));tag("T = "+end.toFixed(1),X(end),Y(.78));
      if(b>=2)tag("Area  "+(1-f(end)).toFixed(3),X(4.4),Y(.57),teal);
    }else if(mode==="weight"&&b>=2){
      const x=b===2?0:z;
      if(x>.03){line([[x,f(x)],[x,Math.exp(-x)]],gold,3);dot(X(x),Y(Math.exp(-x)),blue)}
      dot(X(x),Y(f(x)),gold);
      tag("t = "+x.toFixed(1),X(x)+93,Y(f(x))-6);
      if(b===3&&z===1)tag("new height  0.135",X(3.8),Y(.31),teal);
    }else if(mode==="half"){
      const y=.36,old=-Math.log(y);
      if(b===0||b===1){
        line([[0,y],[old,y]],gold,2,[4,6]);dot(X(old),Y(y),blue);dot(X(old/2),Y(y),teal);
        tag("same height",X(2.1),Y(y));
      }else if(b===3)tag("Area = ½",X(3.8),Y(.53),teal);
    }else if(boundary&&b>=2)tag("s = "+s.toFixed(2),X(4.7),Y(.52));
    return;
  }
  const a=axis(0,2,0,4,"Degrees above room temperature","time  t");
  const {trace,X,Y,line}=a,y=x=>3*Math.exp(-2*x);
  if(mode==="cool"&&b<2){
    dot(X(0),Y(3),teal);tag("Where next?",X(1),Y(2));return;
  }
  trace(y,teal,mode==="cool"&&b===2?2*z:2);
  dot(X(0),Y(3),teal);tag("3°",X(0)+36,Y(3)-30,teal);
  if(mode==="slope"){
    const x=.16+.42*(b===0?z:1),v=y(x);
    line([[x-.16,v*1.32],[x+.38,v*.24]],gold,4);dot(X(x),Y(v),gold);
    tag("y′ = −2y",X(1.35),Y(2.72));
    if(b===2){dot(X(0),Y(3),gold);tag("lower endpoint",X(.64),Y(3.04))}
  }else if(mode==="cool"&&b>=2){
    const half=Math.log(2)/2;
    if(b===2&&u<.5)return;
    line([[0,1.5],[half,1.5]],muted,2,[4,5]);
    guide(a,half,1.5,teal);tag("halfway   0.347",X(1.19),Y(2.1),teal);
    if(b===3){trace(x=>3*Math.exp(-4*x),gold,2*z);if(z>.18){guide(a,half/2,1.5);tag("halfway   0.173",X(1.19),Y(1.44))}}
  }else if(mode==="solve"){tag("y′ = −2y",X(1.35),Y(2.72))}
}
function sarimax(mode,b,u){
  const z=ease((u-.04)/.54),[c,lift,ar,ma,week]=fit.params;
  const {rows,terms,pred,ci}=fit, raw=rows.map(([d,x,y])=>[d,y]);
  const residual=rows.slice(0,21).map(([d,x,y])=>[d,y-c-x*lift]);
  const r=d=>residual[d-260][1];
  if(mode==="ma"){
    const obs=raw[20][1],predicted=obs-terms[5]/ma;
    const a=axis(0,2,113,114.4,"Day 280   ·   orders","",112,705);
    const levels=[c+lift,obs,predicted];
    for(let j=0;j<(b?3:2);j++){
      const h=levels[j],color=[gray,teal,gold][j];
      a.line([[.1,h],[1.96,h]],color,3);
      tag(["Baseline with promotion","Actual orders","One-step prediction"][j],305,a.Y(h),color,22);
    }
    if(b>=2){
      arrow(578,a.Y(predicted)+2,578,a.Y(obs)-2,b===2?z:1);
      tag("−0.71",639,a.Y(113.73));
    }
    return;
  }
  if(mode==="first"){
    const a=axis(0,4,95,98,"Running forecast   ·   orders","terms added");
    let v=c;
    const vals=[[0,v]];
    for(const [j,val] of terms.slice(2).entries())vals.push([j+1,v+=val]);
    const n=b===0?0:b===1?2*ease(u/.83):b===2?2+2*ease(u/.84):4;
    const points=vals.slice(0,Math.floor(n)+1);
    if(n%1)points.push([n,mix(points.at(-1)[1],vals[Math.ceil(n)][1],n%1)]);
    a.line(points,teal,4);const [x,y]=points.at(-1);dot(a.X(x),a.Y(y),gold);
    tag(y.toFixed(2),a.X(x)+45,a.Y(y)-37);
    tag(["Baseline","Daily","Weekly","Interaction","Surprise"][Math.ceil(n)],555,255,teal);
    return;
  }
  if(mode==="ar"&&b===1&&z<1){
    // Track the last observed day as the camera closes in on its deviation.
    const left=mix(260,280,z),right=mix(288,281,z);
    const lens=axis(left,right,-20*(1-z),mix(20,.14,z),"Zooming in on day 280","day");
    g.save();g.beginPath();g.rect(96,210,625,310);g.clip();
    lens.line(residual,teal,4);
    guide(lens,280,r(280),teal);g.restore();return;
  }
  if(mode==="ar"&&b>0){
    const a=axis(280,281,0,.14,"Magnified deviation   ·   orders","day");
    const value=r(280);
    guide(a,280,value,teal);tag("+0.103",218,a.Y(value),teal);
    if(b>=2){
      const t=b===2?ease((u-.28)/.64):1,now=mix(value,value*ar,t);
      a.line([[280,value],[280+t,now]],gold,3);dot(a.X(280+t),a.Y(now),gold);
      if(b===3)tag("+0.047",614,a.Y(now));
    }
    return;
  }
  const forecast=mode==="band"||mode==="reveal",orders=["orders","lags","residual"].includes(mode);
  const k=mode==="residual"&&b===3?z:0;
  const zoom=forecast?1:0;
  const a=axis(zoom?278:260,288,orders?mix(72,-20,k):forecast?72:-20,
    orders?mix(136,20,k):forecast?136:20,orders&&k<1||forecast?"Orders per day   ·   synthetic":"Deviation from fitted level","day");
  const {X,Y,line}=a;
  const history=(orders?rows.map(([d,x,y])=>[d,y-k*(c+lift*x)]):forecast?raw:residual).slice(zoom?18:0,21);
  line(history,orders&&k<1||forecast?blue:teal,3.5);
  history.forEach(([d,v])=>dot(X(d),Y(v),orders&&k<1||forecast?blue:teal,3));
  function post(d,v,name,color=gold){
    guide(a,d,v,color);
    tag(name,X(d),Y(v)-43,color,23);
  }
  if(orders){
    const value=history.at(-1)[1];
    if(mode==="lags"){
      const d=[281,280,274,280][b];
      if(b===1||b===2){
        arrow(X(281),233,X(d),233,z);
        if(z>.65)post(d,raw[d-260][1],"Day "+d);
      }else if(b===3)post(280,value,"Promotion");
      else tag("Tomorrow",X(d),345);
    }else if(mode==="residual"){
      if(b===2){
        const level=c+lift*z;
        line([[277,level],[283,level]],gold,3,[6,4]);tag("Expected  "+level.toFixed(2),X(266),252);
      }
      post(280,value,b===1?"Promotion":b===3?"r = "+value.toFixed(2):"113.375");
    }else{
      post(280,value,b>=2?"Promotion":"Day 280");
      if(b>0){path([[X(281),221],[X(281),505]],gray,2,false,[5,6]);tag("?",X(283),368,gold,38)}
    }
    return;
  }
  if(forecast){
    const n=mode==="reveal"||b===3?7:b<2?1:1+Math.round(6*z);
    if(b>0||mode==="reveal"){
      const edges=[0,1].map(j=>ci.slice(0,n).map((a,i)=>[X(281+i),Y(a[j])]));
      if(n===1)line([[281,ci[0][0]],[281,ci[0][1]]],teal+"99",17);
      else path([...edges[0],...edges[1].reverse()],teal+"35",0,true);
    }
    const points=pred.slice(0,n).map((v,i)=>[281+i,v]);
    line([history.at(-1),...points],teal,4);points.forEach(([d,v])=>dot(X(d),Y(v),teal,4));
    if(mode==="band"){
      if(b<2){dot(X(281),Y(100),gold);tag("100 orders?",X(281),Y(112))}
      if(n>=5)tag("Promo",X(285),Y(130));
    }else if(b){
      const actual=raw.slice(21,b===1?21+Math.round(7*z):28);
      if(b>=2)actual.forEach(([d,v])=>line([[d,pred[d-281]],[d,mix(pred[d-281],v,b===2?z:1)]],ink,3));
      line(actual,gold,3);actual.forEach(([d,v])=>dot(X(d),Y(v),gold,4));
      tag("Actual",X(281),248,gold);tag("Forecast",X(285),248,teal);
      if(b===1&&z>.9)tag("↑ 286",X(286),Y(80));
    }
    return;
  }
  if(mode==="diff"){
    const d=b===0?276:b===1&&z<.5?276:277;
    dot(X(276),Y(r(276)),gold);dot(X(277),Y(r(277)),gold);
    if(b>=1)tag("Day "+d+"   "+r(d).toFixed(2),X(278),Y(14));
    if(b>=2)arrow(X(277),Y(r(276)),X(277),Y(r(277)),b===2?z:1);
    if(b===3)tag("+8.48",X(281),Y(-8));
    return;
  }
  if(mode==="ar"){post(280,r(280),"Day 280");return}
  const cross=mode==="cross";
  const d=cross?(b===0?280:b===1?274:273):274;
  const first=cross&&b===2?274:281;
  const t=b===3?1:ease(u/.63),px=X(mix(first,d,t));
  const y=256;
  arrow(X(first),y,X(d),y,t);
  if(cross&&b===2)path([[X(281),y],[X(274),y]],gray,2,[4,6]);
  if(t>.97){
    path([[px,y],[px,Y(r(d))]],gold,2,false,[3,5]);dot(px,Y(r(d)),gold);
    tag("Day "+d,px,221);
    if(b>0&&!cross)tag("−2.676",px,Y(r(d))+39);
  }
}
function generated(s,b,u){
  const {values:v,mode:m,parameter:k}=s;
  const t=b<2?0:b===2?ease((u-.08)/.68):1;
  if(m==="explain"){
    text(s.xLabel,398,241,38,blue,"center",590);
    if(b>0)arrow(398,284,398,405,b===1?ease(u/.72):1);
    if(b>1)text(s.yLabel,398,456,36,teal,"center",610);
    return;
  }
  const out=v.map((x,i)=>({scale:x*k,shift:x+k,square:x*x,weighting:x*Math.exp(-Math.max(0,k)*i),line:x,difference:i?x-v[i-1]:0})[m]);
  const lo=Math.min(0,...v,...out),hi=Math.max(0,...v,...out),pad=(hi-lo||1)*.25;
  const a=axis(0,v.length-1,lo-pad,hi+pad,s.yLabel,s.xLabel);
  const i=Math.max(m==="difference"?1:0,Math.min(v.length-1,s.index));
  a.line(v.map((x,j)=>[j,x]),blue,3);
  if(t>0){
    const traced=out.map((x,j)=>[j,mix(v[j],x,t)]).slice(m==="difference"?1:0);
    a.line(traced,teal,4);
    for(const [x,y] of traced)dot(a.X(x),a.Y(y),teal,3);
  }
  if(b>0){
    const y=mix(v[i],out[i],t);
    if(t&&m!=="line")arrow(a.X(i),a.Y(v[i]),a.X(i),a.Y(y),1);
    guide(a,i,y);tag("("+i+", "+fmt(y)+")",a.X(i),a.Y(y)-32);
  }
}
function moment(s,t){
  const b=Math.max(0,s.marks.slice(0,4).findLastIndex(x=>x<=t));
  const u=clamp((t-s.marks[b])/(s.pauses[b]-s.marks[b]));
  const writing=ease((u-(b===0?.03:.32))/(b===0?.43:.49));
  const shown=s.lines[b].slice(0,Math.ceil(writing*s.lines[b].length));
  const phrases=s.beats[b].split(/(?<=[.?!])\s+(?=[A-Z])/);
  const characters=phrases.join("").length;
  let cursor=0,current=0;
  while(current<phrases.length-1&&cursor+phrases[current].length<=u*characters)cursor+=phrases[current++].length;
  return {b,u,writing,shown,caption:phrases[current],said:phrases.slice(0,current+1).join(" "),
    board:[...s.lines.slice(0,b),shown].filter(Boolean)};
}
function draw(lesson,index,t){
  const s=lesson.scenes[index],state=moment(s,t);
  const {b,u,shown,writing,caption}=state;
  if(s.mode==="map"){
    const {s:setting,h}=mapping(b,u);
    state.detail="Input f(t) = e⁻ᵗ. Weighted area from 0 to infinity at s = "+setting.toFixed(2)+" is "+h.toFixed(3)+" (rounded).";
  }
  g.fillStyle=paper;g.fillRect(0,0,1280,720);
  text(lesson===lessons.sarimax?"SARIMAX    /    SYNTHETIC DEMAND":lesson===lessons.laplace?"LAPLACE    /    TRANSFORMS":"NOESIS    /    "+s.source,60,45,20,teal,"left",850);
  text("STEP   "+String(index+1).padStart(2,"0")+"   /   "+lesson.scenes.length,1216,45,21,muted,"right");
  text(s.title,58,104,45,ink,"left",1160,"Georgia, serif",500);
  path([[59,151],[1221,151]],grid,2);path([[767,182],[767,553]],grid,2);
  if(lesson===lessons.laplace)laplace(s.mode,b,u);
  else if(lesson===lessons.sarimax)sarimax(s.mode,b,u);
  else generated(s,b,u);
  const names=["GIVEN","NEXT MOVE","WORK IT OUT","CHECK"];
  for(let j=0;j<=b;j++){
    const y=199+j*100,active=j===b;
    const line=active?shown:s.lines[j];
    const color=active?(j===3?teal:gold):"#99afc3";
    text(names[j],808,y,17,active?color:gray);
    const size=Math.max(26,Math.min(39,880/Math.max(1,s.lines[j].length)));
    g.font="500 "+size+"px Georgia, serif";
    const scale=Math.min(1,405/g.measureText(s.lines[j]).width);
    g.save();g.translate(808,y+40);g.scale(scale,1);
    // Draw a real upper limit above the lower one. Keep the marker at the
    // measured end of the visible expression during the reveal.
    let width=0;
    for(const token of line.split(/(∫[₀₁][∞ᵀ²])/)){
      if(/^∫[₀₁][∞ᵀ²]$/.test(token)){
        text("∫",width,0,size*1.15,color,"left",100,"Georgia, serif");
        text(token[1]==="₀"?"0":"1",width+size*.36,size*.27,size*.45,color,"left",30,"Georgia, serif");
        text({"∞":"∞","ᵀ":"T","²":"2"}[token[2]],width+size*.45,-size*.43,size*.49,color,"left",30,"Georgia, serif");
        width+=size*.98;
      }else{
        text(token,width,0,size,color,"left",1600,"Georgia, serif");
        width+=g.measureText(token).width;
      }
    }
    if(active&&writing>0&&writing<1){
      const x=width+5;
      path([[x,-14],[x,13]],color,2);
    }
    g.restore();
  }
  path([[60,597],[1220,597]],grid,2);
  if(b===0&&u===1){
    text("Make a prediction",640,648,30,gold,"center");
    const remaining=clamp((s.marks[1]-t)/(s.marks[1]-s.pauses[0]));
    path([[530,688],[530+220*remaining,688]],gold,3);
  }else{
    const words=caption.split(" ");let rows=[""];
    g.font="500 29px system-ui";
    for(const w of words){
      const v=(rows.at(-1)+" "+w).trim();
      if(g.measureText(v).width>1140)rows.push(w);else rows[rows.length-1]=v;
    }
    rows.forEach((v,j)=>text(v,640,654+36*(j-(rows.length-1)/2),29,chalk,"center",1150));
  }
  return state;
}
// Same chapter clock in the web view, paused image and movie renderer.
const renderAt=draw;
return draw}
