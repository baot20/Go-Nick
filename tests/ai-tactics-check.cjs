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
  ";({game,playerShot,flight,sample,receivingPosition,STEP,botReceivingTactic})", {
  document: { getElementById: element, querySelectorAll: () => [], addEventListener() {} },
  window: { addEventListener() {} }, requestAnimationFrame() {},
  GameSound: class { start() {} play() {} update() {} },
});

const g=api.game;
const stats={profiles:0,returns:0,volleys:0,drives:0,backCourtReturns:0};
function receive(shot,from,stance){
 g.reset();g.serve();Object.assign(g.bot,stance);
 g.sendBall(g.user,from,shot);const incoming=g.ball;
 const mode=api.botReceivingTactic(incoming).mode;
 let n=0;while(g.ball===incoming&&n++<1800)g.update(api.STEP);
 assert.ok(n<1800,'Every rally must resolve');
 return {incoming,mode,returned:g.ball?.sender===g.bot,out:g.ball};
}
for(const type of ['straight','cross'])for(const side of [-1,1])
for(const z of [5.4,8.5,12.8])for(const power of [0,.25,.5]){
 const from={x:side<0?.55:11.45,z,y:.8};
 const actor={x:from.x-side*.55*12/6.4,z:z+.16*16/9.75,motion:0};
 const r=receive(api.playerShot(from,type,power,false,.95,actor),from,{x:6.1,z:8.5});
 assert.equal(r.mode,'back-court');stats.profiles++;
 if(!r.returned)continue;
 stats.returns++;stats.volleys+=Number(r.incoming.floorBounces===0);
 stats.drives+=Number(r.out.type==='straight');
 stats.backCourtReturns+=Number(r.incoming.position.z*9.75/16>7.0);
 assert.ok(r.incoming.floorBounces>=1,'Sound length must pass before the AI plays it');
 assert.equal(r.out.type,'straight','Routine length should sustain the drive exchange');
}
assert.ok(stats.returns>=12,'The patient opponent must still return routine length');
assert.equal(stats.volleys,0);assert.equal(stats.drives,stats.returns);
assert.equal(stats.backCourtReturns,stats.returns);
let looseVolleys=0;
for(const type of ['straight','cross'])for(const quality of [.3,.5]){
 const from={x:4,z:10,y:.8},shot=api.playerShot(from,type,0,false,quality);
 const preview=api.flight(from,shot);
 const ready=api.receivingPosition(api.sample(preview,preview.firstBounce.endTime-.2));
 const r=receive(shot,from,ready);
 assert.equal(r.mode,'loose-ball');
 assert.ok(r.returned,'A loose ball at a prepared receiver remains attackable');
 looseVolleys+=Number(r.incoming.floorBounces===0);
}
assert.ok(looseVolleys>=2,'Do not disable all volleys');
// Under pressure, recover with height and length; do not revert to the old generic redirect.
g.reset();g.serve();
g.sendBall(g.user,{x:2,z:12,y:.08},api.playerShot({x:2,z:12,y:.08},'straight',0,false,.4));
Object.assign(g.ball,{frontHit:true,floorBounces:1,time:g.ball.endTime-.10,position:{x:.5,z:13,y:.08}});
Object.assign(g.bot,{x:2.1,z:13,motion:1});g.hitBot();
assert.equal(g.ball.type,'straight');assert.ok(g.ball.legs.find(l=>l.surface==='front').to.y>=3.05);
console.log(JSON.stringify({...stats,looseVolleys,defensiveLift:'passed'}));
