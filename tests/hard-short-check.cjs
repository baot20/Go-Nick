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

const configs=vm.runInNewContext(fs.readFileSync('story.js','utf8').split('class NickJourney')[0]+';ARCADE_DIFFICULTIES');
const results={};
for(const level of ['easy','hard']){
const counts={drop:0,boost:0,total:0,charged:0};
for(const type of ['drop','boost'])for(const x of [1.4,3.3,8.7,10.6])for(const power of [0,.5,1]){
const g=api.game;g.botTuning={...configs[level]};g.reset();g.serve();Object.assign(g.bot,{x:6.1,z:8.5});
Object.assign(g.user,{x,z:4.5});
g.sendBall(g.bot,{x:6,z:12,y:.8},api.playerShot({x:6,z:12,y:.8},'straight',0,false,.9));
for(let j=0;j<120;j++){g.moveBot(api.STEP);g.updateStamina(api.STEP);}
const from={x,z:4.5,y:.8};g.sendBall(g.user,from,api.playerShot(from,type,power,false,.91));const b=g.ball;
let n=0;while(g.ball===b&&n++<1800)g.update(api.STEP);
counts.total++;counts[type]+=Number(g.ball?.sender===g.bot);counts.charged+=Number(power>0&&g.ball?.sender===g.bot);assert.equal(g.hitRadius(g.bot),.9);
}results[level]=counts;
}
assert.equal(results.easy.drop,0);
assert.equal(results.easy.charged,0,'Easy remains vulnerable to prepared short attacks');
assert.ok(results.hard.drop>=8&&results.hard.boost>=8,'Hard must cover ordinary front-court Drop and BOAST');
assert.ok(results.hard.drop<12,'A fully prepared tight Drop remains a scoring opportunity');
// No front-cover move while a deep drive is incoming; retain the patient length game.
const g=api.game;g.botTuning={...configs.hard};g.reset();g.serve();
Object.assign(g.user,{x:1.4,z:3});Object.assign(g.bot,{x:6,z:8.5});
g.sendBall(g.user,{x:.55,z:12,y:.8},api.playerShot({x:.55,z:12,y:.8},'straight',0,false,.95));
for(let i=0;i<40;i++)g.update(api.STEP);
assert.equal(g.botPlan.tactic.mode,'back-court');
assert.ok(g.botPlan.target.z>10,'Hard must still retreat for a sound long drive');
console.log(JSON.stringify(results));

// Hard still loses a perfect short ball when stranded at the back.
g.reset();g.serve();Object.assign(g.bot,{x:1,z:15.4});
const from={x:1,z:4.5,y:.8};g.sendBall(g.user,from,api.playerShot(from,'boost',1,false,.95));
const attack=g.ball;let i=0;while(g.ball===attack&&i++<1800)g.update(api.STEP);
assert.ok(g.ball?.sender!==g.bot,'Hard must not teleport out of a bad position');
