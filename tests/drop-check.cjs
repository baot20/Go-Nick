const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const api = vm.runInNewContext(fs.readFileSync("court.js","utf8") + "\n" +
  fs.readFileSync("game.js","utf8").replace("const game = new SquashGame();","") +
  ";({Court,playerShot,flight,legVelocity})");

function profile(from,power,quality,actor=null) {
  const ball = api.flight(from,api.playerShot(from,"drop",power,false,quality,actor));
  const tail = ball.legs.slice(ball.legs.indexOf(ball.firstBounce)+1);
  let peak = .055, travel = 0;
  for(const leg of tail) {
    const t = leg.lift ? Math.max(0,Math.min(1,(leg.to.y-leg.from.y+4*leg.lift)/(8*leg.lift))) : 0;
    peak = Math.max(peak,leg.from.y+(leg.to.y-leg.from.y)*t+4*leg.lift*t*(1-t));
    travel += api.Court.groundDistance(leg.from,leg.to);
  }
  for(let i=0;i<ball.legs.length;i++) {
    const leg = ball.legs[i];
    assert.ok(leg.duration>0 && Number.isFinite(leg.endTime));
    assert.ok(leg.to.x>=0 && leg.to.x<=12 && leg.to.z>=0 && leg.to.z<=16 && leg.to.y>=.05);
    if(i+1<ball.legs.length) assert.ok(Math.hypot(...api.legVelocity(ball.legs[i+1]))<=
      Math.hypot(...api.legVelocity(leg,true))*1.0001,"A drop cannot gain speed at a collision");
  }
  return {wall:ball.legs.find(l=>l.surface==="front").to.y,first:ball.firstBounce.to.z,
    peak,travel,window:ball.endTime-ball.firstBounce.endTime};
}

let cases = 0;
for(const x of [.1,1,5.9,6.1,11,11.9]) for(const z of [1.3,4.4,8.5,12,15.4])
for(const y of [.12,.8,2.1]) for(const quality of [.2,.5,.7,.95,1]) {
  let previous;
  for(const power of [0,.25,.5,.75,1]) {
    const current = profile({x,z,y},power,quality);
    assert.ok(current.wall>api.Court.dimensions.tin);
    if(previous) for(const key of ["wall","first","peak","travel","window"]) {
      assert.ok(current[key]<previous[key],key+" must decrease as drop charge rises");
    }
    previous = current;
    cases++;
  }
}

const front = profile({x:6,z:4.4,y:.8},1,.95);
const rear = profile({x:6,z:12,y:.8},1,.95);
const poor = profile({x:6,z:4.4,y:.8},1,.3);
const moving = profile({x:6,z:4.4,y:.8},1,.95,{x:5.1,z:4.6,motion:1});
assert.ok(front.peak<.065 && front.travel<.05 && front.first*9.75/16<.55 &&
  front.window<.14,"A fully prepared drop should die just beyond the front corner");
assert.ok(rear.travel>front.travel*1.8 && rear.first>front.first+.40 && rear.peak>front.peak+.005);
assert.ok(poor.travel>front.travel*3,"Charging does not erase a poor contact");
assert.ok(moving.travel>front.travel*2 && moving.first>front.first+.50,
  "Standing balanced for a prepared drop should beat hitting on the run");

for(const x of [1,11]) for(const z of [5.4,12]) {
  const from = {x,z,y:.8};
  const speeds = [0,.5,1].map(power => {
    const ball=api.flight(from,api.playerShot(from,"boost",power,false,.91));
    return Math.hypot(...api.legVelocity(ball.legs[0]));
  });
  assert.ok(speeds[0]<speeds[1] && speeds[1]<speeds[2]);
  assert.ok(speeds[2]<speeds[0]*1.75,"Charged BOAST pace must remain moderate");
}
console.log(JSON.stringify({dropProfiles:cases,chargeProgression:"lower and shorter",front,rear}));
