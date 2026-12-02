"use strict";

const WIN_SCORE = 7;
const STEP = 1 / 120;
const PLAYER_SPEED = 8.6515;
const BOT_SPEED = 5.72;
const BOT_RECOVERY_SPEED = 3.135;
const BOT_REACH = 0.90;
const BOT_READ_INTERVAL = 0.20;
const BOT_REACH_HEIGHT = 2.12;
const BOUNCE_HEIGHT = 0.055;
const INPUT_BUFFER = 0.14;
const VOLLEY_INPUT_BUFFER = 0.21;
const PLAYER_VOLLEY_HEIGHT = 2.45;
const PLAYER_FRONT_VOLLEY_HEIGHT = 2.70;
const FRONT_VOLLEY_INPUT_BUFFER = .28;
const CHARGE_DELAY = 0.12;
const FULL_CHARGE = 0.86;
const LOW_CROSS_POWER = 0.60;
const RALLY_PACE_GAIN = 1.18;
const FRONT_VOLLEY_PACE_GAIN = 1.15;
const FRONT_VOLLEY_DEPTH = 0.40;
const FULL_POWER_VOLLEY_DEPTH_METRES = .35;
const LONG_RUN_START = 1.2;
const LONG_RUN_FULL = 3.2;
const END_RUN_GAIN = .18;
const FINAL_STRIDE_GAIN = .35;
const FINAL_STRIDE_DURATION = .26;
const STAMINA_MAX = 100;
const STAMINA_WARNING = STAMINA_MAX / 3;
const STAMINA_POINT_RECOVERY = 5;
const MOUSE_SERVES = { 0: "drive", 2: "lob" };
const SHOT_KEYS = { KeyJ: "straight", KeyK: "cross", KeyL: "drop", Semicolon: "boost" };
const SERVE_SHOTS = { straight: "drive", cross: "lob" };
const SHOT_LABELS = { straight: "Drive", cross: "Cross", drop: "Drop", boost: "BOAST" };
const SERVE_LABELS = { drive: "Flat serve", lob: "Lob serve" };
const directions = new Map([
  ["ArrowLeft", "left"], ["KeyA", "left"], ["ArrowRight", "right"], ["KeyD", "right"],
  ["ArrowUp", "up"], ["KeyW", "up"], ["ArrowDown", "down"], ["KeyS", "down"],
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const mix = (a, b, amount) => a + (b - a) * amount;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const smooth = (start, end, value) => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

function staminaFactors(actor) {
  const stamina = clamp(actor.stamina ?? STAMINA_MAX, 0, STAMINA_MAX);
  const tired = 1-smooth(STAMINA_WARNING, 60, stamina);
  const exhausted = 1-smooth(10, STAMINA_WARNING, stamina);
  return { run: 1-.04*tired-.12*exhausted, power: 1-.05*tired-.15*exhausted };
}

function advanceStamina(stamina, effort, dt) {
  // Halve only natural regeneration; running cost is unchanged.
  // Integrate dS/dt = .5(3 - .018S) - 6u^1.6(.5 + .005S) without frame-rate drift.
  const load = clamp(effort, 0, 1) ** 1.6;
  const rate = .009 + .030 * load;
  const equilibrium = (1.5 - 3 * load) / rate;
  return clamp(equilibrium + (stamina - equilibrium) * Math.exp(-rate * dt), 0, STAMINA_MAX);
}

function lengthShotMinimumMetres(shot) {
  const { length, rearToShortLine, serviceBox } = Court.dimensions;
  const serviceBack = length - rearToShortLine + serviceBox;
  const control = clamp(((shot.quality ?? 1) - .30) / .60, 0, 1);
  const preparation = clamp(shot.drive?.advantage ?? 0, 0, 1);
  const heightCarry = .40 * clamp(((shot.wallHeight ?? 1.2) - 1.2) / 2, 0, 1);
  // Height carries length. Charge compensates for its lower line instead of shortening it.
  return serviceBack + .50 + .10*control + .45*preparation + (shot.sweet ? .10 : 0) +
    heightCarry + .40*clamp(shot.flatness ?? 0, 0, 1) +
    clamp(shot.power ?? 0, 0, 1)*(.35 + .15*control);
}

function player() {
  return {
    x: 0, z: 0, score: 0, face: 1, stride: 0, swing: 0, motion: 0,
    celebrate: 0, contact: null, strikeQuality: 1, stroke: "forehand", strokeSide: 1, driveSetup: null,
    stamina: STAMINA_MAX, runEffort: 0,
    runDistance: 0, runDirection: null, dashLife: 0, dashUsed: false, lunge: 0,
  };
}

function reflect(value, limit) {
  if (value < 0) return -value;
  if (value > limit) return 2 * limit - value;
  return value;
}

function appendArc(legs, from, target, duration, lift, surface) {
  // Aim through a wall in unfolded space, then mirror the path at the contact.
  const contacts = [];
  if (target.x < 0 || target.x > Court.span) {
    const x = target.x < 0 ? 0 : Court.span;
    contacts.push({ at: (x - from.x) / (target.x - from.x), surface: "side" });
  }
  if (target.z > Court.depth) {
    contacts.push({ at: (Court.depth - from.z) / (target.z - from.z), surface: "back" });
  }
  contacts.sort((a, b) => a.at - b.at);
  contacts.push({ at: 1, surface });
  const startTime = legs.at(-1)?.endTime ?? 0;
  let previous = from;
  let progress = 0;
  for (const contact of contacts) {
    const { at } = contact;
    if (at <= progress + 1e-9) continue;
    const fraction = at - progress;
    const to = {
      x: reflect(mix(from.x, target.x, at), Court.span),
      z: reflect(mix(from.z, target.z, at), Court.depth),
      y: mix(from.y, target.y, at) + 4 * lift * at * (1 - at),
    };
    legs.push({
      from: previous, to, surface: contact.surface, duration: duration * fraction,
      lift: lift * fraction ** 2, endTime: startTime + duration * at,
    });
    previous = to;
    progress = at;
  }
  return previous;
}

function legVelocity(leg, atEnd = false) {
  return [
    (leg.to.x - leg.from.x) * Court.dimensions.width / Court.span / leg.duration,
    (leg.to.y - leg.from.y + (atEnd ? -4 : 4) * leg.lift) / leg.duration,
    (leg.to.z - leg.from.z) * Court.dimensions.length / Court.depth / leg.duration,
  ];
}

function retimeFlight(legs, type, pace) {
  const soft = type === "drop";
  const launchGain = soft ? 1.25 : type === "return" ? 1.40 : 1.54;
  let endTime = 0;
  let previous;
  for (const leg of legs) {
    const departure = Math.hypot(...legVelocity(leg));
    let speed = Math.max(departure, pace * 8) * launchGain;
    if (previous) {
      const incoming = legVelocity(previous, true);
      const incomingSpeed = Math.hypot(...incoming);
      if (previous.surface === "floor") {
        speed = Math.min(incomingSpeed * 0.77, departure);
      } else {
        const normal = Math.abs(incoming[previous.surface === "side" ? 0 : 2]);
        const tangent = Math.sqrt(Math.max(0, incomingSpeed ** 2 - normal ** 2));
        // Berencsi & Kossa (2021), doi:10.3311/PPme.18381. Harder normal impacts retain less speed.
        const restitution = mix(0.64, 0.42, clamp((normal - 6) / 32, 0, 1));
        speed = Math.min(Math.hypot(normal * restitution, tangent * 0.93), departure * 0.94);
      }
    }
    // Keep the planned wall and floor contact points while applying the new departure speed.
    leg.duration = Math.max(0.00001, leg.duration * departure / Math.max(speed, 0.01));
    endTime += leg.duration;
    leg.endTime = endTime;
    previous = leg;
  }
}

function flight(contact, shot, sender, receiver) {
  // An immediate front-wall volley needs space for the outgoing stroke.
  const from = contact.z < 0.04 ? { ...contact, z: 0.04 } : contact;
  const { type, target: requestedTarget, speed, wallHeight, sweet = false, power = 0, quality = 1,
    flatness = 0, dropControl = 1, dropPreparation = 0, boastControl = 0 } = shot;
  const lengthShot = type === "straight" || type === "cross" || type === "return";
  const target = lengthShot ? { ...requestedTarget, z: Math.min(Court.depth - .40*Court.depth/Court.dimensions.length,
    Math.max(requestedTarget.z, lengthShotMinimumMetres(shot)*Court.depth/Court.dimensions.length) +
      (shot.volleyDepthMetres ?? 0)*Court.depth/Court.dimensions.length) } : requestedTarget;
  const short = type === "drop";
  const lob = type === "lob";
  const bank = type === "boost";
  const lowCross = type === "cross" && power >= LOW_CROSS_POWER && quality >= 0.62;
  const dropBite = power * mix(0.30, 1, dropControl);
  const delicateTouch = dropPreparation * dropControl;
  // A sound straight drive continues into the back corner after its first bounce.
  // Previously only serves and some crosses could reach the back wall at all.
  const straightLength = type === "straight" && quality >= .55;
  const crossLength = type === "cross" && quality >= .55;
  const deep = straightLength || crossLength || type === "drive" || lob;
  const frontX = shot.frontX ?? mix(from.x, target.x, from.z / (from.z + target.z));
  const acrossOut = Math.abs(frontX - from.x);
  const acrossBack = Math.abs(target.x - reflect(frontX, Court.span));
  const out = (0.26 + from.z * 0.027 + acrossOut * 0.035 + (bank ? 0.15 : 0)) / speed;
  const returnTime = short ? 0.28 + target.z * 0.047 : bank ? 0.41 + target.z * 0.042 : 0.51 + target.z * 0.033;
  const back = (returnTime + acrossBack * 0.033) / speed;
  const skip = (short ? mix(0.37, 0.285, dropControl) * mix(1, 0.78, dropBite) *
    mix(1, 0.60, delicateTouch) : bank ? mix(.53, .30, boastControl) : lowCross ? mix(0.43, 0.31, flatness) :
    deep ? 0.62 : mix(0.53, 0.34, flatness)) /
    (0.55 + speed * 0.45);
  const legs = [];
  const bankLift = Math.min(mix(0.075, 0.023, power), Math.abs(from.y - wallHeight) / 4);
  const outLift = Math.min(lob ? 1.05 : short ? mix(0.12, 0.035, dropBite) : bank ? bankLift : mix(0.40, 0.04, flatness),
    Math.hypot(acrossOut, from.z) * 0.14);
  const wall = appendArc(legs, from, { x: frontX, z: 0, y: wallHeight }, out, outLift, "front");
  const front = legs.at(-1);
  const returnLift = lob ? 0.37 : short ? mix(0.04, 0.012, dropBite) : bank ? 0.015 :
    lengthShot ? mix(mix(.10, .015, flatness), .35, smooth(2, 3.2, wallHeight)) : mix(.10, .015, flatness);
  const landing = appendArc(legs, wall, target, back, returnLift, "floor");
  const firstBounce = legs.at(-1);
  const drift = (landing.x - firstBounce.from.x) / (landing.z - firstBounce.from.z);
  // Measure the drop's entire ground run in metres, including sideways travel.
  const dropRun = mix(1.08, 0.38, dropControl) * mix(1, 0.30, dropBite) * mix(1, 0.25, delicateTouch);
  const bankRun = mix(1.45, .16, boastControl) * .75;
  const touchDepth = (short ? dropRun : bankRun) / Math.hypot(drift * Court.dimensions.width / Court.span,
    Court.dimensions.length / Court.depth);
  const nextDepth = deep ? Court.depth + (straightLength ? mix(1.60, 1.15, flatness) : lob ? 1.35 : 1.10) :
    Math.min(Court.depth - 0.40, landing.z + (short || bank ? touchDepth : mix(3.45, 2.30, flatness)));
  const tangentX = landing.x + drift * (nextDepth - landing.z);
  const nextX = shot.secondX ?? (short || bank ? tangentX : deep ? clamp(tangentX, 0.30, Court.span - 0.30) :
    clamp(landing.x + (landing.x - wall.x) * 0.25, 0.26, Court.span - 0.26));
  // The short bounce keeps its horizontal heading and uses a shallow arc.
  const reboundLift = short ? mix(0.24, 0.10, dropControl) * mix(1, 0.30, dropBite) *
    mix(1, 0.15, delicateTouch) :
    straightLength ? mix(.83, .40, flatness) : lowCross ? mix(0.46, 0.16, flatness) :
    bank ? mix(0.22, 0.025, boastControl) * .85 : mix(0.83, 0.19, flatness);
  appendArc(legs, landing, { x: nextX, z: nextDepth, y: BOUNCE_HEIGHT }, skip, reboundLift, "floor");
  retimeFlight(legs, type, speed);
  // Scale actual flight times after collision losses, preserving the entire planned trajectory.
  const paceGain = (type === "drive" || lob ? 1 : RALLY_PACE_GAIN) * (shot.volleyPaceGain ?? 1);
  for (const leg of legs) {
    leg.duration /= paceGain;
    leg.endTime /= paceGain;
  }
  return {
    sender, receiver, sweet, power, quality, flatness, type, legs, dropPreparation, boastControl, drive: shot.drive ?? null,
    volleyDepthMetres: lengthShot ? (shot.volleyDepthMetres ?? 0) : 0,
    frontTime: front.endTime, firstBounce, time: 0, position: from, trail: [from],
    leg: 0, frontHit: false, floorBounces: 0, endTime: legs.at(-1).endTime,
  };
}

function contactQuality(actor, ball, reach) {
  const point = ball.position;
  const low = clamp((0.52 - point.y) / 0.46, 0, 1);
  const high = clamp((point.y - 1.55) / 0.90, 0, 1);
  const stretch = clamp((Court.groundDistance(actor, point) / reach - 0.42) / 0.58, 0, 1);
  const late = clamp((0.23 - (ball.endTime - ball.time)) / 0.23, 0, 1);
  return clamp(1 - 0.22 * low - 0.16 * high - 0.38 * stretch - 0.12 * actor.motion - 0.14 * late, 0.20, 1);
}

function driveSetup(actor, point, quality) {
  const wallSide = point.x < Court.span / 2 ? -1 : 1;
  const wallDistance = Math.min(point.x, Court.span - point.x) * Court.dimensions.width / Court.span;
  if (!actor) return { wallSide, wallDistance, alignment: 0, advantage: 0, penalty: 0 };
  const lateral = (point.x - actor.x) * Court.dimensions.width / Court.span;
  const forward = (actor.z - point.z) * Court.dimensions.length / Court.depth;
  const space = smooth(.10, .34, Math.abs(lateral)) * (1 - smooth(.74, 1.18, Math.abs(lateral)));
  const timing = 1 - smooth(.30, .90, Math.abs(forward - .16));
  const wall = 1 - smooth(.30, 1.40, wallDistance);
  const outside = smooth(-.05, .25, lateral * wallSide);
  const alignment = space * timing * outside;
  const penalty = .18 * (1 - space) + .13 * (1 - timing) + .12 * wall * (1 - outside);
  const advantage = wall * alignment * smooth(.45, .90, quality) * (1 - .30 * (actor.motion ?? 0));
  return { wallSide, wallDistance, lateral, forward, alignment, advantage, penalty };
}

function playerShot(from, type, power, sweet, quality = 1, actor = null) {
  const setup = type === "straight" ? driveSetup(actor, from, quality) : null;
  if (setup) {
    quality = clamp(quality - setup.penalty, .20, 1);
    sweet = sweet && quality >= .83;
    setup.advantage *= smooth(.45, .90, quality);
  }
  const nearerLeft = from.x < Court.span / 2;
  const fromNearWall = nearerLeft ? from.x : Court.span - from.x;
  const near = (gap) => nearerLeft ? gap : Court.span - gap;
  const far = (gap) => nearerLeft ? Court.span - gap : gap;
  const control = clamp((quality - 0.30) / 0.60, 0, 1);
  const drive = type === "straight" || type === "cross";
  // Charge lowers the trajectory, but a straight length remains a length, not a low kill.
  const flatness = drive ? 1 - (1 - power) ** 2.3 : power * clamp((quality - 0.48) / 0.42, 0, 1);
  const tin = Court.dimensions.tin;
  const target = {
    x: from.x, z: mix(7.0, 10.2, control) + (sweet ? 0.50 : 0) + flatness * 0.85, y: BOUNCE_HEIGHT,
  };
  const shot = {
    type, target, power, sweet, quality, flatness, speed: 1.04 + (sweet ? 0.22 : 0),
  };

  switch (type) {
    case "straight": {
      const advantage = setup.advantage;
      const ordinaryGap = clamp(.55 + fromNearWall * .33 - flatness * .10 + (1 - control) * .85, .62, 3.0);
      const tightGap = clamp(setup.wallDistance * .42 + .045, .10, .20) * Court.span / Court.dimensions.width;
      const gap = mix(ordinaryGap, tightGap, advantage);
      target.x = near(gap);
      target.z = mix(target.z, 12.20 + flatness * .30, advantage);
      shot.secondX = near(gap + (1 - advantage) * .35);
      shot.speed += power * (0.52 + 0.68 * power);
      shot.speed *= mix(.94, 1.10, advantage);
      shot.wallHeight = mix(3.10 + 0.35 * (1 - control), 1.62 + 0.40 * (1 - control), flatness) -
        advantage * (.08 + .04 * power);
      shot.drive = setup;
      break;
    }
    case "cross": {
      const low = power >= LOW_CROSS_POWER && quality >= 0.62;
      target.x = far(low ? 0.86 : -1.25);
      target.z = low ? mix(10.5, 9.6, flatness) : mix(8.4, mix(11.5, 11.1, power), control);
      if (low) shot.secondX = far(-0.80);
      shot.wallHeight = mix(3.05 + 0.35 * (1 - control), tin + 0.32 + 0.48 * (1 - control), flatness);
      shot.speed += power * (0.52 + 0.19 * power);
      break;
    }
    case "drop": {
      const position = clamp((10.2 - from.z) / 6.4, 0, 1);
      const preparation = smooth(0.35, 1, power) * control * (1 - 0.65 * (actor?.motion ?? 0));
      const precision = mix(control * mix(0.40, 1, position),
        control * mix(0.82, 1, position), preparation);
      shot.dropControl = precision;
      shot.dropPreparation = preparation;
      target.x = near(mix(clamp(0.27 + fromNearWall * 0.14, 0.32, 0.94), 0.20, preparation));
      target.z = mix(mix(mix(5.0, 4.2, power), mix(2.85, 1.55, power), precision),
        mix(1.35, 0.72, position), preparation);
      shot.wallHeight = mix(mix(mix(1.50, 1.20, power), mix(0.91, 0.60, power), precision),
        tin + mix(0.11, 0.065, position), preparation);
      shot.speed += -0.16 + 0.34 * power;
      break;
    }
    case "boost": {
      const touch = power * mix(.35, 1, control);
      shot.boastControl = touch;
      shot.frontX = near(-mix(4.65, 4.10, power));
      target.x = far(from.z <= 7.2 ? -mix(1.05, .22, touch) : 2.05);
      target.z = mix(mix(6.5, 4.65, power), 2.15, touch) * .82;
      // A tap is already an attacking boast. Power adds pace and trims the tin clearance.
      shot.wallHeight = tin + mix(0.14, 0.075, power) + 0.45 * (1 - control);
      shot.speed += 0.12 + power * (0.72 + 0.37 * power);
      shot.speed *= mix(1.40, 0.95, power);
      break;
    }
  }
  shot.speed *= mix(0.76, 1, control);
  return shot;
}

function sample(ball, time) {
  const leg = ball.legs.find((part) => time <= part.endTime) ?? ball.legs.at(-1);
  const t = clamp((time - (leg.endTime - leg.duration)) / leg.duration, 0, 1);
  return {
    x: mix(leg.from.x, leg.to.x, t),
    z: mix(leg.from.z, leg.to.z, t),
    y: mix(leg.from.y, leg.to.y, t) + 4 * leg.lift * t * (1 - t),
  };
}

function receivingPosition(point) {
  const wallDistance = Math.min(point.x, Court.span - point.x) * Court.dimensions.width / Court.span;
  const inward = point.x < Court.span / 2 ? 1 : -1;
  const space = mix(.30, .52, 1 - smooth(.60, 1.60, wallDistance));
  return {
    x: clamp(point.x + inward * space * Court.span / Court.dimensions.width, .60, Court.span - .60),
    z: clamp(point.z + .16 * Court.depth / Court.dimensions.length, 1.3, Court.depth - .55),
  };
}

function botReceivingTactic(ball, huntShort = false) {
  const serve = ball.type === "drive" || ball.type === "lob";
  if (serve) return { mode: "serve-return", earliest: ball.legs.find(l => l.surface === "back")?.endTime ?? ball.firstBounce.endTime };
  const length = ["straight", "cross", "return"].includes(ball.type);
  const depthMetres = ball.firstBounce.to.z * Court.dimensions.length / Court.depth;
  const gapMetres = Math.min(ball.firstBounce.to.x, Court.span-ball.firstBounce.to.x) * Court.dimensions.width / Court.span;
  const height = ball.legs.find(l => l.surface === "front")?.to.y ?? 0;
  // The default opponent is a patient length player. Let a sound length pass,
  // turn, prepare beside the ball and play it in the back court.
  const soundLength = length && ball.quality >= .55 && depthMetres >= 7.59 &&
    (gapMetres <= .80 || height >= 2 || depthMetres >= 8.4);
  if (huntShort && (ball.type === "drop" || ball.type === "boost")) return { mode: "short-ball", earliest: ball.frontTime };
  return soundLength ? { mode: "back-court", earliest: ball.firstBounce.endTime + .025 } :
    { mode: length ? "loose-ball" : "short-ball", earliest: Math.max(ball.frontTime, ball.firstBounce.endTime-.27) };
}

function interceptionTarget(ball, bot, earliest) {
  const runningSpeed = BOT_SPEED * staminaFactors(bot).run * (bot.pace ?? 1);
  const last = ball.endTime - STEP;
  const first = Math.min(last, Math.max(ball.time, earliest));
  const intervals = Math.max(1, Math.ceil((last - first) / 0.05));
  let closest = receivingPosition(ball.firstBounce.to);
  let smallestShortfall = Infinity;
  let safest = null;
  let smallestCost = Infinity;
  const length = ["straight", "cross", "return"].includes(ball.type);
  for (let i = 0; i <= intervals; i += 1) {
    const time = mix(first, last, i / intervals);
    const point = sample(ball, time);
    if (point.y > BOT_REACH_HEIGHT) continue;
    const stance = receivingPosition(point);
    const gap = Court.groundDistance(bot, stance);
    const comfortableReach = .20;
    const travel = gap > comfortableReach ? distance(bot, stance) * (1 - comfortableReach / gap) : 0;
    const shortfall = travel - runningSpeed * Math.max(0, time - ball.time);
    if (shortfall <= 0) {
      const volley = time < ball.firstBounce.endTime;
      const forwardRun = Math.max(0, bot.z - stance.z) * Court.dimensions.length / Court.depth;
      // Evaluate the whole receiving window; the first reachable volley is not always worth chasing.
      const cost = gap + (volley ? .45 + .80*smooth(1.25, BOT_REACH_HEIGHT, point.y) +
        (length ? 1.15 : .25)*forwardRun : 0) +
        .50*(1-smooth(.08, .30, ball.endTime-time)) + .12*(time-ball.time);
      if (cost < smallestCost) { safest = stance; smallestCost = cost; }
    }
    if (shortfall < smallestShortfall) {
      closest = stance;
      smallestShortfall = shortfall;
    }
  }
  return safest ?? closest;
}

class SquashGame {
  user = player();
  bot = player();
  sound = new GameSound();
  movement = new Map();
  impacts = [];
  elapsed = 0;
  lastFrame = 0;
  remainder = 0;
  paused = false;
  shotPress = null;
  queuedShot = null;
  shake = null;
  pointEffect = null;
  noticeUntil = 0;
  staminaUI = {};
  botPlan = null;

  constructor() {
    this.ui = Object.fromEntries([
      "arena", "court", "user-score", "bot-score", "notice", "serve", "menu", "menu-title",
      "menu-detail", "menu-action", "sound", "pause", "shot-pad", "user-stamina", "bot-stamina",
    ].map((id) => [id, document.getElementById(id)]));
    this.touchShots = [...this.ui["shot-pad"].querySelectorAll("[data-shot]")];
    this.draw = Court.renderer(this.ui.court);
    this.bindInput();
    this.reset();
    requestAnimationFrame(this.frame);
  }

  bindInput() {
    document.addEventListener("keydown", (event) => {
      if (this.suspended || event.altKey || event.ctrlKey || event.metaKey) return;
      const direction = directions.get(event.code);
      const shot = SHOT_KEYS[event.code] ?? ([";", ":", "；", "："].includes(event.key) ? "boost" : null);
      if (direction) {
        event.preventDefault();
        this.movement.set(event.code, direction);
      } else if (shot && this.ui.menu.hidden) {
        event.preventDefault();
        if (!event.repeat) this.pressShot(shot, event.code || event.key);
      } else if (event.code === "Space" && !event.target.closest?.("button")) {
        if (this.paused || this.phase === "finished") {
          event.preventDefault();
          if (!event.repeat) this.menuAction();
        }
      } else if (event.code === "Escape" && !event.repeat) {
        event.preventDefault();
        this.togglePause();
      } else if (event.code === "Tab" && !this.ui.menu.hidden) {
        const buttons = [...this.ui.menu.querySelectorAll("button:not([hidden])")];
        if (buttons.length) {
          event.preventDefault();
          const index = buttons.indexOf(document.activeElement);
          buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
        }
      }
    });
    document.addEventListener("keyup", (event) => {
      this.movement.delete(event.code);
      this.releaseShot(event.code || event.key);
    });
    window.addEventListener("blur", () => this.clearInput());
    document.addEventListener("visibilitychange", () => {
      this.lastFrame = 0;
      this.remainder = 0;
      if (!document.hidden) return;
      this.clearInput();
      if (!this.paused && this.phase === "rally") this.togglePause();
    });

    this.bindShots();
    this.ui["menu-action"].addEventListener("click", () => this.menuAction());
    this.ui.pause.addEventListener("click", () => {
      this.togglePause();
      if (!this.paused) this.ui.pause.blur();
    });
    this.ui.sound.addEventListener("click", () => {
      const muted = this.sound.toggle();
      this.sound.start();
      this.ui.sound.classList.toggle("muted", muted);
      const label = muted ? "Unmute" : "Mute";
      this.ui.sound.setAttribute("aria-label", label);
      this.ui.sound.title = label;
      this.ui.sound.blur();
    });

    for (const button of document.querySelectorAll("[data-direction]")) {
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.movement.set(event.pointerId, button.dataset.direction);
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        button.addEventListener(type, (event) => this.movement.delete(event.pointerId));
      }
    }
  }

  bindShots() {
    const arena = this.ui.arena;
    arena.addEventListener("contextmenu", (event) => event.preventDefault());
    arena.addEventListener("mousedown", (event) => {
      const serve = MOUSE_SERVES[event.button];
      if (!serve || this.suspended || this.paused || this.phase !== "serve" || this.server !== this.user ||
          (event.button === 0 && event.target.closest("button"))) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      this.serveUser(serve);
    });
    for (const button of this.ui.serve.querySelectorAll("[data-serve]")) {
      button.addEventListener("click", () => this.serveUser(button.dataset.serve));
    }

    this.ui["shot-pad"].addEventListener("contextmenu", (event) => event.preventDefault());
    for (const button of this.touchShots) {
      button.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.pressShot(button.dataset.shot, event.pointerId);
      });
      button.addEventListener("pointerup", (event) => {
        this.sound.start();
        this.releaseShot(event.pointerId);
      });
      for (const type of ["pointercancel", "lostpointercapture"]) {
        button.addEventListener(type, (event) => {
          if (this.shotPress?.source === event.pointerId) this.shotPress = null;
        });
      }
      button.addEventListener("click", (event) => {
        if (event.detail !== 0) return;
        this.pressShot(button.dataset.shot, "touch-button");
        this.releaseShot("touch-button");
        button.blur();
      });
    }
  }

  clearInput() {
    this.movement.clear();
    this.shotPress = null;
    this.queuedShot = null;
    for (const actor of [this.user, this.bot]) {
      actor.runDistance = 0; actor.runDirection = null; actor.dashLife = 0;
      actor.dashUsed = false; actor.lunge = 0;
    }
  }

  reset() {
    this.paused = false;
    this.clearInput();
    this.ui.pause.classList?.remove("paused");
    this.ui.pause.setAttribute("aria-label", "Pause");
    this.ui.pause.title = "Pause (Esc)";
    this.ui.notice.hidden = true;
    this.user.stamina = STAMINA_MAX;
    this.bot.stamina = STAMINA_MAX;
    this.user.score = 0;
    this.bot.score = 0;
    this.humanReceives = 0;
    this.impacts = [];
    this.pointEffect = null;
    this.shake = null;
    this.ui.menu.hidden = true;
    delete this.ui.menu.dataset.winner;
    this.ui.pause.disabled = false;
    this.syncScore();
    this.prepareServe(this.user);
    this.syncStamina();
  }

  prepareServe(server) {
    this.botPlan = null;
    this.phase = "serve";
    this.server = server;
    this.ball = null;
    this.shotPress = null;
    this.queuedShot = null;
    this.serveAt = this.elapsed + 0.92;
    const places = this.servePlaces(server);
    this.setActor(this.user, places[0], 10.4, places[0] < Court.span/2 ? 1 : -1);
    this.setActor(this.bot, places[1], 10.4, places[1] < Court.span/2 ? 1 : -1);
    this.syncShotControls();
    if (server === this.bot) this.showNotice("Opponent serving", 0.84);
  }

  servePlaces(server) {
    // Go!Nick's simplified service convention: even score right, odd score left.
    // WSF allows a choice after a hand-out; parity is a game-specific simplification.
    const right = server.score % 2 === 0;
    const serving = right ? Court.span-2.45 : 2.45;
    const receiving = right ? Court.span-8.6 : 8.6;
    return server === this.user ? [serving, receiving] : [receiving, serving];
  }

  setActor(actor, x, z, face) {
    Object.assign(actor, { x, z, face, stride: 0, motion: 0, swing: 0, celebrate: 0, contact: null,
      strikeQuality: 1, stroke: "forehand", strokeSide: 1, driveSetup: null, runEffort: 0, runDistance: 0, runDirection: null, dashLife: 0, dashUsed: false, lunge: 0 });
  }

  syncScore() {
    this.ui["user-score"].textContent = this.user.score;
    this.ui["bot-score"].textContent = this.bot.score;
  }

  syncStamina() {
    for (const [key, actor] of [["user", this.user], ["bot", this.bot]]) {
      const value = Math.round(actor.stamina);
      const low = actor.stamina < 60;
      const warning = actor.stamina <= STAMINA_WARNING;
      const state = actor.stamina.toFixed(1) + ":" + low + ":" + warning;
      if (this.staminaUI[key] === state) continue;
      this.staminaUI[key] = state;
      const meter = this.ui[key + "-stamina"];
      if (!meter) continue;
      const factors = staminaFactors(actor);
      meter.setAttribute("style", "--stamina:" + actor.stamina.toFixed(1) + "%");
      meter.setAttribute("aria-valuenow", String(value));
      meter.setAttribute("aria-valuetext", value + " stamina, movement " + Math.round(factors.run * 100) +
        "%, shot power " + Math.round(factors.power * 100) + "%" + (warning ? ", low stamina" : ""));
      meter.dataset.low = String(low);
      meter.dataset.warning = String(warning);
      meter.title = (key === "user" ? "Nick — " : "Opponent — ") + "stamina " + value + "/100";
    }
  }

  updateStamina(dt) {
    for (const actor of [this.user, this.bot]) {
      actor.stamina = advanceStamina(actor.stamina, actor.runEffort, dt);
    }
    this.syncStamina();
  }

  syncShotControls() {
    const serve = !this.paused && this.phase === "serve" && this.server === this.user;
    this.ui.serve.hidden = !serve;
    for (const button of this.touchShots) {
      const type = button.dataset.shot;
      button.textContent = (serve && SERVE_LABELS[SERVE_SHOTS[type]]) || SHOT_LABELS[type];
      button.hidden = serve && !SERVE_SHOTS[type];
      button.disabled = !serve && (this.paused || this.phase !== "rally");
    }
  }

  showNotice(text, duration, tone = "info") {
    this.ui.notice.textContent = text;
    this.ui.notice.dataset.tone = tone;
    this.ui.notice.hidden = false;
    this.noticeUntil = this.elapsed + duration;
  }

  togglePause() {
    if (this.suspended || this.phase === "finished") return;
    this.paused = !this.paused;
    this.clearInput();
    this.ui.pause.classList.toggle("paused", this.paused);
    const label = this.paused ? "Resume" : "Pause";
    this.ui.pause.setAttribute("aria-label", label);
    this.ui.pause.title = label + " (Esc)";
    this.syncShotControls();
    if (this.paused) {
      this.showMenu("Paused", "Resume");
    } else {
      this.ui.menu.hidden = true;
      this.ui["menu-action"].blur();
    }
  }

  showMenu(title, label, detail = "") {
    this.ui["menu-title"].textContent = title;
    this.ui["menu-action"].textContent = label;
    this.ui["menu-detail"].textContent = detail;
    this.ui["menu-detail"].hidden = !detail;
    this.ui.menu.hidden = false;
    this.ui["menu-action"].focus({ preventScroll: true });
  }

  menuAction() {
    this.sound.start();
    if (this.paused) {
      this.togglePause();
    } else if (this.phase === "finished") {
      if (this.onMenuAction?.()) return;
      this.reset();
    }
  }

  serveUser(type) {
    if (this.suspended || this.paused || this.phase !== "serve" || this.server !== this.user) return;
    this.sound.start();
    this.serve(type);
  }

  pressShot(type, source) {
    if (this.suspended || this.paused || this.shotPress) return;
    if (this.phase === "serve" && SERVE_SHOTS[type]) {
      this.serveUser(SERVE_SHOTS[type]);
    } else if (this.phase === "rally") {
      this.sound.start();
      this.queuedShot = null;
      this.shotPress = { type, source, started: this.elapsed };
    }
  }

  chargePower() {
    if (!this.shotPress) return 0;
    return clamp((this.elapsed - this.shotPress.started - CHARGE_DELAY) / (FULL_CHARGE - CHARGE_DELAY), 0, 1);
  }

  releaseShot(source) {
    if (!this.shotPress || this.shotPress.source !== source) return;
    const { type } = this.shotPress;
    const power = this.chargePower();
    this.shotPress = null;
    if (this.phase !== "rally" || this.ball.receiver !== this.user) return;
    if (this.reachable()) {
      this.hitUser(type, power);
    } else {
      const untilBounce = this.ball.firstBounce.endTime - this.ball.time;
      const front = this.ball.floorBounces === 0 ? 1-smooth(.40,.50,this.user.z/Court.depth) : 0;
      const volleyBuffer = mix(VOLLEY_INPUT_BUFFER, FRONT_VOLLEY_INPUT_BUFFER, front);
      const buffer = Math.max(INPUT_BUFFER, Math.min(volleyBuffer, untilBounce));
      this.queuedShot = { type, power, until: this.elapsed + buffer };
    }
  }

  serve(type = "drive") {
    this.sweetChain = 0;
    const human = this.server === this.user;
    const lob = type === "lob";
    const servingX = this.servePlaces(this.server)[human ? 0 : 1];
    const fromRight = servingX > Court.span/2;
    const point = { x: servingX+(fromRight ? -.50 : .50), z: 10.4, y: 0.77 };
    const sideRun = human ? 1.15 : 1.32;
    const target = { x: fromRight ? -sideRun : Court.span+sideRun, z: lob ? 12.25 : 11.20, y: BOUNCE_HEIGHT };
    this.phase = "rally";
    this.ui.notice.hidden = true;
    this.syncShotControls();
    this.sendBall(this.server, point, {
      type, target, speed: lob ? 0.98 : human ? 1.42 : 1.18, wallHeight: lob ? 3.77 : 2.12,
    });
  }

  sendBall(actor, from, shot) {
    const { sweet, power = 0 } = shot;
    const receiver = actor === this.user ? this.bot : this.user;
    const frontVolley = this.ball?.receiver === actor && this.ball.frontHit &&
      this.ball.floorBounces === 0 && from.z <= Court.depth * FRONT_VOLLEY_DEPTH &&
      shot.type !== "drive" && shot.type !== "lob";
    this.ball = flight(from, { ...shot, speed: shot.speed * staminaFactors(actor).power,
      volleyPaceGain: frontVolley ? FRONT_VOLLEY_PACE_GAIN : 1,
      volleyDepthMetres: frontVolley && power >= .99 ? FULL_POWER_VOLLEY_DEPTH_METRES : 0 }, actor, receiver);
    this.botPlan = null;
    this.queuedShot = null;
    const firstLeg = this.ball.legs[0];
    actor.face = Math.abs(from.x - actor.x) > 0.16 ? Math.sign(from.x - actor.x) :
      Math.sign(firstLeg.to.x - actor.x) || actor.face;
    actor.swing = 0.27;
    actor.contact = from;
    actor.strikeQuality = shot.quality ?? 1;
    actor.strokeSide = Math.sign(from.x - actor.x) || actor.strokeSide;
    actor.stroke = actor.strokeSide < 0 ? "backhand" : "forehand";
    actor.driveSetup = shot.drive ?? null;
    const serve = shot.type === "drive" || shot.type === "lob";
    const effect = serve ? "serve" : power > 0 ? "power" : sweet ? "sweet" : "hit";
    this.impact(effect, from, firstLeg.to, power);
    this.sound.play(shot.type === "lob" ? "lob" : effect, power);
    if (actor === this.user) {
      const duration = mix(serve ? 0.14 : 0.11, 0.25, power);
      const strength = mix(serve ? 6.5 : 3.2, 13, power ** 1.3);
      this.shake = { duration, life: duration, strength };
    }
  }

  hitRadius(actor) {
    if (actor === this.bot) return BOT_REACH;
    if (this.ball?.floorBounces !== 0) return Court.playerReach;
    const height = this.playerVolleyHeight();
    const overhead = height > PLAYER_VOLLEY_HEIGHT+.0001 ?
      smooth(PLAYER_VOLLEY_HEIGHT,height,this.ball.position.y) : 0;
    return mix(Court.playerVolleyReach,.80,overhead);
  }

  playerVolleyHeight() {
    return mix(PLAYER_VOLLEY_HEIGHT,PLAYER_FRONT_VOLLEY_HEIGHT,
      1-smooth(.40,.50,this.user.z/Court.depth));
  }

  reachable(actor = this.user) {
    const ball = this.ball;
    if (this.phase !== "rally" || !ball || ball.receiver !== actor || !ball.frontHit) return false;
    const human = actor === this.user;
    const height = human ? (ball.floorBounces === 0 ? this.playerVolleyHeight() : 2.14) : BOT_REACH_HEIGHT;
    return ball.position.y <= height && Court.groundDistance(actor, ball.position) <= this.hitRadius(actor);
  }

  hitUser(type, power) {
    const from = this.ball.position;
    const quality = contactQuality(this.user, this.ball, this.hitRadius(this.user));
    const sweet = quality >= 0.83 && Court.groundDistance(this.user, from) <= 0.60 &&
      from.y >= 0.41 && from.y <= 1.48;
    const shot = playerShot(from, type, power, sweet, quality, this.user);
    this.sweetChain = shot.sweet ? this.sweetChain + 1 : 0;
    this.sendBall(this.user, from, shot);
  }

  hitBot() {
    this.humanReceives += 1;
    const contact = contactQuality(this.bot, this.ball, BOT_REACH);
    const quality = clamp(contact + (this.botTuning?.control ?? 0)*smooth(.55,.85,contact), .20, 1);
    const setup = driveSetup(this.bot, this.ball.position, quality);
    const control = clamp((quality - 0.30) / 0.60, 0, 1);
    const balanced = quality >= (this.botTuning?.attack ?? .80) && this.bot.motion < .55;
    const frontCourt = this.ball.position.z < Court.depth*.35;
    const opponentDeep = this.user.z > Court.depth*.63;
    const opponentCrowdsLane = Math.abs(this.user.x-this.bot.x) < 1.8 && this.user.z < this.bot.z-1.5;
    let type = "straight";
    // Establish length first. Change direction only when the opponent leaves space.
    if (balanced && frontCourt && opponentDeep && this.ball.type !== "straight") type = "drop";
    else if (balanced && opponentCrowdsLane && setup.wallDistance > .60 && this.ball.quality < .70) type = "cross";
    const wallPrepared = setup.wallDistance < 1.80 && setup.alignment >= .48 && quality >= .62;
    const power = clamp((type === "drop" ? .40 : wallPrepared ? .22+.28*clamp((quality-.62)/.38,0,1) : .10+.20*control) +
      (this.botTuning?.power ?? 0)*smooth(.55,.85,contact), 0, 1);
    const shot = playerShot(this.ball.position, type, power, false, quality, this.bot);
    if (type === "straight" && quality < .62) {
      // Under pressure, lift a defensive length to earn recovery time instead of redirecting at random.
      shot.wallHeight = Math.max(3.05, shot.wallHeight);
      shot.speed *= .90;
    }
    this.sendBall(this.bot, this.ball.position, shot);
  }

  impact(kind, position, toward, power = 0) {
    const durations = { hit: 0.20, serve: 0.24, sweet: 0.35, wall: 0.18, power: 0.22 + 0.22 * power };
    const duration = durations[kind] ?? 0.16;
    this.impacts.push({ kind, position, toward, power, duration, life: duration });
  }

  axis(negative, positive) {
    let low = false;
    let high = false;
    for (const direction of this.movement.values()) {
      low ||= direction === negative;
      high ||= direction === positive;
    }
    return Number(high) - Number(low);
  }

  move(actor, vx, vz, dt, maxTravel = Infinity) {
    const requested = Math.hypot(vx, vz);
    const direction = requested > .01 ? { x: vx/requested, z: vz/requested } : null;
    const continuing = direction && actor.runDirection &&
      direction.x*actor.runDirection.x + direction.z*actor.runDirection.z >= .80;
    if (!continuing) {
      actor.runDistance = 0;
      actor.dashLife = 0;
      actor.dashUsed = false;
    }
    actor.runDirection = direction;
    actor.dashLife = Math.max(0, actor.dashLife-dt);
    const charging = actor === this.user && Boolean(this.shotPress);
    const depth = actor.z/Court.depth;
    const endApproach = !direction ? 0 : direction.z < -.55 ? 1-smooth(.20,.42,depth) :
      direction.z > .55 ? smooth(.58,.80,depth) : 0;
    const longRun = smooth(LONG_RUN_START,LONG_RUN_FULL,actor.runDistance);
    let gain = charging ? 1 : 1 + END_RUN_GAIN*longRun*endApproach;
    const ball = this.ball;
    if (!charging && direction && !actor.dashUsed && actor.runDistance >= 1.8 && endApproach > .35 &&
        ball?.receiver === actor && ball.frontHit && ball.floorBounces < 2) {
      const gap = Court.groundDistance(actor,ball.position);
      const dx = ball.position.x-actor.x, dz = ball.position.z-actor.z;
      const toward = (dx*direction.x+dz*direction.z)/(Math.hypot(dx,dz)||1);
      if (gap > .65 && gap < 2.4 && toward > .80) {
        actor.dashLife = FINAL_STRIDE_DURATION;
        actor.dashUsed = true;
      }
    }
    if (charging) actor.dashLife = 0;
    actor.lunge = actor.dashLife > 0 ? Math.sin(Math.PI*(1-actor.dashLife/FINAL_STRIDE_DURATION)) : 0;
    gain = Math.max(gain,1+FINAL_STRIDE_GAIN*actor.lunge);
    gain = Math.min(gain,maxTravel/(requested*dt || 1));
    const nx = clamp(actor.x + vx*gain*dt, .60, Court.span-.60);
    const nz = clamp(actor.z + vz*gain*dt, 1.3, Court.depth-.55);
    const travel = Math.hypot(nx-actor.x,nz-actor.z);
    actor.runDistance += Court.groundDistance(actor,{x:nx,z:nz});
    if (travel < .00001) {
      actor.runDistance = 0;
      actor.dashLife = 0;
      actor.lunge = 0;
      actor.dashUsed = false;
    }
    // Accelerated travel remains full running effort. Fatigue and charge slowdown still apply first.
    const availableSpeed = (actor === this.user ? PLAYER_SPEED : BOT_SPEED)*staminaFactors(actor).run;
    actor.runEffort = clamp(travel/(dt*availableSpeed),0,1);
    actor.motion = mix(actor.motion,Math.min(1,travel/(dt*5)),Math.min(1,dt*14));
    actor.stride += travel*2.8;
    if (Math.abs(nx-actor.x) > .018 && actor.swing <= 0) actor.face = Math.sign(nx-actor.x);
    actor.x = nx;
    actor.z = nz;
  }

  moveUser(dt) {
    const x = this.axis("left", "right");
    const z = this.axis("up", "down");
    const speed = PLAYER_SPEED * staminaFactors(this.user).run *
      (1 - 0.48 * Math.sqrt(this.chargePower())) / (Math.hypot(x, z) || 1);
    this.move(this.user, x * speed, z * speed, dt);
  }

  moveBot(dt) {
    const ball = this.ball;
    const receiving = ball.receiver === this.bot;
    const shortBall = ball.type === "drop" || ball.type === "boost";
    const shortRead = shortBall ? (this.botTuning?.shortRead ?? 1) : 1;
    const shortPace = shortBall && receiving ? (this.botTuning?.shortPace ?? 1) : 1;
    // Consecutive good shots leave the bot less time to regain its balance.
    const reaction = ((this.botTuning?.reaction ?? 0) + (this.botTuning?.reactionScale ?? 1)*
      (ball.sweet ? 0.33 + Math.min(0.12, (this.sweetChain - 1) * 0.03) : 0.25))*shortRead;
    const dropRead = ball.type === "drop" ? 0.04*shortRead : 0;
    // Read the boast's change of direction at the side wall, with a cap for long approaches.
    const bankRead = ball.type === "boost" && ball.legs[0].surface === "side" ?
      Math.min(0.26, ball.legs[0].endTime + 0.07)*shortRead : 0;
    if (receiving && ball.time < Math.max(reaction + dropRead, bankRead)) {
      this.move(this.bot, 0, 0, dt);
      return;
    }
    let earliest = Infinity;
    let target = { x: 6.1, z: 8.5 };
    // Cover the front when the visible opponent advances there; never inspect their shot input.
    if (!receiving && this.botTuning?.frontCover && this.user.z < Court.depth*.40) {
      const threat = 1-smooth(.35, .55, this.user.z/Court.depth);
      target = { x: mix(6.1, this.user.x, .25*threat), z: 8.5-this.botTuning.frontCover*threat };
    }
    if (receiving) {
      if (!this.botPlan || this.botPlan.ball !== ball) {
        this.botPlan = { ball, tactic: botReceivingTactic(ball, (this.botTuning?.shortPace ?? 1) > 1), until: -Infinity };
      }
      earliest = this.botPlan.tactic.earliest;
      if (this.elapsed >= this.botPlan.until) {
        this.botPlan.until = this.elapsed + (this.botTuning?.readInterval ?? BOT_READ_INTERVAL);
        this.botPlan.target = interceptionTarget(ball, { ...this.bot, pace: (this.botTuning?.pace ?? 1)*shortPace }, earliest);
      }
      target = this.botPlan.target;
    }
    const gap = distance(this.bot, target);
    const speed = Math.min((receiving ? BOT_SPEED*shortPace : BOT_RECOVERY_SPEED*(this.botTuning?.recovery ?? 1)) * (this.botTuning?.pace ?? 1) *
      staminaFactors(this.bot).run, gap / dt);
    if (gap > 0.025) {
      this.move(this.bot, (target.x - this.bot.x) * speed / gap, (target.z - this.bot.z) * speed / gap, dt, gap);
    } else {
      this.move(this.bot, 0, 0, dt);
    }
    if (receiving && ball.time >= earliest && this.reachable(this.bot)) {
      const quality = contactQuality(this.bot, ball, BOT_REACH);
      const setup = driveSetup(this.bot, ball.position, quality);
      const prepared = setup.wallDistance > 1.80 || setup.alignment >= .48;
      const lengthVolley = ball.floorBounces === 0 && ["straight", "cross", "return"].includes(ball.type);
      const balancedVolley = !lengthVolley || (quality >= .82 && prepared && this.bot.motion < .80 &&
        ball.position.y <= 1.75 && Court.groundDistance(this.bot, ball.position) <= .60);
      if (balancedVolley && ((quality >= .72 && prepared) || ball.time > ball.firstBounce.endTime + .06 ||
          ball.endTime - ball.time < .20)) {
        this.hitBot();
      }
    }
  }

  advanceBall(dt) {
    const ball = this.ball;
    ball.time += dt;
    ball.position = sample(ball, ball.time);
    const trailTime = (ball.power > 0 ? mix(0.072, 0.17, ball.power) : ball.sweet ? 0.08 : 0.055) *
      (ball.type === "drop" && ball.frontHit ? mix(1, 0.24, ball.dropPreparation) : 1);
    const trailSamples = ball.power > 0 ? 8 : 3;
    const trailTimes = Array.from({ length: trailSamples }, (_, i) =>
      Math.max(0, ball.time - i / (trailSamples - 1) * trailTime));
    const tailTime = trailTimes.at(-1);
    for (const leg of ball.legs) {
      if (leg.endTime > tailTime && leg.endTime < ball.time) trailTimes.push(leg.endTime);
    }
    ball.trail = trailTimes.sort((a, b) => b - a).map((time) => sample(ball, time));

    while (ball.leg < ball.legs.length && ball.time >= ball.legs[ball.leg].endTime) {
      const leg = ball.legs[ball.leg++];
      if (leg.surface === "floor") {
        ball.floorBounces += 1;
        this.impact("floor", leg.to, { ...leg.to, y: 1 });
        this.sound.play("floor");
      } else {
        if (leg.surface === "front") ball.frontHit = true;
        this.impact("wall", leg.to, ball.legs[ball.leg].to, ball.power * 0.65);
        this.sound.play("wall");
      }
    }
    if (ball.floorBounces === 2) this.award(ball.sender);
  }

  award(winner) {
    for (const actor of [this.user, this.bot]) {
      actor.stamina = Math.min(STAMINA_MAX, actor.stamina + STAMINA_POINT_RECOVERY);
    }
    this.syncStamina();
    const human = winner === this.user;
    winner.score += 1;
    const finalPoint = winner.score === WIN_SCORE;
    this.syncScore();
    const scoreElement = this.ui[human ? "user-score" : "bot-score"];
    scoreElement.animate([
      { transform: "scale(1)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" },
    ], { duration: 360, easing: "ease-out" });
    this.phase = "point";
    this.shotPress = null;
    this.queuedShot = null;
    this.syncShotControls();
    this.server = winner;
    this.pointEnds = this.elapsed + (finalPoint ? 1.02 : 0.82);
    this.pointPositions = [this.user, this.bot].map(({ x, z }) => ({ x, z }));
    const duration = human && finalPoint ? 0.93 : 0.72;
    this.pointEffect = { human, finalPoint, position: { x: winner.x, z: winner.z }, duration, life: duration };
    for (const actor of [this.user,this.bot]) {
      actor.motion = 0; actor.runDistance = 0; actor.runDirection = null;
      actor.dashLife = 0; actor.dashUsed = false; actor.lunge = 0;
    }
    this.user.swing = 0;
    this.bot.swing = 0;
    winner.celebrate = 0.72;
    this.ball = null;
    if (!human) {
      this.showNotice("Two bounces", 0.80);
      this.sound.play("lost-point");
    } else {
      this.sound.play("point");
    }
  }

  update(dt) {
    if (this.suspended || this.paused || this.phase === "finished" || document.hidden) return;
    this.elapsed += dt;
    for (const actor of [this.user, this.bot]) {
      actor.runEffort = 0;
      actor.swing = Math.max(0, actor.swing - dt);
      actor.celebrate = Math.max(0, actor.celebrate - dt);
    }
    this.impacts = this.impacts.filter((impact) => (impact.life -= dt) > 0);
    if (this.pointEffect && (this.pointEffect.life -= dt) <= 0) this.pointEffect = null;
    if (this.shake && (this.shake.life -= dt) <= 0) this.shake = null;
    if (!this.ui.notice.hidden && this.elapsed > this.noticeUntil) this.ui.notice.hidden = true;

    if (this.phase === "serve" && this.server === this.bot && this.elapsed >= this.serveAt) {
      this.serve();
    } else if (this.phase === "rally") {
      this.moveUser(dt);
      this.advanceBall(dt);
      if (this.phase === "rally") {
        this.moveBot(dt);
        const queued = this.queuedShot;
        if (queued && this.reachable()) {
          this.hitUser(queued.type, queued.power);
        } else if (queued && this.elapsed >= queued.until) {
          this.user.swing = 0.21;
          this.user.contact = null;
          this.sound.play("miss");
          this.queuedShot = null;
        }
      }
    } else if (this.phase === "point") {
      this.advancePoint();
    }
    if (this.phase !== "finished") this.updateStamina(dt);
  }

  advancePoint() {
    const remaining = this.pointEnds - this.elapsed;
    if (this.server.score < WIN_SCORE) {
      if (remaining <= 0) {
        this.prepareServe(this.server);
      } else if (remaining < 0.30) {
        const progress = 1 - remaining / 0.30;
        const eased = progress * progress * (3 - 2 * progress);
        const places = this.servePlaces(this.server);
        [this.user, this.bot].forEach((actor, i) => {
          const start = this.pointPositions[i];
          actor.x = mix(start.x, places[i], eased);
          actor.z = mix(start.z, 10.4, eased);
        });
      }
    } else if (remaining <= 0) {
      this.phase = "finished";
      this.ui.pause.disabled = true;
      const human = this.server === this.user;
      if (human) this.sound.play("win");
      this.ui.menu.dataset.winner = human ? "player" : "computer";
      this.showMenu(human ? "You win!" : "Match lost", "Play again", `${this.user.score} : ${this.bot.score}`);
      this.onMatchEnd?.(human);
    }
  }

  frame = (now) => {
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    if (!this.suspended && !this.paused && this.phase !== "finished" && !document.hidden) {
      this.remainder += dt;
      while (this.remainder >= STEP) {
        this.update(STEP);
        this.remainder -= STEP;
      }
      this.sound.update(this.phase === "rally");
    }
    this.draw(this);
    requestAnimationFrame(this.frame);
  };
}

const game = new SquashGame();
