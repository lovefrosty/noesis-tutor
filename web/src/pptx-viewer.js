import DOMPurify from 'dompurify';
import './pptx-viewer.css';

class DeckWorker {
  constructor(){this.worker=new Worker(new URL('./pptx.worker.js',import.meta.url),{type:'module'});this.pending=new Map();this.next=0;
    this.worker.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data);};
    this.worker.onerror=()=>this.destroy('PowerPoint preview failed. Download the original to open it.');
  }
  call(action,data={}){return new Promise((resolve,reject)=>{const id=++this.next;const timer=setTimeout(()=>this.destroy('This presentation took too long to preview. Try a smaller deck or export it as PDF.'),30000);this.pending.set(id,{resolve,reject,timer});this.worker.postMessage({id,action,...data});});}
  destroy(message='Preview closed.'){this.worker.terminate();for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error(message));}this.pending.clear();}
}
export async function checkPresentation(bytes){const worker=new DeckWorker();try{return await worker.call('load',{bytes});}finally{worker.destroy();}}

// Slide markup is never inserted into the app. It is sanitized and displayed as
// an inert SVG image; only embedded raster images and local SVG references survive.
function slideImage(svg){
  const clean=DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true,svgFilters:true},FORBID_TAGS:['a','foreignObject','script','style','animate','set'],FORBID_ATTR:['style']});
  const doc=new DOMParser().parseFromString(clean,'image/svg+xml');
  for(const el of doc.querySelectorAll('*'))for(const attr of [...el.attributes]){
    if(/href$/i.test(attr.name)&&!/^#|^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(attr.value))el.removeAttributeNode(attr);
    else if(/url\s*\(/i.test(attr.value)&&!/^url\(#[\w.-]+\)$/.test(attr.value))el.removeAttributeNode(attr);
  }
  return URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)],{type:'image/svg+xml'}));
}
export class PresentationViewer {
  constructor(container){
    this.worker=new DeckWorker();this.closed=false;this.number=0;this.box=document.createElement('div');this.box.className='pptx-viewer';
    this.box.innerHTML='<nav aria-label="Slides"><button class="quiet" aria-label="Previous slide">‹</button><span role="status">Opening slides…</span><button class="quiet" aria-label="Next slide">›</button></nav><img class="pptx-slide" alt=""><p class="pptx-notes" hidden></p><p class="pptx-caption">Slide preview · Fonts and complex layouts may differ. Download the original for PowerPoint.</p>';
    container.append(this.box);[this.previous,this.next]=this.box.querySelectorAll('button');this.label=this.box.querySelector('[role=status]');this.img=this.box.querySelector('img');this.notes=this.box.querySelector('.pptx-notes');this.previous.disabled=this.next.disabled=true;
    this.previous.onclick=()=>this.page(this.number-1);this.next.onclick=()=>this.page(this.number+1);
  }
  async load(bytes,start=0){try{const {total}=await this.worker.call('load',{bytes});if(this.closed)return;this.total=total;await this.page(Math.max(0,Math.min(start,total-1)));}catch(e){if(!this.closed){this.label.textContent=e.message;throw e;}}}
  async page(number){
    if(this.closed||this.busy||number<0||number>=this.total)return;this.busy=true;this.beforeChange?.();this.box.setAttribute('aria-busy','true');this.previous.disabled=this.next.disabled=true;
    try{const result=await this.worker.call('page',{index:number});if(this.closed)return;const url=slideImage(result.svg);if(this.url)URL.revokeObjectURL(this.url);this.url=url;this.img.src=url;this.img.alt='Slide '+(number+1)+': '+result.text;this.notes.hidden=!result.notes;this.notes.textContent=result.notes;this.number=number;this.afterChange?.(number);this.label.textContent=(number+1)+' / '+this.total;}
    catch(e){if(!this.closed)this.label.textContent=e.message;}
    finally{this.busy=false;this.box.removeAttribute('aria-busy');if(!this.closed){this.previous.disabled=this.number<=0;this.next.disabled=this.number>=this.total-1;}}
  }
  destroy(){this.closed=true;this.worker.destroy();if(this.url)URL.revokeObjectURL(this.url);this.box.remove();}
}
