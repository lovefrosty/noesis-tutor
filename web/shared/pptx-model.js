import {loadPresentation,getSlides,getSlideText,getSlideNotes} from '@office-kit/pptx';
import {renderSlideToSvg} from '@office-kit/pptx-preview';

export const PPTX_LIMITS={maxEntries:12000,maxTotalUncompressedBytes:150*1024*1024,maxXmlPartBytes:8*1024*1024,maxTotalXmlBytes:40*1024*1024};
export async function loadDeck(bytes){
  if(bytes.byteLength>50*1024*1024)throw Error('Choose a PowerPoint under 50 MB.');
  const deck=await loadPresentation(bytes,{limits:PPTX_LIMITS}),slides=getSlides(deck);
  if(!slides.length)throw Error('This PowerPoint has no slides.');
  if(slides.length>1000)throw Error('Split presentations with more than 1,000 slides before importing.');
  return {deck,slides};
}
export function deckPage(model,index,measureText){
  if(!Number.isInteger(index)||index<0||index>=model.slides.length)throw Error('Slide is out of range.');
  const slide=model.slides[index];
  return {index,total:model.slides.length,text:getSlideText(slide),notes:getSlideNotes(slide)||'',svg:renderSlideToSvg(model.deck,slide,{textLayout:'svg',resolveFamily:()=> 'Arial',...(measureText?{measureText}:{})})};
}
