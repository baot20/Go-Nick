const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('game.js', 'utf8').replace('const game = new SquashGame();', '');
const courtSource = fs.readFileSync('court.js', 'utf8');
const api = vm.runInNewContext(courtSource + '\n' + source + ';({Court,playerShot,flight,legVelocity,sample})');
const speed = b => Math.hypot(...api.legVelocity(b.legs[0]));
const gap = p => Math.min(p.x,12-p.x)*6.4/12;
const compare = {};
for (const side of [-1,1]) {
  const from = {x:side<0?.55:11.45,z:8.5,y:.8};
  const actor = {x:from.x-side*.55*12/6.4,z:from.z+.16*16/9.75,motion:0};
  const cramped = {...actor,x:from.x-side*.03*12/6.4};
  const late = {...actor,z:from.z-.75*16/9.75};
  const good = api.flight(from,api.playerShot(from,'straight',.7,false,.95,actor));
  const squeezed = api.flight(from,api.playerShot(from,'straight',.7,false,.95,cramped));
  const behind = api.flight(from,api.playerShot(from,'straight',.7,false,.95,late));
  const normal = api.flight(from,api.playerShot(from,'straight',0,false,.95,actor));
  assert.ok(good.drive.advantage>.9);
  assert.ok(gap(good.firstBounce.to)<.20);
  assert.ok(gap(squeezed.firstBounce.to)>gap(good.firstBounce.to)+.15);
  assert.ok(speed(good)>speed(squeezed)*1.12);
  assert.ok(speed(good)>speed(normal)*1.20);
  assert.ok(good.firstBounce.to.z>squeezed.firstBounce.to.z+.7);
  assert.ok(good.firstBounce.to.z>behind.firstBounce.to.z+.7);
  assert.ok(good.firstBounce.to.z*9.75/16>7.14);
  assert.ok(good.legs.at(-1).to.z<16);
  assert.ok(good.legs.filter(l=>l.surface==='side').length===0);
  compare[side<0?'backhand':'forehand']={speed:speed(good),gap:gap(good.firstBounce.to),depth:good.firstBounce.to.z,
    crampedSpeed:speed(squeezed),crampedGap:gap(squeezed.firstBounce.to)};
  for (const type of ['cross','drop','boost']) {
    assert.equal(JSON.stringify(api.playerShot(from,type,.7,false,.95,actor)),
      JSON.stringify(api.playerShot(from,type,.7,false,.95,cramped)));
  }
}
assert.ok(Math.abs(compare.backhand.speed-compare.forehand.speed)<1e-10);
assert.ok(Math.abs(compare.backhand.gap-compare.forehand.gap)<1e-10);
let cases=0;
for(const x of [.055,.55,1.3,3,5.99,6.01,9,10.7,11.45,11.945])
for(const z of [.1,4.5,8.5,12,15.7])for(const y of [.055,.2,.8,1.6,2.45])
for(const dx of [-1,-.55,-.03,.03,.55,1])for(const dz of [-.75,.16,.9])
for(const power of [0,.55,1])for(const quality of [.25,.65,.95]){
 const from={x,z,y},actor={x:x+dx*12/6.4,z:z+dz*16/9.75,motion:Math.abs(dx)>.8?1:0};
 const ball=api.flight(from,api.playerShot(from,'straight',power,false,quality,actor));
 assert.ok(Number.isFinite(ball.endTime)&&ball.endTime>0);
 for(let i=0;i<ball.legs.length;i++){
  const leg=ball.legs[i];
  assert.ok(leg.to.x>=0&&leg.to.x<=12&&leg.to.z>=0&&leg.to.z<=16);
  assert.ok(leg.to.y>=.05&&Number.isFinite(leg.duration)&&leg.duration>0);
  if(leg.surface==='front')assert.ok(leg.to.y>.48&&leg.to.y<4.57);
  if(i+1<ball.legs.length)assert.ok(Math.hypot(...api.legVelocity(ball.legs[i+1]))<=Math.hypot(...api.legVelocity(leg,true))*1.0001);
 }
 cases++;
}
const {tin, serviceLine} = api.Court.dimensions;
const frontHeight = ball => ball.legs.find(leg => leg.surface === 'front').to.y;
for (const x of [1, 11]) for (const z of [5.4, 12]) {
  const from = {x,z,y:.8};
  const shots = (type, quality) => [0,.5,.8,1].map(power =>
    api.flight(from, api.playerShot(from,type,power,false,quality)));
  for (const type of ['straight','cross']) {
    const heights = shots(type,.68).map(frontHeight);
    if (type === 'straight') {
      // A charged length is lower than a neutral drive, but is not a tin-skimming kill.
      assert.ok(heights[0]>3 && heights[3]>=1.5, type + ': ' + heights);
      assert.ok(heights[3]<heights[0]-.9);
      assert.ok(frontHeight(shots(type,.25)[3])>=1.6);
    } else {
      assert.ok(heights[0]>serviceLine && heights[1]<serviceLine-.20, type + ': ' + heights);
      assert.ok(heights[2]<1.15 && heights[3]>tin, type + ': ' + heights);
      assert.ok(frontHeight(shots(type,.25)[3])<serviceLine-.30);
    }
    assert.ok(heights.every((height,i)=>!i || height<heights[i-1]));
  }
  const banks = shots('boost',.91);
  for (const bank of banks) {
    assert.equal(bank.legs[0].surface,'side');
    assert.equal(bank.legs[1].surface,'front');
    assert.equal(bank.legs[2].surface,z<7.2?'side':'floor');
    assert.ok(frontHeight(bank)>tin+.04 && frontHeight(bank)<tin+.19);
    assert.ok(bank.legs[0].to.y<.90);
    const frontIndex = bank.legs.findIndex(leg => leg.surface === 'front');
    assert.ok(Math.hypot(...api.legVelocity(bank.legs[frontIndex+1]))>6.5,
      'BOAST should retain attacking pace after the front wall');
    assert.ok(bank.firstBounce.endTime<1.40,'BOAST should reach the first bounce promptly');
    for (let t=0;t<=bank.firstBounce.endTime;t+=.02) {
      assert.ok(api.sample(bank,t).y<=.86,'Attacking boast should stay low through the first bounce');
    }
  }
  assert.ok(frontHeight(banks.at(-1))<frontHeight(banks[0]));
  assert.ok(speed(banks.at(-1))>speed(banks[0]));
}
console.log(JSON.stringify({paired:compare,geometryCases:cases,lowShotProfiles:'passed'}));
