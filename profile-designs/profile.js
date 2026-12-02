"use strict";
const PALETTE=[{name:"Lime",hex:"#c7fa5f"},{name:"Coral",hex:"#f58070"},{name:"Sky",hex:"#72c6ef"},{name:"Lilac",hex:"#bba2f2"},{name:"White",hex:"#f3f6ff"},{name:"Navy",hex:"#203653"}];
const DEFAULT_LOOK={gender:"male",shirt:PALETTE[0].hex,shorts:PALETTE[5].hex,shoes:PALETTE[4].hex,racket:"teardrop"};
let look={...DEFAULT_LOOK};
try{const saved=JSON.parse(localStorage.getItem("gonick.profile-preview.v1")||"null");if(saved){for(const key of ["shirt","shorts","shoes"])if(PALETTE.some(c=>c.hex===saved[key]))look[key]=saved[key];if(["male","female"].includes(saved.gender))look.gender=saved.gender;if(["teardrop","classic"].includes(saved.racket))look.racket=saved.racket;}}catch{}
const portrait=document.getElementById("portrait"),pixel=document.getElementById("pixel");
const artwork={};let frame=0;
const nameOf=hex=>PALETTE.find(c=>c.hex===hex)?.name||"Custom";
const rgb=hex=>[1,3,5].map(p=>parseInt(hex.slice(p,p+2),16));
function shade(target,intensity){const t=Math.max(.23,Math.min(1.4,intensity));return target.map(v=>t<=1?v*t:v+(255-v)*(t-1)*1.5);}
function loadArt(key,url){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{const canvas=document.createElement("canvas");canvas.width=key==="pixel"?image.naturalWidth:512;canvas.height=key==="pixel"?image.naturalHeight:768;const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(image,0,0,canvas.width,canvas.height);artwork[key]={image,canvas,data:ctx.getImageData(0,0,canvas.width,canvas.height)};resolve();};image.onerror=()=>reject(new Error("Could not load "+key));image.src=url;});}
function sync(){
 for(const el of document.querySelectorAll("[data-gender]"))el.setAttribute("aria-pressed",String(el.dataset.gender===look.gender));
 for(const el of document.querySelectorAll("[data-racket]"))el.setAttribute("aria-pressed",String(el.dataset.racket===look.racket));
 for(const el of document.querySelectorAll(".swatch"))el.setAttribute("aria-pressed",String(look[el.dataset.part]===el.dataset.color));
 for(const part of ["shirt","shorts","shoes"]){document.querySelector(`[data-color-label="${part}"]`).textContent=nameOf(look[part]);document.querySelector(`[data-kit="${part}"]`).style.background=look[part];}
 document.getElementById("player-name").textContent=look.gender==="male"?"NICK":"NINA";
 document.getElementById("player-facts").textContent="13 YEARS · "+(look.gender==="male"?"155":"153")+" CM · U15";
 document.getElementById("kit-racket").textContent=look.racket==="classic"?"Classic · closed throat":"Teardrop · open throat";
 document.getElementById("save-status").textContent="Design preview · Gameplay outfit is unchanged";
 drawPortrait();drawPixel();drawRacketEquipment();frame++;document.body.dataset.previewFrame=frame;
}
function drawPortrait(){
 const source=artwork[look.gender];if(!source)return;
 const ctx=portrait.getContext("2d");const data=new ImageData(new Uint8ClampedArray(source.data.data),512,768);const bytes=data.data;
 const colors={shirt:rgb(look.shirt),shorts:rgb(look.shorts),shoes:rgb(look.shoes)};
 for(let i=0;i<bytes.length;i+=4){
  if(bytes[i+3]<170)continue;
  const r=bytes[i],g=bytes[i+1],b=bytes[i+2],x=(i/4%512)/512,y=Math.floor(i/4/512)/768;let part=null,light=1;
  if(y>.25&&y<.58&&x>.23&&x<.76&&g>r*1.08&&g>b*1.13){part="shirt";light=g/235;}
  else if(y>.46&&y<.70&&x>.28&&x<.72&&b>r*1.1&&b>g*1.02){part="shorts";light=(r*.2+g*.5+b*.3)/48;}
  else if(y>.88&&x>.16&&x<.85&&Math.max(r,g,b)-Math.min(r,g,b)<65&&Math.min(r,g,b)>100){part="shoes";light=(r+g+b)/3/225;}
  if(part&&look[part]!==DEFAULT_LOOK[part]){const color=shade(colors[part],light);bytes[i]=color[0];bytes[i+1]=color[1];bytes[i+2]=color[2];}
 }
 const colored = source.coloredCanvas || (source.coloredCanvas = document.createElement("canvas"));
 colored.width=512;colored.height=768;colored.getContext("2d").putImageData(data,0,0);
 ctx.clearRect(0,0,512,768);
 const placement=RACKET_ANCHORS[look.gender];
 drawSquashRacket(ctx,{...placement,type:look.racket});
 // Hands and the short grip are in the foreground; no erase mask ever touches the character.
 ctx.drawImage(colored,0,0);
 portrait.setAttribute("aria-label",`${look.gender==="male"?"Nick":"Nina"}: ${nameOf(look.shirt)} shirt, ${nameOf(look.shorts)} shorts, ${nameOf(look.shoes)} shoes, ${look.racket} racket`);
}
// Measured on the fixed 512×768 grip-only portrait layers. Both frames share one socket and axis.
const RACKET_ANCHORS={
 male:{socket:[150,452],direction:[-.43,.903],scale:1},
 female:{socket:[154,475],direction:[-.43,.903],scale:.99}
};
function squashHeadPath(type){
 const path=new Path2D();
 if(type==="classic"){
  // SLASH 120 CONTROL inspired compact rounded head with a distinct yoke bridge.
  path.moveTo(-26,108);path.bezierCurveTo(-44,123,-49,177,-40,208);
  path.bezierCurveTo(-27,246,27,246,40,208);path.bezierCurveTo(49,177,44,123,26,108);
  path.quadraticCurveTo(0,97,-26,108);
 }else{
  path.moveTo(0,77);path.bezierCurveTo(-10,102,-38,121,-45,160);
  path.bezierCurveTo(-56,210,-31,246,0,246);path.bezierCurveTo(31,246,56,210,45,160);
  path.bezierCurveTo(38,121,10,102,0,77);
 }
 path.closePath();return path;
}
function drawSquashRacket(ctx,{socket,direction,scale=1,type="teardrop",grip=false}){
 const [dx,dy]=direction;ctx.save();ctx.translate(...socket);ctx.rotate(Math.atan2(dy,dx)-Math.PI/2);ctx.scale(scale,scale);
 ctx.lineCap="round";ctx.lineJoin="round";
 const stroke=(path,width,color)=>{ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke(path);};
 const shaft=new Path2D();shaft.moveTo(0,-6);shaft.lineTo(0,type==="classic"?62:79);
 stroke(shaft,7,"#102138");stroke(shaft,4.6,"#eaf0ec");stroke(shaft,1,"#abbfc2");
 const path=squashHeadPath(type);
 ctx.save();ctx.clip(path);ctx.strokeStyle="#65b584";ctx.lineWidth=.9;
 // Squash-sized stringbed, with widely legible 14×18-inspired spacing.
 for(let x=-42;x<=43;x+=6.5){ctx.beginPath();ctx.moveTo(x,75);ctx.lineTo(x,248);ctx.stroke();}
 for(let y=106;y<=242;y+=7.6){ctx.beginPath();ctx.moveTo(-53,y);ctx.lineTo(53,y);ctx.stroke();}
 ctx.restore();stroke(path,7.6,"#122239");stroke(path,4.9,"#f1f4ed");stroke(path,1.1,"#c3d8ca");
 if(type==="classic"){
  const yoke=new Path2D();yoke.moveTo(0,60);yoke.lineTo(-26,108);yoke.moveTo(0,60);yoke.lineTo(26,108);
  stroke(yoke,7.5,"#122239");stroke(yoke,4.9,"#edf4eb");
  const bridge=new Path2D();bridge.moveTo(-26,108);bridge.quadraticCurveTo(0,123,26,108);
  stroke(bridge,7.6,"#122239");stroke(bridge,4.8,"#edf4eb");
 }
 ctx.strokeStyle="#b4df67";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-1,25);ctx.lineTo(-1,46);ctx.stroke();
 if(grip){ctx.fillStyle="#182537";ctx.fillRect(-6,-57,12,58);ctx.fillStyle="#526475";for(let y=-53;y<-3;y+=6)ctx.fillRect(-5,y,10,1);ctx.fillStyle="#eff3ed";ctx.fillRect(-7,-60,14,5);}
 ctx.restore();
}
function drawRacketEquipment(){
 const model=document.getElementById("racket-model");
 if(model){const ctx=model.getContext("2d");ctx.clearRect(0,0,120,260);drawSquashRacket(ctx,{socket:[60,211],direction:[0,-1],scale:.74,type:look.racket,grip:true});}
 for(const icon of document.querySelectorAll("[data-racket-icon]")){
  const ctx=icon.getContext("2d");ctx.clearRect(0,0,80,160);drawSquashRacket(ctx,{socket:[40,127],direction:[0,-1],scale:.43,type:icon.dataset.racketIcon,grip:true});
 }
}
function drawPixel(){
 const source=artwork.pixel;if(!source)return;
 const layer=document.createElement("canvas");layer.width=source.data.width;layer.height=source.data.height;const ctx=layer.getContext("2d");const data=new ImageData(new Uint8ClampedArray(source.data.data),layer.width,layer.height),d=data.data;
 const colors={shirt:rgb(look.shirt),shorts:rgb(look.shorts),shoes:rgb(look.shoes)};
 for(let y=0;y<layer.height;y++)for(let x=0;x<layer.width;x++){
  const i=(y*layer.width+x)*4;if(!d[i+3])continue;const r=d[i],g=d[i+1],b=d[i+2];
  if((y>50&&x>50)||y>=78||(y>=57&&g>r*1.12&&g>b*.95&&g<145)){d[i+3]=0;continue;}
  let part=null,light=1;
  if(y>=33&&y<55&&x>9&&x<46&&g>r*.98&&g>b*1.08&&g>85){part="shirt";light=g/225;}
  else if(y>=55&&y<68&&x>9&&x<50&&b>r*1.08&&b>g){part="shorts";light=(r+g+b)/3/47;}
  else if(y>=67&&y<78&&x>6&&x<52&&r>135&&g>135&&b>135){part="shoes";light=(r+g+b)/3/235;}
  if(part){const color=shade(colors[part],light);d[i]=color[0];d[i+1]=color[1];d[i+2]=color[2];}
  if(x>=48&&y>=5&&y<34)d[i+3]=0;
 }
 const output=pixel.getContext("2d");output.clearRect(0,0,260,240);output.fillStyle="#071d3390";output.beginPath();output.ellipse(130,215,53,9,0,0,Math.PI*2);output.fill();output.save();output.imageSmoothingEnabled=false;output.translate(54,24);output.scale(2.3,2.3);
 if(look.gender==="female"){
  output.fillStyle="#132138";output.fillRect(3,9,8,26);output.fillRect(0,16,8,21);output.fillRect(2,34,7,5);output.fillStyle="#354158";output.fillRect(3,17,3,17);output.fillStyle=look.shirt;output.fillRect(5,9,5,3);
 }
 ctx.putImageData(data,0,0);
 // Use the same squash silhouette at sprite scale, behind the original grip/hand pixels.
 const equipment=document.createElement("canvas");equipment.width=layer.width;equipment.height=layer.height;
 const ec=equipment.getContext("2d");drawSquashRacket(ec,{socket:[48,37],direction:[.40,-.9165],scale:.105,type:look.racket});
 const bits=ec.getImageData(0,0,equipment.width,equipment.height);
 for(let i=0;i<bits.data.length;i+=4)bits.data[i+3]=bits.data[i+3]>58?255:0;
 ec.putImageData(bits,0,0);output.drawImage(equipment,0,0);
 output.drawImage(layer,0,0);output.restore();
 pixel.setAttribute("aria-label",`${look.gender} pixel player: ${nameOf(look.shirt)} shirt, ${nameOf(look.shorts)} shorts, ${nameOf(look.shoes)} shoes, ${look.racket} racket`);
}
for(const part of ["shirt","shorts","shoes"]){
 const host=document.querySelector(`[data-swatches="${part}"]`);
 for(const color of PALETTE){const button=document.createElement("button");button.type="button";button.className="swatch";button.dataset.part=part;button.dataset.color=color.hex;button.style.setProperty("--color",color.hex);if(color.name==="Navy")button.style.setProperty("--check","#fff");button.setAttribute("aria-label",`${part[0].toUpperCase()+part.slice(1)}: ${color.name}`);button.title=color.name;button.addEventListener("click",()=>{look[part]=color.hex;sync();});host.append(button);}
}
for(const button of document.querySelectorAll("[data-gender]"))button.addEventListener("click",()=>{look.gender=button.dataset.gender;sync();});
for(const button of document.querySelectorAll("[data-racket]"))button.addEventListener("click",()=>{look.racket=button.dataset.racket;sync();});
// Retire the comparison variants; old bookmarked variant hashes return to the chosen locker.
if(location.hash)history.replaceState(null,"",location.href.split("#")[0]);
document.getElementById("reset").addEventListener("click",()=>{look={...DEFAULT_LOOK};sync();});
document.getElementById("save").addEventListener("click",()=>{try{localStorage.setItem("gonick.profile-preview.v1",JSON.stringify(look));document.getElementById("save-status").textContent="Preview saved on this browser. Your match player is unchanged.";}catch{document.getElementById("save-status").textContent="Preview updated. Browser storage is unavailable.";}});
sync();
Promise.all(Object.entries(PROFILE_ART).map(([key,url])=>loadArt(key,url))).then(()=>{document.getElementById("art-loading").hidden=true;sync();}).catch(error=>{document.getElementById("art-loading").textContent="Artwork unavailable. Please reload.";console.error(error);});
