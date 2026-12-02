const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const api=vm.runInNewContext(fs.readFileSync("court.js","utf8")+"\n"+
  fs.readFileSync("game.js","utf8").replace("const game = new SquashGame();","")+
  ";({Court,playerShot,flight,legVelocity})");
function profile(from,power,quality) {
  const b=api.flight(from,api.playerShot(from,"boost",power,false,quality));
  const fi=b.legs.findIndex(l=>l.surface==="front"),bi=b.legs.indexOf(b.firstBounce);
  const run=legs=>legs.reduce((sum,l)=>sum+api.Court.groundDistance(l.from,l.to),0);
  let peak=.055;
  for(const leg of b.legs.slice(bi+1)) {
    const t=leg.lift?Math.max(0,Math.min(1,(leg.to.y-leg.from.y+4*leg.lift)/(8*leg.lift))):0;
    peak=Math.max(peak,leg.from.y+(leg.to.y-leg.from.y)*t+4*leg.lift*t*(1-t));
  }
  for(let i=0;i<b.legs.length;i++) {
    const l=b.legs[i];
    assert.ok(Number.isFinite(l.endTime)&&l.duration>0&&l.to.x>=0&&l.to.x<=12&&l.to.z>=0&&l.to.z<=16&&l.to.y>=.05);
    if(i+1<b.legs.length)assert.ok(Math.hypot(...api.legVelocity(b.legs[i+1]))<=Math.hypot(...api.legVelocity(l,true))*1.0001);
  }
  assert.equal(b.legs[0].surface,"side");assert.equal(b.legs[1].surface,"front");
  assert.equal(b.legs[2].surface,from.z<=7.2?"side":"floor");
  return {first:b.firstBounce.to.z,frontRun:run(b.legs.slice(fi+1,bi+1)),roll:run(b.legs.slice(bi+1)),peak};
}
let cases=0;
for(const x of [.1,1,3,5.9,6.1,9,11,11.9])for(const z of [1.3,5.4,7.2,7.21,12,15.4])
for(const y of [.055,.8,2.45])for(const q of [.2,.65,.91,1]) {
  let previous;
  for(const power of [0,.25,.5,.75,1]) {
    const p=profile({x,z,y},power,q);
    if(previous)for(const key of ["first","frontRun","roll","peak"])
      assert.ok(p[key]<previous[key],key+" should reduce with BOAST charge");
    previous=p;cases++;
  }
}
const from={x:1,z:5.4,y:.8},tap=profile(from,0,.95),full=profile(from,1,.95);
assert.ok(full.first<tap.first*.40 && full.roll<tap.roll*.15);
// The new short boast must be tighter than the previous 6.5/2.15-depth, 1.45/.16m rollout profiles.
assert.ok(tap.first<=5.33 && full.first<=1.764);
assert.ok(tap.roll<=1.088 && full.roll<=.12001);
console.log(JSON.stringify({boastProfiles:cases,tap,full}));
