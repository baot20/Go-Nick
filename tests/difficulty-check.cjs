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
const g=api.game,results=[];
for(const name of ['easy','normal','hard']){
 g.botTuning={...configs[name]};g.reset();g.serve();Object.assign(g.bot,{x:6.1,z:8.5});
 const from={x:.55,z:12.8,y:.8};
 g.sendBall(g.user,from,api.playerShot(from,'straight',0,false,.95));
 let firstMove=0;
 for(let i=1;i<100;i++){
  g.update(api.STEP);
  if(Math.abs(g.bot.x-6.1)+Math.abs(g.bot.z-8.5)>1e-6){firstMove=i*api.STEP;break;}
 }
 assert.ok(firstMove>0);
 g.reset();g.serve();
 const point={x:.55,z:8.5,y:.8};
 Object.assign(g.ball,{position:point,receiver:g.bot,frontHit:true,floorBounces:1,time:0,endTime:1});
 Object.assign(g.bot,{x:.55+.55*12/6.4,z:8.5+.16*16/9.75,motion:0});
 g.hitBot();
 results.push({name,firstMove,quality:g.ball.quality,power:g.ball.power,reach:g.hitRadius(g.bot)});
 assert.equal(g.ball.type,'straight','All levels preserve routine length play');
 assert.equal(g.hitRadius(g.bot),.90);
}
for(let i=1;i<results.length;i++){
 assert.ok(results[i].firstMove<results[i-1].firstMove,'Harder levels must actually react sooner');
 assert.ok(results[i].quality>results[i-1].quality,'Prepared returns gain control');
 assert.ok(results[i].power>results[i-1].power,'Prepared returns use better charge');
}
assert.equal(configs.easy.pace,1);assert.equal(configs.easy.control,0);assert.equal(configs.easy.reactionScale,1);
console.log(JSON.stringify(results));
