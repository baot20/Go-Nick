const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const element = () => ({
  querySelectorAll: () => [], addEventListener() {}, focus() {}, blur() {},
  setAttribute() {}, animate() {}, dataset: {},
});
const court = fs.readFileSync("court.js", "utf8").replace(
  "return { depth, span, dimensions, playerReach, playerVolleyReach, groundDistance, renderer };",
  "return { depth, span, dimensions, playerReach, playerVolleyReach, groundDistance, renderer:()=>()=>{} };"
);
const api = vm.runInNewContext(court + "\n" + fs.readFileSync("game.js", "utf8") +
  ";({game,playerShot,flight,sample,receivingPosition,STEP,legVelocity,driveSetup})", {
  document: { getElementById: element, querySelectorAll: () => [], addEventListener() {} },
  window: { addEventListener() {} }, requestAnimationFrame() {},
  GameSound: class { start() {} play() {} update() {} },
});


const g=api.game;
const depth=b=>b.firstBounce.to.z*9.75/16;
let profiles=0;
for(const type of ['straight','cross'])for(const x of [.55,6,11.45])for(const power of [0,.5,1]){
 let previous=0;
 for(const height of [1.3,2.2,3.2]){
  const from={x,z:12,y:.8},shot=api.playerShot(from,type,power,false,.9);
  shot.wallHeight=height;
  const b=api.flight(from,shot);
  assert.ok(depth(b)>=7.59);
  assert.ok(depth(b)>previous,'Higher wall contact must carry farther at the same power');
  previous=depth(b);profiles++;
  if(type==='cross')assert.ok(b.legs.some(l=>l.surface==='back'),'Sound cross length also reaches the back wall');
 }
}
function run(startZ,pace=1){
 g.reset();g.serve();Object.assign(g.bot,{x:6.1,z:startZ,stamina:100});
 const from={x:.45,z:12.8,y:.8},actor={x:1.48125,z:13.06256,motion:0};
 const shot=api.playerShot(from,'straight',0,false,.95,actor);shot.speed*=pace;g.sendBall(g.user,from,shot);
 const incoming=g.ball;let steps=0,travel=0,minZ=startZ,last={x:g.bot.x,z:g.bot.z};
 while(g.ball===incoming&&steps++<1800){
  g.update(api.STEP);
  travel+=Math.hypot((g.bot.x-last.x)*6.4/12,(g.bot.z-last.z)*9.75/16);
  last={x:g.bot.x,z:g.bot.z};minZ=Math.min(minZ,g.bot.z);
 }
 return {travel,stamina:g.bot.stamina,returnDepth:g.ball?.sender===g.bot?g.ball.position.z*9.75/16:null,minZ};
}
const normal=run(8.5);
assert.ok(normal.returnDepth>7.59,'A central receiver must cover a normal deep drive');
// A slower defensive lift gives both receivers time to finish the run, so compare its cost fairly.
const forward=run(3,.65),central=run(8.5,.65);
assert.ok(central.returnDepth>5.49&&forward.returnDepth>8,'A forward receiver must retreat farther for the same lift');
assert.ok(forward.minZ>=3,'A front-positioned receiver should retreat from a high length');
assert.ok(forward.travel>central.travel+.5,'Overcommitting forward must cost more running');
assert.ok(forward.stamina<central.stamina,'Extra running must consume actual stamina');
console.log(JSON.stringify({heightDepthProfiles:profiles,forward,central}));
