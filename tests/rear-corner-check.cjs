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


const {game:g}=api;
const depth=p=>p.z*9.75/16;
let profiles=0;
for(const side of [-1,1])for(const z of [4,8.5,12.8,15])for(const power of [0,.25,.5,.75,1]){
 const from={x:side<0?.45:11.55,z,y:.8};
 const actor={x:from.x-side*.55*12/6.4,z:z+.16*16/9.75,motion:0};
 const b=api.flight(from,api.playerShot(from,"straight",power,false,.95,actor));
 const surfaces=b.legs.map(l=>l.surface);
 assert.equal(surfaces.join(','),'front,floor,back,floor');
 assert.ok(depth(b.firstBounce.to)>=7.8);
 const back=b.legs.find(l=>l.surface==='back'),out=b.legs[b.legs.indexOf(back)+1];
 assert.equal(depth(back.to),9.75);
 assert.ok(out.to.z<out.from.z,"Back-wall rebound must come forward");
 assert.ok(back.to.y>.25&&back.to.y<1.2,"A rear-corner ball must emerge at a playable height");
 assert.ok(depth(out.from)-depth(out.to)>.65,"The exit from the rear corner must be visible");
 assert.ok(b.endTime-back.endTime>.13,"There must be time to take the ball after the back wall");
 assert.ok(Math.min(out.to.x,12-out.to.x)*6.4/12<.20,"Keep a sound wall-side length tight through the corner");
 assert.ok(Math.hypot(...api.legVelocity(out))<Math.hypot(...api.legVelocity(back,true)),"Back wall must dissipate speed");
 profiles++;
}
// A T-positioned receiver must retreat for a sound neutral drive, not hit it in the forecourt.
const returns=[];
for(const side of [-1,1]){
 g.reset();g.serve();Object.assign(g.bot,{x:6.1,z:8.5});
 const from={x:side<0?.45:11.55,z:12.8,y:.8};
 const actor={x:from.x-side*.55*12/6.4,z:from.z+.16*16/9.75,motion:0};
 g.sendBall(g.user,from,api.playerShot(from,'straight',0,false,.95,actor));
 const b=g.ball;let n=0;
 while(g.ball===b&&n++<1800)g.update(api.STEP);
 assert.equal(g.ball?.sender,g.bot,"A routine neutral drive must remain returnable");
 assert.ok(depth(g.ball.position)>7,"A tight length should produce a back-court return");
 returns.push(depth(g.ball.position));
}
// An off-balance weak contact can still die short of the back wall.
const weak=api.flight({x:.45,z:12.8,y:.8},api.playerShot({x:.45,z:12.8,y:.8},'straight',0,false,.3));
assert.ok(!weak.legs.some(l=>l.surface==='back'));
console.log(JSON.stringify({rearCornerProfiles:profiles,sequence:'front, floor, back, floor',computerReturnDepthMetres:returns,weakContact:'distinct'}));
