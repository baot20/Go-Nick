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
let serves=0;
for(const actor of [g.user,g.bot])for(let score=0;score<7;score++)for(const type of ['drive','lob']){
 g.reset();actor.score=score;g.prepareServe(actor);
 const receiver=actor===g.user?g.bot:g.user;
 const right=score%2===0;
 assert.equal(actor.x>6,right,'Serving side follows server score');
 assert.equal(receiver.x>6,!right,'Receiver changes sides too');
 assert.equal(actor.face,right?-1:1);
 g.serve(type);const ball=g.ball;
 assert.equal(ball.legs[0].from.x>6,right,'Launch must follow the new service box');
 assert.equal(ball.firstBounce.to.x>6,!right,'Serve must land in the opposite quarter');
 assert.ok(ball.firstBounce.to.z*9.75/16>5.49);
 const order=ball.legs.map(l=>l.surface);
 assert.ok(order.indexOf('front')<order.indexOf('side')&&order.indexOf('side')<order.indexOf('floor'));
 assert.equal(ball.sender,actor);serves++;
}
g.reset();assert.ok(g.user.x>6,'0-0 starts on the right');
const sequence=[];
for(const winner of [g.user,g.user,g.bot,g.bot,g.user]){
 if(g.phase==='serve')g.serve();g.award(winner);
 g.elapsed=g.pointEnds+.01;g.advancePoint();
 assert.equal(g.phase,'serve');assert.equal(g.server,winner);
 assert.equal(winner.x>6,winner.score%2===0);
 sequence.push({who:winner===g.user?'player':'bot',score:winner.score,side:winner.x>6?'right':'left'});
}
g.reset();assert.equal(g.user.score,0);assert.ok(g.user.x>6);
console.log(JSON.stringify({serves,sequence,reset:'right at 0-0'}));
