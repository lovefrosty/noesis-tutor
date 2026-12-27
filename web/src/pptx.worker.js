import {loadDeck,deckPage} from '../shared/pptx-model.js';
let model;
const ctx=typeof OffscreenCanvas==='function'?new OffscreenCanvas(1,1).getContext('2d'):null;
const measureText=ctx?(text,spec)=>{ctx.font=`${spec.italic?'italic ':''}${spec.bold?'bold ':''}${spec.sizePx}px Arial`;const m=ctx.measureText(text);return {widthPx:m.width+Math.max(0,[...text].length-1)*(spec.letterSpacingPx||0),ascentPx:m.fontBoundingBoxAscent,descentPx:m.fontBoundingBoxDescent};}:undefined;
self.onmessage=async({data})=>{
  try{
    if(data.action==='load'){model=await loadDeck(data.bytes);self.postMessage({id:data.id,total:model.slides.length});}
    else if(data.action==='page')self.postMessage({id:data.id,...deckPage(model,data.index,measureText)});
  }catch(e){self.postMessage({id:data.id,error:'PowerPoint preview could not open this file. '+e.message});}
};
