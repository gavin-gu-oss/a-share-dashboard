// Width in CSS pixels. The host can show only part of a wider layout viewport.
function deskBounds({layout,visible,scale,screenWidth,clip,phone}) {
  let width=layout, left=0;
  // Do not counteract an intentional pinch zoom.
  if((!scale||scale<=1.01)&&visible>=240)width=Math.min(width,visible);
  if(phone&&screenWidth>=240&&screenWidth<=600)width=Math.min(width,screenWidth);
  if(clip&&clip.width>=240&&clip.width<layout-1){
    width=Math.min(width,clip.width);
    left=Math.max(0,Math.min(clip.left,layout-width));
  }
  return {width:Math.floor(width),left:Math.floor(left)};
}
(()=>{
 const root=document.documentElement,frame=document.getElementById('desk-frame');
 const visual=window.visualViewport,probe=document.getElementById('desk-probe');
 let clip=null,pending=0;
 function measure(){
   pending=0;
   const layout=root.clientWidth;
   if(!layout)return;
   const phone=/iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent) ||
     (navigator.maxTouchPoints>0&&matchMedia('(pointer: coarse)').matches);
   const sw=window.screen?.width,sh=window.screen?.height;
   const screenWidth=window.screen?.orientation?.type?.startsWith('landscape')||Math.abs(window.orientation)===90?Math.max(sw,sh):sw;
   const box=deskBounds({layout,phone,screenWidth,visible:visual?.width,scale:visual?.scale,clip});
   frame.style.width=box.width<layout?box.width+'px':'';
   frame.style.marginLeft=box.left?box.left+'px':'';
 }
 function schedule(){if(!pending)pending=requestAnimationFrame(measure)}
 measure();
 for(const type of ['pageshow','resize','orientationchange'])window.addEventListener(type,schedule);
 visual?.addEventListener('resize',schedule);
 if(window.self!==window.top && window.IntersectionObserver){
   // A full-width fixed probe lets the browser report clipping by outer frames,
   // including an off-centre preview. No access to the parent's DOM is needed.
   const observer=new IntersectionObserver(entries=>{
     const entry=entries[entries.length-1],rect=entry.intersectionRect;
     if(!entry.isIntersecting||!rect.width||visual?.scale>1.01)return;
     clip={width:rect.width,left:rect.left-entry.boundingClientRect.left};
     schedule();
   },{threshold:Array.from({length:101},(_,i)=>i/100)});
   observer.observe(probe);
 }
})();
