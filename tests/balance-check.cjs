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

function incoming(type, power, from, bot) {
  api.game.reset();
  api.game.serve();
  Object.assign(api.game.bot, bot);
  api.game.sendBall(api.game.user, from, api.playerShot(from,type,power,false,.91));
  return api.game.ball;
}

function returned(ball) {
  let frames = 0;
  while (api.game.ball === ball && frames++ < 1800) api.game.update(api.STEP);
  assert.ok(frames < 1800, "The rally must resolve");
  return api.game.ball?.sender === api.game.bot;
}

const easy = incoming("cross",0,{x:3,z:8.5,y:.8},{x:6.1,z:8.5});
const start = { x: api.game.bot.x, z: api.game.bot.z };
for (let i=0;i<18;i++) api.game.update(api.STEP);
assert.equal(api.game.bot.x,start.x,"The computer needs time to read a new shot");
assert.equal(api.game.bot.z,start.z,"The computer needs time to read a new shot");
assert.ok(returned(easy),"The computer should still handle a routine return");

const from = {x:1,z:5.4,y:.8};
const preview = api.flight(from,api.playerShot(from,"boost",1,false,.91));
const ready = api.receivingPosition(api.sample(preview,preview.firstBounce.endTime-.08));
assert.ok(returned(incoming("boost",1,from,ready)),
  "A computer already covering the right area should be able to return a strong BOAST");
assert.ok(!returned(incoming("boost",1,from,{x:1,z:15.4})),
  "An out-of-position computer must not recover every strong BOAST");
assert.equal(api.game.user.score,1);

let routineReturns=0,attackReturns=0,total=0;
for(const x of [1.4,3.3,8.7,10.6])for(const z of [5.4,8.6,12]){
  routineReturns+=Number(returned(incoming("cross",0,{x,z,y:.8},{x:6.1,z:8.5})));
  attackReturns+=Number(returned(incoming("boost",1,{x,z,y:.8},{x:6.1,z:8.5})));
  total++;
}
assert.ok(routineReturns/total>=.75,"Routine rallies should remain playable");
assert.ok(attackReturns/total<=.60,"Strong attacks must create scoring opportunities");
console.log(JSON.stringify({routineReturns,attackReturns,total,readDelay:"passed",positioning:"passed"}));
