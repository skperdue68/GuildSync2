const viewer=document.getElementById('image-viewer');
const target=document.getElementById('viewer-image');
const scrollArea=viewer.querySelector('.image-scroll');
const sizeButton=document.getElementById('image-size');
let trigger=null;
document.querySelectorAll('.screenshot-open').forEach(button=>button.addEventListener('click',()=>{
 trigger=button;const img=button.querySelector('img');target.src=img.src;target.alt=img.alt;
 document.getElementById('viewer-title').textContent=button.getAttribute('aria-label').replace('Enlarge screenshot: ','');
 scrollArea.classList.remove('actual');sizeButton.textContent='Actual size';sizeButton.setAttribute('aria-pressed','false');
 viewer.showModal();scrollArea.scrollTop=0;scrollArea.scrollLeft=0;
}));
sizeButton.addEventListener('click',()=>{const actual=scrollArea.classList.toggle('actual');sizeButton.textContent=actual?'Fit to window':'Actual size';sizeButton.setAttribute('aria-pressed',String(actual));});
document.getElementById('close-viewer').addEventListener('click',()=>viewer.close());
viewer.addEventListener('click',event=>{if(event.target===viewer){const box=viewer.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)viewer.close();}});
viewer.addEventListener('close',()=>{if(trigger)trigger.focus({preventScroll:true});});
