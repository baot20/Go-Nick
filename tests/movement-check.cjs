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
  ";({game,advanceStamina,staminaFactors,playerShot,legVelocity,PLAYER_SPEED,BOT_SPEED,BOT_RECOVERY_SPEED,STEP})",{
    document,window:{addEventListener(){}},requestAnimationFrame(){},
    GameSound:class{start(){}play(){}update(){}},
  });
const g=api.game,dt=api.STEP;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
close(api.PLAYER_SPEED/7.865,1.10);
close(api.BOT_SPEED/5.20,1.10);
close(api.BOT_RECOVERY_SPEED/2.85,1.10);
g.reset();g.ball=null;Object.assign(g.user,{x:6,z:8});g.movement.set('test','right');
g.moveUser(.1);close((g.user.x-6)/(.1*7.865),1.10);g.movement.clear();
function setup(actor,z,direction,runDistance=3.2,ball=true) {
 g.reset();g.ball=null;
 Object.assign(actor,{x:6,z,runDirection:{x:0,z:direction},runDistance});
 if(ball)g.ball={receiver:actor,frontHit:true,floorBounces:0,position:{x:6,z:z+direction*2.5}};
}
function ratio(actor,sign) {
 const before=actor.z,speed=actor===g.user?api.PLAYER_SPEED:api.BOT_SPEED;
 g.move(actor,0,sign*speed,dt);
 return Math.abs(actor.z-before)/(speed*dt);
}
for(const actor of [g.user,g.bot]) {
 for(const [z,dir] of [[3,-1],[13,1]]) {
  setup(actor,z,dir,0,false);close(ratio(actor,dir),1);
  setup(actor,z,dir,1.8,false);const building=ratio(actor,dir);
  setup(actor,z,dir,3.2,false);const full=ratio(actor,dir);
  assert.ok(building>1&&full>building&&full<=1.180001);
  setup(actor,z,dir,2,true);
  let peak=0,starts=0,previous=0;
  for(let i=0;i<35;i++){
   const r=ratio(actor,dir);peak=Math.max(peak,r);
   if(actor.dashLife>previous+dt)starts++;
   previous=actor.dashLife;
  }
  assert.equal(starts,1);assert.ok(peak>1.33&&peak<=1.350001);
  g.move(actor,0,0,dt);close(actor.runDistance,0);close(actor.lunge,0);
  setup(actor,z,dir,3.2,false);ratio(actor,-dir);assert.ok(actor.runDistance<.1);close(actor.lunge,0);
 }
 setup(actor,8,1,3.2,false);close(ratio(actor,1),1);
}
setup(g.user,3,-1,3.2,true);g.shotPress={type:'straight',started:0};close(ratio(g.user,-1),1);close(g.user.lunge,0);
setup(g.user,1.3,-1,3.2,false);ratio(g.user,-1);close(g.user.runDistance,0);close(g.user.runEffort,0);
setup(g.bot,13,1,3.2,true);const before=g.bot.z;g.move(g.bot,0,api.BOT_SPEED,dt,.001);assert.ok(g.bot.z-before<=.001000001);
setup(g.user,3,-1,3.2,true);ratio(g.user,-1);g.clearInput();close(g.user.runDistance,0);close(g.user.dashLife,0);
console.log('Passed: front/back gradual acceleration, final stride peak +35%, one burst per run, both actors, stop/reverse/charge/centre/wall, AI target cap.');
