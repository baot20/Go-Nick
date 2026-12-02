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
  ";({game,advanceStamina,staminaFactors,playerShot,legVelocity,PLAYER_SPEED,BOT_SPEED,STEP,flight,RALLY_PACE_GAIN})",{
    document,window:{addEventListener(){}},requestAnimationFrame(){},
    GameSound:class{start(){}play(){}update(){}},
  });
const g=api.game;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
function hit(actor,z,bounces,frontHit=true){
  g.reset();
  const from={x:6,z,y:.8};
  g.ball={receiver:actor,frontHit,floorBounces:bounces};
  const shot=api.playerShot(from,"straight",.6,false,.9,actor);
  g.sendBall(actor,from,shot);
  return g.ball;
}
for(const actor of [g.user,g.bot]) {
  for(const z of [3,6.4,6.4001,10]) {
    const normal=hit(actor,z,1);
    const volley=hit(actor,z,0);
    const gain=z<=6.4?1.15:1;
    near(normal.endTime/volley.endTime,gain);
    assert.deepEqual(normal.legs.map(l=>l.to),volley.legs.map(l=>l.to));
    near(normal.frontTime/volley.frontTime,gain);
    near(normal.endTime/hit(actor,z,0,false).endTime,1);
  }
}
// Isolate rally pace from trajectory changes: identical paths with the gain disabled.
const unscaledSource=fs.readFileSync("game.js","utf8").replace('const RALLY_PACE_GAIN = 1.18;','const RALLY_PACE_GAIN = 1;');
const old=vm.runInNewContext(court+"\n"+unscaledSource+";({flight,playerShot})",{document,window:{addEventListener(){}},requestAnimationFrame(){},GameSound:class{start(){}play(){}update(){}}});
for(const type of ["straight","cross","drop"]){
 for(const power of [0,1]){
  const from={x:4,z:8,y:.8};
  const shot=api.playerShot(from,type,power,false,.9);
  const b=api.flight(from,shot,g.user,g.bot);
  const resolved={...shot,target:{...shot.target,z:b.firstBounce.to.z}};
  const a=old.flight(from,resolved,g.user,g.bot);
  near(a.endTime/b.endTime,1.18);
  assert.equal(JSON.stringify(a.legs.map(l=>l.to)),JSON.stringify(b.legs.map(l=>l.to)));
 }
}
console.log("Rally +18%; front 40% volley +15%; both actors, boundary and first-bounce rules passed.");
