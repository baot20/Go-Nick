const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const elements=new Map();
const element=()=>({dataset:{},attributes:{},querySelectorAll:()=>[],addEventListener(){},focus(){},blur(){},animate(){},
  setAttribute(key,value){this.attributes[key]=value;}});
const document={hidden:false,getElementById:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)},
  querySelectorAll:()=>[],addEventListener(){}};
const court=fs.readFileSync("court.js","utf8").replace(
  "return { depth, span, dimensions, playerReach, playerVolleyReach, groundDistance, renderer };",
  "return { depth, span, dimensions, playerReach, playerVolleyReach, groundDistance, renderer:()=>()=>{} };");
const api=vm.runInNewContext(court+"\n"+fs.readFileSync("game.js","utf8")+
  ";({game,advanceStamina,staminaFactors,playerShot,legVelocity,PLAYER_SPEED,BOT_SPEED,STEP,flight,RALLY_PACE_GAIN,Court})",{
    document,window:{addEventListener(){}},requestAnimationFrame(){},
    GameSound:class{start(){}play(){}update(){}},
  });
const g=api.game;
const metres=b=>b.firstBounce.to.z*9.75/16;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
let cases=0;
for(const type of ["straight","cross","return"])
for(const x of [.55,6,11.45])for(const z of [2,6.4,10,15])
for(const quality of [.3,.6,1]){
 let last=0;
 for(const power of [0,.25,.5,.75,1]){
  const from={x,z,y:.8};
  const shot=type==="return"?{type,target:{x:6,z:8,y:.055},speed:1,wallHeight:2,power,quality}:
    api.playerShot(from,type,power,false,quality);
  const original=JSON.stringify(shot);
  const b=api.flight(from,shot,g.user,g.bot),depth=metres(b);
  assert.ok(depth>=7.59-1e-9&&depth<=9.35+1e-9,`${type} depth ${depth}`);
  assert.ok(depth>last,"Charge must increase length");last=depth;
  assert.equal(JSON.stringify(shot),original,"Flight must not mutate shot");
  assert.ok(!b.legs.slice(0,b.legs.indexOf(b.firstBounce)).some(l=>l.surface==="back"));
  for(const l of b.legs)assert.ok(Number.isFinite(l.duration)&&l.duration>0);
  cases++;
 }
}
function hit(actor,type,power,z,bounces,frontHit=true,stamina=100){
 g.reset();actor.stamina=stamina;
 const from={x:4,z,y:.8};
 g.ball={receiver:actor,frontHit,floorBounces:bounces};
 g.sendBall(actor,from,api.playerShot(from,type,power,false,.9));return g.ball;
}
for(const actor of [g.user,g.bot])for(const type of ["straight","cross"]){
 for(const z of [2,6.4,6.4001,10])for(const power of [.6,.98,1]){
  const base=hit(actor,type,power,z,1),volley=hit(actor,type,power,z,0);
  near(metres(volley)-metres(base),z<=6.4&&power===1?.35:0);
  near(metres(volley),metres(hit(actor,type,power,z,0,true,10)));
  near(metres(base),metres(hit(actor,type,power,z,0,false)));
 }
}
for(const type of ["drop","boost"]){
 const a=hit(g.user,type,1,3,1),b=hit(g.user,type,1,3,0);
 assert.equal(JSON.stringify(a.legs.map(l=>[l.to,l.lift])),JSON.stringify(b.legs.map(l=>[l.to,l.lift])));
 near(b.volleyDepthMetres,0);
}
console.log(JSON.stringify({lengthProfiles:cases,normalMinimumMetres:7.59,charged:"strictly deeper",fullFrontVolleyExtraMetres:.35,bothPlayers:true,shortShots:"preserved"}));
