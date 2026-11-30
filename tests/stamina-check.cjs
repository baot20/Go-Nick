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
  ";({game,advanceStamina,staminaFactors,playerShot,legVelocity,PLAYER_SPEED,BOT_SPEED,STEP})",{
    document,window:{addEventListener(){}},requestAnimationFrame(){},
    GameSound:class{start(){}play(){}update(){}},
  });
const {game:g}=api;
const close=(a,b,tolerance=1e-9)=>assert.ok(Math.abs(a-b)<tolerance,a+" != "+b);

for(const dt of [1/120,1/60,.25]) {
  let s=100;
  for(let i=0;i<Math.round(20/dt);i++)s=api.advanceStamina(s,1,dt);
  close(s,100*Math.exp(-.048*20));
}
let recovered=20;
for(let i=0;i<990;i++)recovered=api.advanceStamina(recovered,0,api.STEP);
assert.ok(recovered>40 && recovered<41);
close(api.advanceStamina(100,0,60),100);
assert.ok(api.advanceStamina(0,0,1)>0);
for(const [s,run,power] of [[100,1,1],[40,1,1],[25,.96,.95],[10,.92,.90],[0,.92,.90]]) {
  const factors=api.staminaFactors({stamina:s});close(factors.run,run);close(factors.power,power);
}

function travel(stamina,charge) {
  g.reset();g.user.stamina=stamina;
  Object.assign(g.user,{x:6,z:8.5});
  g.movement.clear();g.movement.set("x","right");
  g.shotPress=charge?{type:"straight",started:g.elapsed-.86}:null;
  g.moveUser(.10);
  return g.user.x-6;
}
close(travel(10,false)/travel(100,false),.92);
close(travel(10,true)/travel(100,true),.92);
g.reset();g.user.stamina=20;g.user.x=11.4;g.movement.set("x","right");
g.moveUser(api.STEP);close(g.user.runEffort,0);
g.updateStamina(.1);assert.ok(g.user.stamina>20,"Pushing into a wall must not consume stamina");
g.movement.clear();

g.reset();
for(const actor of [g.user,g.bot])Object.assign(actor,{x:6,z:8.5,stamina:25});
g.move(g.user,api.PLAYER_SPEED*.96,0,.1);
g.move(g.bot,api.BOT_SPEED*.96,0,.1);
close(g.user.runEffort,1);close(g.bot.runEffort,1);
g.updateStamina(.1);close(g.user.stamina,g.bot.stamina);
g.user.stamina=25;g.bot.stamina=10;g.syncStamina();
assert.equal(elements.get("user-stamina").attributes["aria-valuenow"],"25");
assert.equal(elements.get("user-stamina").dataset.low,"true");
assert.ok(elements.get("user-stamina").attributes["aria-valuetext"].includes("跑速96%"));

for(const type of ["straight","cross","drop","boost"]) {
  const from={x:1,z:5.4,y:.8},shot=api.playerShot(from,type,1,false,.95);
  g.user.stamina=100;g.sendBall(g.user,from,shot);
  const normal=g.ball,normalSpeed=Math.hypot(...api.legVelocity(normal.legs[0]));
  g.user.stamina=10;g.sendBall(g.user,from,shot);
  close(Math.hypot(...api.legVelocity(g.ball.legs[0]))/normalSpeed,.90);
  const shape=b=>JSON.stringify(b.legs.map(l=>({from:l.from,to:l.to,lift:l.lift,surface:l.surface})));
  assert.equal(shape(g.ball),shape(normal),"Fatigue must preserve shot placement and bounce quality");
}

g.reset();g.serve();g.user.stamina=20;g.bot.stamina=30;
g.award(g.user);close(g.user.stamina,25);close(g.bot.stamina,35);
g.prepareServe(g.user);close(g.user.stamina,25);
g.paused=true;const elapsed=g.elapsed;g.update(1);
close(g.user.stamina,25);close(g.elapsed,elapsed);
g.paused=false;document.hidden=true;g.update(1);close(g.user.stamina,25);
document.hidden=false;g.update(1);assert.ok(g.user.stamina>25);
g.reset();close(g.user.stamina,100);close(g.bot.stamina,100);
console.log(JSON.stringify({model:"approved curve",running20s:100*Math.exp(-.96),recovery8_25s:recovered,
  limits:"8% running / 10% power",sameRules:true,shotGeometry:"preserved",pointRecovery:5,pausedAndHidden:"frozen"}));
