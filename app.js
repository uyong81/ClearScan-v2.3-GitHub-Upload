'use strict';
const $=id=>document.getElementById(id);
const pages=[];const queue=[];let active=null;let corners=[];let moving=-1;let noticeTimer;let processing=false;
const enc=new TextEncoder();
function notify(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('toast').classList.remove('show'),3500)}
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function loadFile(file){return new Promise((resolve,reject)=>{if(!file.type.startsWith('image/'))return reject(Error('Not an image'));const url=URL.createObjectURL(file);const img=new Image();img.onload=()=>{URL.revokeObjectURL(url);const max=2200;const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));const c=canvas(Math.round(img.naturalWidth*scale),Math.round(img.naturalHeight*scale));c.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,c.width,c.height);resolve(c)};img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Could not open image'))};img.src=url})}
async function enqueue(files){for(const file of files)queue.push(file);if(!active)nextFile()}
async function nextFile(){if(active||processing||!queue.length)return;processing=true;const file=queue.shift();try{const source=await loadFile(file);active={source,name:file.name};$('editor').classList.remove('hidden');$('editor').scrollIntoView({behavior:'smooth',block:'start'});const preview=$('original');preview.width=source.width;preview.height=source.height;preview.getContext('2d').drawImage(source,0,0);detectCorners()}catch(e){notify(e.message);active=null}finally{processing=false;if(!active)nextFile()}}
for(const id of ['camera','upload','more'])$(id).addEventListener('change',e=>{enqueue([...e.target.files]);e.target.value=''})
function fullCorners(){if(!active)return;const {width:w,height:h}=active.source;corners=[[0,0],[w-1,0],[w-1,h-1],[0,h-1]];drawCorners()}
// Pre-scan on a reduced-resolution image to keep Android memory use bounded.
// Two-stage detector: background-aware page segmentation, then quadrilateral validation.
function analyseDocument(source){
 const w=source.width,h=source.height,scale=Math.min(1,320/Math.max(w,h)),W=Math.max(40,Math.round(w*scale)),H=Math.max(40,Math.round(h*scale));
 const small=canvas(W,H);small.getContext('2d').drawImage(source,0,0,W,H);
 const rgba=small.getContext('2d',{willReadFrequently:true}).getImageData(0,0,W,H).data;
 const lum=new Float32Array(W*H),rgb=new Float32Array(W*H*3);
 for(let i=0;i<lum.length;i++){const o=4*i,r=rgba[o],g=rgba[o+1],b=rgba[o+2];lum[i]=.299*r+.587*g+.114*b;rgb[3*i]=r;rgb[3*i+1]=g;rgb[3*i+2]=b}
 const sample=[];const m=Math.max(2,Math.floor(Math.min(W,H)*.04));
 for(const [x,y] of [[m,m],[W-1-m,m],[W-1-m,H-1-m],[m,H-1-m]]){for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const n=(y+dy)*W+x+dx;sample.push([rgb[3*n],rgb[3*n+1],rgb[3*n+2]])}}
 const median=k=>sample.map(v=>v[k]).sort((a,b)=>a-b)[Math.floor(sample.length/2)];const bg=[median(0),median(1),median(2)], bgLum=.299*bg[0]+.587*bg[1]+.114*bg[2];
 // Detect light paper differing from its surroundings; connect the paper region.
 const mask=new Uint8Array(W*H),visited=new Uint8Array(W*H);let maxDelta=0;
 for(let i=0;i<lum.length;i++){const d=Math.sqrt(((rgb[3*i]-bg[0])**2+(rgb[3*i+1]-bg[1])**2+(rgb[3*i+2]-bg[2])**2)/3);if(d>maxDelta)maxDelta=d;const brighter=lum[i]-bgLum;mask[i]=(d>Math.max(19,maxDelta*.16)&&brighter>-37&&lum[i]>75)?1:0}
 const q=new Int32Array(W*H);let largest=[];
 for(let y=2;y<H-2;y+=2)for(let x=2;x<W-2;x+=2){const seed=y*W+x;if(!mask[seed]||visited[seed])continue;let head=0,tail=1;q[0]=seed;visited[seed]=1;const points=[];while(head<tail){const n=q[head++],xx=n%W,yy=Math.floor(n/W);points.push(n);for(const z of [n-1,n+1,n-W,n+W]){if(z<0||z>=mask.length||visited[z]||!mask[z])continue;const zx=z%W;if(Math.abs(zx-xx)>1)continue;visited[z]=1;q[tail++]=z}}if(points.length>largest.length)largest=points}
 if(largest.length<W*H*.13)return null;
 let minX=W,maxX=0,minY=H,maxY=0;const extremes=[{v:Infinity},{v:-Infinity},{v:-Infinity},{v:Infinity}];
 for(const n of largest){const x=n%W,y=Math.floor(n/W);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);const sum=x+y,diff=x-y;if(sum<extremes[0].v)extremes[0]={v:sum,p:[x,y]};if(diff>extremes[1].v)extremes[1]={v:diff,p:[x,y]};if(sum>extremes[2].v)extremes[2]={v:sum,p:[x,y]};if(diff<extremes[3].v)extremes[3]={v:diff,p:[x,y]}}
 const pts=extremes.map(t=>t.p),cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const area=Math.abs(pts.reduce((v,p,i)=>v+p[0]*pts[(i+1)%4][1]-pts[(i+1)%4][0]*p[1],0)/2);
 const xs=maxX-minX,ys=maxY-minY;
 if(new Set(pts.map(v=>v.join(','))).size!==4||xs<W*.35||ys<H*.35||area<W*H*.16||area>W*H*.97||pts.some((pt,i)=>cross(pt,pts[(i+1)%4],pts[(i+2)%4])<=0))return null;
 return pts.map(([x,y])=>[Math.max(0,Math.min(w-1,x/scale)),Math.max(0,Math.min(h-1,y/scale))]);
}
function detectCorners(){if(!active)return;const w=active.source.width,h=active.source.height;let found=null;try{found=analyseDocument(active.source)}catch(e){console.warn('Pre-scan fallback:',e)}
 if(found){corners=found;$('detectnote').textContent='Pre-scan detected a possible page. Verify all four corners before cropping.'}
 else{corners=[[w*.04,h*.04],[w*.96,h*.04],[w*.96,h*.96],[w*.04,h*.96]];$('detectnote').textContent='Page boundary uncertain. Align the four corners manually.'}
 drawCorners();
}
function drawCorners(){if(!active)return;const w=active.source.width,h=active.source.height,svg=$('handles');svg.setAttribute('viewBox',`0 0 ${w} ${h}`);$('outline').setAttribute('points',corners.map(p=>p.join(',')).join(' '));const r=Math.max(w,h)*.0055;$('dots').replaceChildren(...corners.map(([x,y],i)=>{const group=document.createElementNS('http://www.w3.org/2000/svg','g');const visual=document.createElementNS('http://www.w3.org/2000/svg','circle');visual.setAttribute('cx',x);visual.setAttribute('cy',y);visual.setAttribute('r',r);visual.setAttribute('class','crop-dot');const hit=document.createElementNS('http://www.w3.org/2000/svg','circle');hit.setAttribute('cx',x);hit.setAttribute('cy',y);hit.setAttribute('r',Math.max(w,h)*.026);hit.setAttribute('class','crop-hit');hit.dataset.i=i;group.append(visual,hit);return group}))}
function mapPointer(e){const rect=$('handles').getBoundingClientRect();return [Math.max(0,Math.min(active.source.width-1,(e.clientX-rect.left)/rect.width*active.source.width)),Math.max(0,Math.min(active.source.height-1,(e.clientY-rect.top)/rect.height*active.source.height))]}
// Fixed-location magnifier shows original pixels rather than covering the touch target.
function showCropMagnifier(){if(!active||moving<0)return;const node=$('crop-magnifier'),mc=$('magnifier-canvas');if(!node||!mc)return;
 const [x,y]=corners[moving],ctx=mc.getContext('2d');const src=active.source,zoom=3;
 ctx.clearRect(0,0,144,144);ctx.fillStyle='#e9eef0';ctx.fillRect(0,0,144,144);
 ctx.imageSmoothingEnabled=true;ctx.drawImage(src,x-72/zoom,y-72/zoom,144/zoom,144/zoom,0,0,144,144);
 ctx.strokeStyle='#00bb6a';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(72,10);ctx.lineTo(72,134);ctx.moveTo(10,72);ctx.lineTo(134,72);ctx.stroke();
 ctx.fillStyle='#fff';ctx.strokeStyle='#00bb6a';ctx.lineWidth=2;ctx.beginPath();ctx.arc(72,72,4,0,2*Math.PI);ctx.fill();ctx.stroke();node.classList.remove('hidden');
}
function hideCropMagnifier(){const node=$('crop-magnifier');if(node)node.classList.add('hidden')}
$('handles').addEventListener('pointerdown',e=>{if(!active)return;const p=mapPointer(e);moving=corners.reduce((best,c,i)=>Math.hypot(c[0]-p[0],c[1]-p[1])<Math.hypot(corners[best][0]-p[0],corners[best][1]-p[1])?i:best,0);e.currentTarget.setPointerCapture(e.pointerId);corners[moving]=p;drawCorners();showCropMagnifier()});$('handles').addEventListener('pointermove',e=>{if(moving<0||!active)return;corners[moving]=mapPointer(e);drawCorners();showCropMagnifier()});for(const ev of ['pointerup','pointercancel','lostpointercapture'])$('handles').addEventListener(ev,()=>{moving=-1;hideCropMagnifier()});
$('auto').onclick=()=>active&&detectCorners();$('full').onclick=fullCorners;$('cancel').onclick=()=>{active=null;$('editor').classList.add('hidden');nextFile()};
function linearSolve(A,b){const n=b.length;A=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<n;i++){let best=i;for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[best][i]))best=j;[A[best],A[i]]=[A[i],A[best]];const pivot=A[i][i];if(Math.abs(pivot)<1e-10)throw Error('Invalid crop corners');for(let k=i;k<=n;k++)A[i][k]/=pivot;for(let j=0;j<n;j++){if(j===i)continue;const ratio=A[j][i];for(let k=i;k<=n;k++)A[j][k]-=ratio*A[i][k]}}return A.map(row=>row[n])}
function warp(src,pts){
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);const signs=pts.map((_,i)=>cross(pts[i],pts[(i+1)%4],pts[(i+2)%4]));if(!signs.every(v=>v>0)&&!signs.every(v=>v<0))throw Error('Corners must form a non-crossing four-sided document');const widthA=Math.hypot(pts[1][0]-pts[0][0],pts[1][1]-pts[0][1]),widthB=Math.hypot(pts[2][0]-pts[3][0],pts[2][1]-pts[3][1]),heightA=Math.hypot(pts[3][0]-pts[0][0],pts[3][1]-pts[0][1]),heightB=Math.hypot(pts[2][0]-pts[1][0],pts[2][1]-pts[1][1]);let W=Math.round(Math.max(widthA,widthB)),H=Math.round(Math.max(heightA,heightB));if(W<50||H<50)throw Error('Crop is too small');const scale=Math.min(1,1600/Math.max(W,H));W=Math.max(1,Math.round(W*scale));H=Math.max(1,Math.round(H*scale));const targets=[[0,0],[1,0],[1,1],[0,1]];const A=[],b=[];for(let k=0;k<4;k++){const [u,v]=targets[k], [x,y]=pts[k];A.push([u,v,1,0,0,0,-x*u,-x*v]);b.push(x);A.push([0,0,0,u,v,1,-y*u,-y*v]);b.push(y)}const [a,b1,c,d,e,f,g,h]=linearSolve(A,b);const input=src.getContext('2d',{willReadFrequently:true}).getImageData(0,0,src.width,src.height),out=canvas(W,H),result=out.getContext('2d').createImageData(W,H),s=input.data,t=result.data,sw=src.width,sh=src.height;
for(let y=0;y<H;y++){const v=y/Math.max(1,H-1);for(let x=0;x<W;x++){const u=x/Math.max(1,W-1),den=g*u+h*v+1,sx=(a*u+b1*v+c)/den,sy=(d*u+e*v+f)/den,xx=Math.max(0,Math.min(sw-1,sx)),yy=Math.max(0,Math.min(sh-1,sy)),x0=Math.floor(xx),y0=Math.floor(yy),x1=Math.min(sw-1,x0+1),y1=Math.min(sh-1,y0+1),fx=xx-x0,fy=yy-y0,si00=(y0*sw+x0)*4,si10=(y0*sw+x1)*4,si01=(y1*sw+x0)*4,si11=(y1*sw+x1)*4,ti=(y*W+x)*4;for(let ch=0;ch<3;ch++){t[ti+ch]=s[si00+ch]*(1-fx)*(1-fy)+s[si10+ch]*fx*(1-fy)+s[si01+ch]*(1-fx)*fy+s[si11+ch]*fx*fy}t[ti+3]=255}}out.getContext('2d').putImageData(result,0,0);return out}
$('apply').onclick=()=>{if(!active)return;try{const base=warp(active.source,corners);pages.push({base,mode:'magic',rotate:0,strength:65});active=null;$('editor').classList.add('hidden');renderPages();nextFile();$('workspace').scrollIntoView({behavior:'smooth'})}catch(e){notify(e.message)}};
// ClearScan 2.2: all local, non-generative document restoration.
// Estimate the paper field from the brightest 20% of samples in each local tile,
// interpolate it smoothly, and process foreground strokes independently.
// The original perspective-corrected canvas is preserved for every page.
function clamp255(x){return Math.max(0,Math.min(255,x))}
function buildPaperField(data,w,h){
 const nx=Math.max(5,Math.min(22,Math.ceil(w/100))),ny=Math.max(5,Math.min(28,Math.ceil(h/100)));
 const field=new Float32Array(nx*ny);const luma=(i)=>.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const x0=Math.floor(i*w/nx),x1=Math.ceil((i+1)*w/nx),y0=Math.floor(j*h/ny),y1=Math.ceil((j+1)*h/ny);
  const bins=new Uint32Array(64);let count=0;
  const step=Math.max(1,Math.floor(Math.min((x1-x0),(y1-y0))/34));
  for(let y=y0;y<y1;y+=step)for(let x=x0;x<x1;x+=step){bins[Math.min(63,Math.floor(luma((y*w+x)*4)/4))]++;count++}
  const target=count*.80;let n=0,value=220;for(let b=0;b<64;b++){n+=bins[b];if(n>=target){value=b*4+2;break}}
  field[j*nx+i]=value;
 }
 // Diffuse neighbouring estimates without losing broad lighting gradients.
 for(let pass=0;pass<2;pass++){
  const smoothed=new Float32Array(field.length);
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   let v=field[y*nx+x]*4,total=4;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    if(!dx&&!dy)continue;const a=x+dx,b=y+dy;
    if(a>=0&&a<nx&&b>=0&&b<ny){v+=field[b*nx+a];total++}
   }
   smoothed[y*nx+x]=v/total;
  }
  field.set(smoothed);
 }
 return{field,nx,ny};
}
function sampleField(info,x,y,w,h){
 const {field,nx,ny}=info;
 const xx=Math.max(0,Math.min(nx-1,(x+.5)*nx/w-.5)), yy=Math.max(0,Math.min(ny-1,(y+.5)*ny/h-.5));
 const a=Math.floor(xx),b=Math.floor(yy),c=Math.min(nx-1,a+1),d=Math.min(ny-1,b+1),fx=xx-a,fy=yy-b;
 return (field[b*nx+a]*(1-fx)+field[b*nx+c]*fx)*(1-fy)+(field[d*nx+a]*(1-fx)+field[d*nx+c]*fx)*fy;
}
function makeTextStatistics(data,w,h){
 // Low-resolution local mean/std maps for a Sauvola-style B&W threshold.
 const factor=Math.max(1,Math.ceil(Math.max(w,h)/650));const sw=Math.ceil(w/factor),sh=Math.ceil(h/factor),n=(sw+1)*(sh+1);
 const sum=new Float64Array(n),sq=new Float64Array(n);
 for(let y=0;y<sh;y++){
  let row=0,rowSq=0;for(let x=0;x<sw;x++){
   const px=Math.min(w-1,x*factor),py=Math.min(h-1,y*factor),o=(py*w+px)*4;
   const v=.2126*data[o]+.7152*data[o+1]+.0722*data[o+2];row+=v;rowSq+=v*v;
   const z=(y+1)*(sw+1)+x+1;sum[z]=sum[z-sw-1]+row;sq[z]=sq[z-sw-1]+rowSq;
  }
 }
 return{sw,sh,factor,sum,sq};
}
function textThreshold(stat,x,y){
 const {sw,sh,factor,sum,sq}=stat;const xx=Math.floor(x/factor),yy=Math.floor(y/factor),r=Math.max(7,Math.floor(Math.min(sw,sh)*.028));
 const x0=Math.max(0,xx-r),x1=Math.min(sw,xx+r+1),y0=Math.max(0,yy-r),y1=Math.min(sh,yy+r+1),s=sw+1;
 const take=a=>a[y1*s+x1]-a[y0*s+x1]-a[y1*s+x0]+a[y0*s+x0];
 const count=(x1-x0)*(y1-y0),avg=take(sum)/count,variance=Math.max(0,take(sq)/count-avg*avg);
 return avg*(1+.22*(Math.sqrt(variance)/128-1));
}
function rescueText(image,strength=65){
 const w=image.width,h=image.height,ctx=image.getContext('2d',{willReadFrequently:true}),im=ctx.getImageData(0,0,w,h),src=im.data;
 const field=buildPaperField(src,w,h),normalized=new Uint8ClampedArray(src.length),amount=Math.min(1,Math.max(0,strength/100));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,l=.2126*src[i]+.7152*src[i+1]+.0722*src[i+2];
  const paper=Math.max(55,sampleField(field,x,y,w,h)),v=clamp255(l*245/paper);
  normalized[i]=normalized[i+1]=normalized[i+2]=v;normalized[i+3]=255;
 }
 const local=makeTextStatistics(normalized,w,h);
 // A confidence-like soft stroke mask avoids converting slight paper noise into hard black dots.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,v=normalized[i],threshold=textThreshold(local,x,y),delta=threshold-v;
  const density=Math.max(0,Math.min(1,(delta-2)/22));
  const ink=density*density*(3-2*density); // smoothstep text stroke likelihood
  const background=clamp255(248+(v-225)*.13);
  const enhanced=background*(1-ink)+Math.max(0,v*.35)*ink;
  const target=v*(1-amount)+enhanced*amount;
  normalized[i]=normalized[i+1]=normalized[i+2]=clamp255(target);
 }
 im.data.set(normalized);ctx.putImageData(im,0,0);return image;
}
function filterDocument(image,mode,strength=65){
 const w=image.width,h=image.height,ctx=image.getContext('2d',{willReadFrequently:true});const im=ctx.getImageData(0,0,w,h),d=im.data;
 const amount=Math.max(0,Math.min(1,strength/100));
 const paper=buildPaperField(d,w,h);
 const stats=mode==='bw'?makeTextStatistics(d,w,h):null;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,r=d[i],g=d[i+1],b=d[i+2],lum=.2126*r+.7152*g+.0722*b;
  const local=Math.max(45,sampleField(paper,x,y,w,h));
  // Difference from estimated paper is ink density; this is NOT a global brightness slider.
  const ink=Math.max(0,local-lum),shade=Math.max(0,Math.min(1,ink/110));
  const brightnessGain=Math.min(1.65,248/Math.max(100,local));
  const equalized=lum*brightnessGain;
  if(mode==='bw'){
   const threshold=textThreshold(stats,x,y)*Math.min(1.35,brightnessGain);
   // Soft transition keeps antialiasing / thin pen strokes, unlike hard binary cutoffs.
   const narrow=Math.max(4,12-7*amount),v=clamp255(128+(equalized-threshold)*128/narrow);
   const result=lum*(1-amount)+v*amount;d[i]=d[i+1]=d[i+2]=clamp255(result);continue;
  }
  const adjusted=clamp255(equalized+amount*(12-35*shade));
  const target=mode==='gray'?adjusted:Math.max(0,adjusted);
  if(mode==='gray'){
   const v=clamp255(lum*(1-amount)+target*amount);d[i]=d[i+1]=d[i+2]=v;continue;
  }
  // Colour-safe processing scales the original channels by corrected luma.
  // Preserve hue and retain lighter coloured marks (stamps/signatures).
  const colorAmount=mode==='color'?amount*.7:amount;
  const l=lum*(1-colorAmount)+adjusted*colorAmount;
  const ratio=lum>5?Math.min(1.8,l/lum):1;
  const saturation=mode==='color'?1:Math.max(.78,1-.16*amount*shade);
  d[i]=clamp255(l+(r-lum)*ratio*saturation);
  d[i+1]=clamp255(l+(g-lum)*ratio*saturation);
  d[i+2]=clamp255(l+(b-lum)*ratio*saturation);
 }
 ctx.putImageData(im,0,0);return image;
}
function filtered(page){
 const key=page.mode+':'+page.rotate+':'+(page.strength??65);
 if(page.cacheKey===key&&page.cache)return page.cache;
 const b=page.base,r=((page.rotate%360)+360)%360,odd=r%180!==0,c=canvas(odd?b.height:b.width,odd?b.width:b.height),ctx=c.getContext('2d',{willReadFrequently:true});
 ctx.translate(c.width/2,c.height/2);ctx.rotate(r*Math.PI/180);ctx.drawImage(b,-b.width/2,-b.height/2);
 page.cache=page.mode==='original'?c:page.mode==='ink'?rescueText(c,page.strength??65):filterDocument(c,page.mode,page.strength??65);page.cacheKey=key;
 return page.cache;
}
function syncPlacedPhotos(page){
 for(const sheet of studioSheets)for(const item of sheet.items)if(item.page===page){
   item.bitmap=filtered(page);item.thumb=null;item.aspect=item.bitmap.width/item.bitmap.height;
   item.h=item.w/item.aspect;fixPosition(item,sheet);
 }
}
function renderPages(){
 updateStudioPhotoOptions();const holder=$('pages');holder.replaceChildren();$('count').textContent=pages.length;$('empty').classList.toggle('hidden',pages.length>0);$('exportarea').classList.toggle('hidden',pages.length===0);
 pages.forEach((page,i)=>{
  const card=document.createElement('article');card.className='page';
  const preview=filtered(page).toDataURL('image/jpeg',.70);if(!studioSheets.some(sh=>sh.items.some(it=>it.page===page)))page.cache=null;
  card.innerHTML=`<div class="thumbnail"><img alt="Enhanced page ${i+1} preview"></div><div class="pageinfo"><strong>Page ${i+1}</strong><select aria-label="Enhancement for page ${i+1}"><option value="original">Original</option><option value="magic">Smart Document</option><option value="color">Natural colour</option><option value="gray">Clean grayscale</option><option value="bw">Crisp text B&W</option><option value="ink">Text Rescue (advanced)</option></select><label class="strength-label">Strength <output>${page.strength??65}%</output><input type="range" min="0" max="100" step="5" value="${page.strength??65}" aria-label="Enhancement strength for page ${i+1}"></label><button class="compare small" type="button" aria-label="Hold to compare original page ${i+1}">Hold to see original</button><div class="pagebuttons"><button data-action="left" title="Move earlier" aria-label="Move page earlier">←</button><button data-action="rotate" title="Rotate clockwise" aria-label="Rotate">↻</button><button data-action="right" title="Move later" aria-label="Move page later">→</button><button data-action="delete" class="remove" title="Delete" aria-label="Delete page">✕</button></div></div>`;
  const img=card.querySelector('img');img.src=preview;
  const select=card.querySelector('select');select.value=page.mode;
  const strength=card.querySelector('input[type=range]');strength.disabled=page.mode==='original';
  select.onchange=()=>{page.mode=select.value;page.cache=null;syncPlacedPhotos(page);renderPages();renderStudio()};
  strength.onchange=()=>{page.strength=Number(strength.value);page.cache=null;syncPlacedPhotos(page);renderPages();renderStudio()};
  strength.oninput=()=>{card.querySelector('output').textContent=strength.value+'%'};
  const compare=card.querySelector('.compare');
  const originalPreview=()=>{const odd=page.rotate%180!==0,c=canvas(odd?page.base.height:page.base.width,odd?page.base.width:page.base.height),cctx=c.getContext('2d');cctx.translate(c.width/2,c.height/2);cctx.rotate((page.rotate||0)*Math.PI/180);cctx.drawImage(page.base,-page.base.width/2,-page.base.height/2);return c.toDataURL('image/jpeg',.67)};
  let before=null;const showOriginal=()=>{if(!before)before=originalPreview();img.src=before;compare.textContent='Original — release to restore'};
  const showEnhanced=()=>{img.src=preview;compare.textContent='Hold to see original'};
  compare.addEventListener('pointerdown',e=>{compare.setPointerCapture(e.pointerId);showOriginal()});
  ['pointerup','pointercancel','lostpointercapture','pointerleave'].forEach(ev=>compare.addEventListener(ev,showEnhanced));
  card.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>{
   const a=button.dataset.action;if(a==='delete'){for(const sheet of studioSheets)sheet.items=sheet.items.filter(it=>it.page!==page);pages.splice(i,1)}
   else if(a==='rotate'){page.rotate=(page.rotate+90)%360;page.cache=null;syncPlacedPhotos(page)}
   else if(a==='left'&&i>0)[pages[i-1],pages[i]]=[pages[i],pages[i-1]];
   else if(a==='right'&&i<pages.length-1)[pages[i],pages[i+1]]=[pages[i+1],pages[i]];
   renderPages();renderStudio();
  });
  card.querySelector('[data-action="left"]').disabled=i===0;card.querySelector('[data-action="right"]').disabled=i===pages.length-1;holder.append(card)
 });
}
function jpegBytes(c,quality){const raw=atob(c.toDataURL('image/jpeg',quality).split(',')[1]);const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes}
function createPDF(images){const chunks=[],offsets=[0];let bytes=0;function push(x){const data=typeof x==='string'?enc.encode(x):x;chunks.push(data);bytes+=data.length}function object(id,head,stream){offsets[id]=bytes;push(`${id} 0 obj\n${head}`);if(stream){push(`\nstream\n`);push(stream);push('\nendstream')}push('\nendobj\n')};push('%PDF-1.4\n%ClearScan\n');const n=2+images.length*3;object(1,'<< /Type /Catalog /Pages 2 0 R >>');const pageids=images.map((_,i)=>3+i*3);object(2,`<< /Type /Pages /Count ${images.length} /Kids [${pageids.map(x=>x+' 0 R').join(' ')}] >>`);images.forEach((img,i)=>{const p=3+i*3,imgid=p+1,cid=p+2;const pw=595.28,ph=841.89,margin=24,scale=Math.min((pw-2*margin)/img.w,(ph-2*margin)/img.h),w=img.w*scale,h=img.h*scale,x=(pw-w)/2,y=(ph-h)/2;const content=`q\n${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)} cm\n/Im0 Do\nQ\n`;object(p,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${imgid} 0 R >> >> /Contents ${cid} 0 R >>`);object(imgid,`<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>`,img.data);object(cid,`<< /Length ${enc.encode(content).length} >>`,enc.encode(content))});const xref=bytes;push(`xref\n0 ${n+1}\n0000000000 65535 f \n`);for(let id=1;id<=n;id++)push(`${String(offsets[id]).padStart(10,'0')} 00000 n \n`);push(`trailer\n<< /Size ${n+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);return new Blob(chunks,{type:'application/pdf'})}
$('export').onclick=async()=>{if(!pages.length)return;const button=$('export');button.disabled=true;button.textContent='Preparing PDF…';try{const quality=Number($('quality').value),images=[];for(let i=0;i<pages.length;i++){button.textContent=`Compressing page ${i+1} / ${pages.length}…`;await new Promise(requestAnimationFrame);const c=filtered(pages[i]);images.push({w:c.width,h:c.height,data:jpegBytes(c,quality)});if(!studioSheets.some(sh=>sh.items.some(item=>item.page===pages[i])))pages[i].cache=null}button.textContent='Assembling PDF…';await new Promise(requestAnimationFrame);const blob=createPDF(images),url=URL.createObjectURL(blob),anchor=document.createElement('a'),name=$('filename').value.replace(/[\\/:*?"<>|]/g,'-').trim()||'ClearScan-document';anchor.href=url;anchor.download=name.replace(/\.pdf$/i,'')+'.pdf';document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);notify(`PDF ready: ${pages.length} page${pages.length===1?'':'s'} · ${(blob.size/1048576).toFixed(2)} MB`)}catch(e){notify('PDF export failed: '+e.message)}finally{button.disabled=false;button.textContent='↓ Quick export PDF (one photo per page)'}};
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
let deferredInstall;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;$('install').classList.remove('hidden')});$('install').addEventListener('click',async()=>{if(!deferredInstall){notify('Use your browser menu → Add to Home screen');return}deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$('install').classList.add('hidden')});window.addEventListener('appinstalled',()=>$('install').classList.add('hidden'));


// ---------------- ClearScan v2 A4 Studio ----------------
// Dimensions and placement use millimetres; DOM pixels are preview-only.
const studioSheets=[{orientation:'portrait',items:[]}];
let studioIndex=0, studioSelected=null;
let studioNextId=1;
const studioPointers=new Map();let studioDrag=null;
function currentSheet(){return studioSheets[studioIndex]}
function sheetSize(sheet=currentSheet()){return sheet.orientation==='landscape'?{w:297,h:210}:{w:210,h:297}}
function studioImage(p){return filtered(p)}
function updateStudioPhotoOptions(){const select=$('studio-photo');if(!select)return;const old=select.value;select.replaceChildren(new Option('Choose scanned photo',''));pages.forEach((p,i)=>select.add(new Option('Scanned photo '+(i+1),String(i))));if(old!==''&&[...select.options].some(o=>o.value===old))select.value=old;else if(pages.length)select.value='0';}
function clamp(v,a,b){return Math.min(b,Math.max(a,v))}
function fixPosition(item,sheet=currentSheet()){const {w,h}=sheetSize(sheet);const minW=Math.min(12,w);item.w=clamp(item.w,minW,w);item.h=item.w/item.aspect;if(item.h>h){item.h=h;item.w=item.h*item.aspect}item.x=clamp(item.x,0,w-item.w);item.y=clamp(item.y,0,h-item.h)}
function studioAddPhoto(){const i=Number($('studio-photo').value);if($('studio-photo').value===''||!pages[i]){notify('Scan or import a photo first');return}const bitmap=studioImage(pages[i]),sheet=currentSheet(),{w,h}=sheetSize(sheet);const aspect=bitmap.width/bitmap.height;let width=Math.min(w*.68,aspect*h*.45),height=width/aspect;const item={id:studioNextId++,page:pages[i],bitmap,x:(w-width)/2,y:(h-height)/2,w:width,h:height,aspect};sheet.items.push(item);studioSelected=item.id;renderStudio()}
function selectedItem(){return currentSheet().items.find(i=>i.id===studioSelected)||null}
function paperXY(e){const rect=$('studio-paper').getBoundingClientRect(),size=sheetSize();return{x:(e.clientX-rect.left)/rect.width*size.w,y:(e.clientY-rect.top)/rect.height*size.h}}
function renderStudio(){const sheet=currentSheet(),paper=$('studio-paper'),size=sheetSize(sheet);$('sheet-orientation').value=sheet.orientation;paper.classList.toggle('landscape',sheet.orientation==='landscape');paper.replaceChildren();for(const item of sheet.items){const el=document.createElement('div');el.className='studio-item'+(item.id===studioSelected?' selected':'');el.dataset.id=String(item.id);el.style.left=(item.x/size.w*100)+'%';el.style.top=(item.y/size.h*100)+'%';el.style.width=(item.w/size.w*100)+'%';el.style.height=(item.h/size.h*100)+'%';const img=document.createElement('img');img.alt='Placed scanned photo';img.draggable=false;img.src=item.thumb||(item.thumb=item.bitmap.toDataURL('image/jpeg',.80));const handle=document.createElement('span');handle.className='resize-corner';handle.setAttribute('aria-label','Resize proportionally');el.append(img,handle);paper.append(el)}$('sheet-counter').textContent=(studioIndex+1)+' / '+studioSheets.length;$('prev-sheet').disabled=studioIndex===0;$('next-sheet').disabled=studioIndex===studioSheets.length-1;const item=selectedItem();for(const id of ['item-width','item-center','item-rotate','item-remove'])$(id).disabled=!item;$('selected-help').textContent=item?'Drag photo to move. Blue corner or slider resizes without stretching.':'Choose a photo on the A4 page to edit it.';if(item){$('item-width').max=String(Math.floor(size.w));$('item-width').value=String(item.w);$('width-label').textContent=item.w.toFixed(1)+' mm × '+item.h.toFixed(1)+' mm'}else $('width-label').textContent='—';}
$('place-photo').addEventListener('click',studioAddPhoto);
$('sheet-orientation').onchange=e=>{currentSheet().orientation=e.target.value;for(const item of currentSheet().items)fixPosition(item);renderStudio()};
$('new-sheet').onclick=()=>{studioSheets.push({orientation:currentSheet().orientation,items:[]});studioIndex=studioSheets.length-1;studioSelected=null;renderStudio()};
$('prev-sheet').onclick=()=>{studioIndex=Math.max(0,studioIndex-1);studioSelected=null;renderStudio()};$('next-sheet').onclick=()=>{studioIndex=Math.min(studioSheets.length-1,studioIndex+1);studioSelected=null;renderStudio()};
$('delete-sheet').onclick=()=>{if(studioSheets.length===1){currentSheet().items=[]}else{studioSheets.splice(studioIndex,1);studioIndex=Math.min(studioIndex,studioSheets.length-1)}studioSelected=null;renderStudio()};
$('item-width').oninput=e=>{const item=selectedItem();if(!item)return;const oldW=item.w;item.w=Number(e.target.value);item.h=item.w/item.aspect;item.x-=(item.w-oldW)/2;fixPosition(item);renderStudio()};
$('item-center').onclick=()=>{const item=selectedItem();if(!item)return;const size=sheetSize();item.x=(size.w-item.w)/2;item.y=(size.h-item.h)/2;renderStudio()};
$('item-remove').onclick=()=>{currentSheet().items=currentSheet().items.filter(i=>i.id!==studioSelected);studioSelected=null;renderStudio()};
$('item-rotate').onclick=()=>{const item=selectedItem();if(!item)return;const c=canvas(item.bitmap.height,item.bitmap.width),ctx=c.getContext('2d');ctx.translate(c.width/2,c.height/2);ctx.rotate(Math.PI/2);ctx.drawImage(item.bitmap,-item.bitmap.width/2,-item.bitmap.height/2);item.bitmap=c;item.thumb=null;item.aspect=c.width/c.height;const centerX=item.x+item.w/2,centerY=item.y+item.h/2;const oldW=item.w;item.w=Math.min(item.h,sheetSize().w);item.h=oldW;item.x=centerX-item.w/2;item.y=centerY-item.h/2;fixPosition(item);renderStudio()};
// Pointer-based drag, resize and two-finger pinch. Input coordinates always map to mm.
$('studio-paper').addEventListener('pointerdown',e=>{const el=e.target.closest('.studio-item');if(!el){studioSelected=null;studioDrag=null;renderStudio();return}const item=currentSheet().items.find(i=>i.id===Number(el.dataset.id));if(!item)return;studioSelected=item.id;const p=paperXY(e);studioPointers.set(e.pointerId,p);$('studio-paper').setPointerCapture(e.pointerId);studioDrag={mode:e.target.classList.contains('resize-corner')?'resize':'move',id:item.id,start:p,x:item.x,y:item.y,w:item.w,h:item.h};if(studioPointers.size===2){const pair=[...studioPointers.values()];studioDrag.mode='pinch';studioDrag.distance=Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y);studioDrag.mid={x:(pair[0].x+pair[1].x)/2,y:(pair[0].y+pair[1].y)/2};studioDrag.cx=item.x+item.w/2;studioDrag.cy=item.y+item.h/2}renderStudio()});
$('studio-paper').addEventListener('pointermove',e=>{if(!studioPointers.has(e.pointerId)||!studioDrag)return;const item=selectedItem();if(!item)return;const p=paperXY(e);studioPointers.set(e.pointerId,p);const d=studioDrag;
if(d.mode==='pinch'&&studioPointers.size===2){const pair=[...studioPointers.values()],distance=Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y),mid={x:(pair[0].x+pair[1].x)/2,y:(pair[0].y+pair[1].y)/2},scale=d.distance>1?distance/d.distance:1;item.w=d.w*scale;item.h=item.w/item.aspect;item.x=d.cx+(mid.x-d.mid.x)-item.w/2;item.y=d.cy+(mid.y-d.mid.y)-item.h/2}
else if(d.mode==='resize'){const newW=Math.max(12,d.w+(p.x-d.start.x));const newH=Math.max(12,d.h+(p.y-d.start.y));item.w=Math.max(newW,newH*item.aspect);item.h=item.w/item.aspect;item.x=d.x;item.y=d.y}
else if(d.mode==='move'){item.x=d.x+p.x-d.start.x;item.y=d.y+p.y-d.start.y}fixPosition(item);renderStudio()});
function endStudioPointer(e){studioPointers.delete(e.pointerId);if(studioPointers.size===0)studioDrag=null;else{const item=selectedItem(),p=[...studioPointers.values()][0];if(item)studioDrag={mode:'move',id:item.id,start:p,x:item.x,y:item.y,w:item.w,h:item.h}}}
for(const event of ['pointerup','pointercancel','lostpointercapture'])$('studio-paper').addEventListener(event,endStudioPointer);
// Native PDF writer. Every placed photo is embedded from the processed canvas at its
// real pixel dimensions and drawn in exact A4 millimetre coordinates; no DOM screenshots.
function studioPDF(sheets,quality){const chunks=[],offsets=[0],encoder=new TextEncoder();let total=0;function put(value){const data=typeof value==='string'?encoder.encode(value):value;chunks.push(data);total+=data.length}function obj(id,head,stream){offsets[id]=total;put(`${id} 0 obj\n${head}`);if(stream){put('\nstream\n');put(stream);put('\nendstream')}put('\nendobj\n')}
const count=2+sheets.reduce((sum,s)=>sum+2+s.items.length,0);put('%PDF-1.4\n%ClearScan v2\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');let next=3;const plan=sheets.map(sheet=>{const pageId=next++,contentId=next++;return{sheet,pageId,contentId,images:sheet.items.map(item=>({item,id:next++}))}});obj(2,`<< /Type /Pages /Count ${plan.length} /Kids [${plan.map(p=>p.pageId+' 0 R').join(' ')}] >>`);
for(const p of plan){const size=sheetSize(p.sheet),pw=size.w*72/25.4,ph=size.h*72/25.4;let resources='',commands='';for(let i=0;i<p.images.length;i++){const entry=p.images[i],it=entry.item,tag='Im'+i;resources+=`/${tag} ${entry.id} 0 R `;const x=it.x*72/25.4,y=(size.h-it.y-it.h)*72/25.4,w=it.w*72/25.4,h=it.h*72/25.4;commands+=`q\n${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)} cm\n/${tag} Do\nQ\n`}obj(p.pageId,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(3)} ${ph.toFixed(3)}] /Resources << /XObject << ${resources}>> >> /Contents ${p.contentId} 0 R >>`);const data=encoder.encode(commands);obj(p.contentId,`<< /Length ${data.length} >>`,data);for(const entry of p.images){const bitmap=entry.item.bitmap,jpg=jpegBytes(bitmap,quality);obj(entry.id,`<< /Type /XObject /Subtype /Image /Width ${bitmap.width} /Height ${bitmap.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`,jpg)}}const xref=total;put(`xref\n0 ${count+1}\n0000000000 65535 f \n`);for(let id=1;id<=count;id++)put(`${String(offsets[id]).padStart(10,'0')} 00000 n \n`);put(`trailer\n<< /Size ${count+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);return new Blob(chunks,{type:'application/pdf'})}
$('export-studio').onclick=async()=>{const button=$('export-studio');button.disabled=true;button.textContent='Preparing A4 PDF…';try{await new Promise(requestAnimationFrame);const blob=studioPDF(studioSheets,Number($('studio-quality').value)),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=($('studio-filename').value.trim().replace(/[\\/:*?"<>|]/g,'-')||'ClearScan-A4-layout').replace(/\.pdf$/i,'')+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);notify(`${studioSheets.length} A4 sheet(s) exported · ${(blob.size/1048576).toFixed(2)} MB`)}catch(e){notify('Export failed: '+e.message)}finally{button.disabled=false;button.textContent='↓ Export A4 layout PDF'}};
renderStudio();
