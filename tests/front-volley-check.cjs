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
  ";({game,playerShot,flight,sample,receivingPosition,STEP})", {
  document: { getElementById: element, querySelectorAll: () => [], addEventListener() {} },
  window: { addEventListener() {} }, requestAnimationFrame() {},
  GameSound: class { start() {} play() {} update() {} },
});

const g=api.game;
function contact(z,y,gap=0,bounces=0,frontHit=true,actor=g.user){
 g.reset();g.phase='rally';Object.assign(actor,{x:6,z});
 g.ball={receiver:actor,frontHit,floorBounces:bounces,position:{x:6+gap*12/6.4,z,y}};
 return g.reachable(actor);
}
assert.ok(contact(4.5,2.55,1.0),'Front-court overhead opportunity should be playable');
assert.ok(contact(4.5,2.70,.75),'Close overhead at the front ceiling should be playable');
assert.ok(!contact(4.5,2.70,.85),'At full overhead height lateral reach must narrow');
assert.ok(!contact(4.5,2.701,0),'Do not accept balls above the ceiling');
assert.ok(!contact(10,2.55,0),'Back court retains its existing height limit');
assert.ok(contact(10,2.45,1.45),'Ordinary volley reach remains available');
assert.ok(!contact(4.5,2.55,.5,1),'Post-bounce height remains unchanged');
assert.ok(!contact(4.5,2.55,.5,0,false),'Never hit before the front wall');
assert.ok(!contact(4.5,2.55,.5,0,true,g.bot),'Do not grant the computer the player assist');
let last=3;
for(let z=6.3;z<=8.1;z+=.01){g.user.z=z;const h=g.playerVolleyHeight();assert.ok(h<=last+1e-9);last=h;}
// Release while a high opportunity is descending: keep the charge through the input buffer.
g.reset();g.serve();
const from={x:4,z:12,y:.8};
g.sendBall(g.bot,from,{type:'return',target:{x:4,z:14,y:.055},speed:.9,wallHeight:3.6,quality:.9});
const incoming=g.ball;let at=incoming.frontTime;
while(api.sample(incoming,at).y>2.78)at+=.001;
const p=api.sample(incoming,at);
Object.assign(incoming,{time:at,position:p,frontHit:true,floorBounces:0,leg:incoming.legs.findIndex(l=>l.endTime>at)});
Object.assign(g.user,{x:p.x+.3*12/6.4,z:p.z,motion:0});
assert.ok(g.user.z<6.4);assert.ok(!g.reachable());
g.shotPress={type:'straight',source:'test',started:g.elapsed-.86};g.releaseShot('test');
assert.ok(g.queuedShot&&g.queuedShot.until-g.elapsed>.21,'Front input buffer should be longer');
for(let i=0;i<50&&g.ball===incoming;i++)g.update(api.STEP);
assert.equal(g.ball.sender,g.user);assert.equal(g.ball.type,'straight');assert.equal(g.ball.power,1);
console.log('Passed: front overhead ceiling 2.70m, tapered lateral reach, smooth transition, unchanged bot/back/postbounce limits, front-wall legality, buffered full-charge contact.');
