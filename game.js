"use strict";

const WIN_SCORE = 7;
const STEP = 1 / 120;
const PLAYER_SPEED = 7.865;
const BOT_SPEED = 5.20;
const BOT_RECOVERY_SPEED = 2.85;
const BOT_REACH = 0.90;
const BOT_READ_INTERVAL = 0.20;
const BOT_REACH_HEIGHT = 2.12;
const BOUNCE_HEIGHT = 0.055;
const INPUT_BUFFER = 0.14;
const VOLLEY_INPUT_BUFFER = 0.21;
const PLAYER_VOLLEY_HEIGHT = 2.45;
const CHARGE_DELAY = 0.12;
const FULL_CHARGE = 0.86;
const LOW_CROSS_POWER = 0.60;
const STAMINA_MAX = 100;
const STAMINA_POINT_RECOVERY = 5;
const MOUSE_SERVES = { 0: "drive", 2: "lob" };
const SHOT_KEYS = { KeyJ: "straight", KeyK: "cross", KeyL: "drop", Semicolon: "boost" };
const SERVE_SHOTS = { straight: "drive", cross: "lob" };
const SHOT_LABELS = { straight: "直线", cross: "斜线", drop: "小球", boost: "BOAST" };
const SERVE_LABELS = { drive: "平抽", lob: "高球" };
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
  const fatigue = 1 - smooth(10, 40, clamp(actor.stamina ?? STAMINA_MAX, 0, STAMINA_MAX));
  return { run: 1 - .08 * fatigue, power: 1 - .10 * fatigue };
}

function advanceStamina(stamina, effort, dt) {
  // Integrate dS/dt = 3 - .018S - 6u^1.6(.5 + .005S) without frame-rate drift.
  const load = clamp(effort, 0, 1) ** 1.6;
  const rate = .018 + .030 * load;
  const equilibrium = (3 - 3 * load) / rate;
  return clamp(equilibrium + (stamina - equilibrium) * Math.exp(-rate * dt), 0, STAMINA_MAX);
}

function player() {
  return {
    x: 0, z: 0, score: 0, face: 1, stride: 0, swing: 0, motion: 0,
    celebrate: 0, contact: null, strikeQuality: 1, stroke: "forehand", strokeSide: 1, driveSetup: null,
    stamina: STAMINA_MAX, runEffort: 0,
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
  const { type, target, speed, wallHeight, sweet = false, power = 0, quality = 1,
    flatness = 0, dropControl = 1, dropPreparation = 0, boastControl = 0 } = shot;
  const short = type === "drop";
  const lob = type === "lob";
  const bank = type === "boost";
  const lowCross = type === "cross" && power >= LOW_CROSS_POWER && quality >= 0.62;
  const dropBite = power * mix(0.30, 1, dropControl);
  const delicateTouch = dropPreparation * dropControl;
  const deep = type === "drive" || lob || (type === "cross" && !lowCross && quality >= 0.64);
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
  const returnLift = lob ? 0.37 : short ? mix(0.04, 0.012, dropBite) : bank ? 0.015 : mix(0.10, 0.015, flatness);
  const landing = appendArc(legs, wall, target, back, returnLift, "floor");
  const firstBounce = legs.at(-1);
  const drift = (landing.x - firstBounce.from.x) / (landing.z - firstBounce.from.z);
  // Measure the drop's entire ground run in metres, including sideways travel.
  const dropRun = mix(1.08, 0.38, dropControl) * mix(1, 0.30, dropBite) * mix(1, 0.25, delicateTouch);
  const bankRun = mix(1.45, .16, boastControl);
  const touchDepth = (short ? dropRun : bankRun) / Math.hypot(drift * Court.dimensions.width / Court.span,
    Court.dimensions.length / Court.depth);
  const nextDepth = deep ? Court.depth + (lob ? 1.35 : 1.10) :
    Math.min(Court.depth - 0.40, landing.z + (short || bank ? touchDepth : mix(3.45, 2.30, flatness)));
  const tangentX = landing.x + drift * (nextDepth - landing.z);
  const nextX = shot.secondX ?? (short || bank ? tangentX : deep ? clamp(tangentX, 0.30, Court.span - 0.30) :
    clamp(landing.x + (landing.x - wall.x) * 0.25, 0.26, Court.span - 0.26));
  // The short bounce keeps its horizontal heading and uses a shallow arc.
  const reboundLift = short ? mix(0.24, 0.10, dropControl) * mix(1, 0.30, dropBite) *
    mix(1, 0.15, delicateTouch) :
    lowCross ? mix(0.46, 0.16, flatness) : bank ? mix(0.22, 0.025, boastControl) : mix(0.83, 0.19, flatness);
  appendArc(legs, landing, { x: nextX, z: nextDepth, y: BOUNCE_HEIGHT }, skip, reboundLift, "floor");
  retimeFlight(legs, type, speed);
  return {
    sender, receiver, sweet, power, quality, flatness, type, legs, dropPreparation, boastControl, drive: shot.drive ?? null,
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
  // Charge sets the drive trajectory. A weaker contact keeps more clearance above the tin.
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
      shot.wallHeight = mix(2.28 + 0.65 * (1 - control), tin + 0.35 + 0.48 * (1 - control), flatness) -
        advantage * (.08 + .04 * power);
      shot.drive = setup;
      break;
    }
    case "cross": {
      const low = power >= LOW_CROSS_POWER && quality >= 0.62;
      target.x = far(low ? 0.86 : -1.25);
      target.z = low ? mix(10.5, 9.6, flatness) : mix(8.4, mix(11.5, 11.1, power), control);
      if (low) shot.secondX = far(-0.80);
      shot.wallHeight = mix(2.38 + 0.55 * (1 - control), tin + 0.32 + 0.48 * (1 - control), flatness);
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
      target.z = mix(mix(6.5, 4.65, power), 2.15, touch);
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

function interceptionTarget(ball, bot, earliest) {
  const runningSpeed = BOT_SPEED * staminaFactors(bot).run;
  const last = ball.endTime - STEP;
  const first = Math.min(last, Math.max(ball.time, earliest));
  const intervals = Math.max(1, Math.ceil((last - first) / 0.05));
  let closest = receivingPosition(ball.firstBounce.to);
  let smallestShortfall = Infinity;
  for (let i = 0; i <= intervals; i += 1) {
    const time = mix(first, last, i / intervals);
    const point = sample(ball, time);
    if (point.y > BOT_REACH_HEIGHT) continue;
    const stance = receivingPosition(point);
    const gap = Court.groundDistance(bot, stance);
    const comfortableReach = .20;
    const travel = gap > comfortableReach ? distance(bot, stance) * (1 - comfortableReach / gap) : 0;
    const shortfall = travel - runningSpeed * Math.max(0, time - ball.time);
    if (shortfall <= 0) return stance;
    if (shortfall < smallestShortfall) {
      closest = stance;
      smallestShortfall = shortfall;
    }
  }
  return closest;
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
      if (event.altKey || event.ctrlKey || event.metaKey) return;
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
        event.preventDefault();
        this.ui["menu-action"].focus();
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
      const label = muted ? "开启声音" : "静音";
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
      if (!serve || this.paused || this.phase !== "serve" || this.server !== this.user ||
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
  }

  reset() {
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
    this.setActor(this.user, places[0], 10.4, 1);
    this.setActor(this.bot, places[1], 10.4, -1);
    this.syncShotControls();
    if (server === this.bot) this.showNotice("电脑发球", 0.84);
  }

  servePlaces(server) {
    return server === this.user ? [2.45, 8.6] : [3.65, 9.6];
  }

  setActor(actor, x, z, face) {
    Object.assign(actor, { x, z, face, stride: 0, motion: 0, swing: 0, celebrate: 0, contact: null,
      strikeQuality: 1, stroke: "forehand", strokeSide: 1, driveSetup: null, runEffort: 0 });
  }

  syncScore() {
    this.ui["user-score"].textContent = this.user.score;
    this.ui["bot-score"].textContent = this.bot.score;
  }

  syncStamina() {
    for (const [key, actor] of [["user", this.user], ["bot", this.bot]]) {
      const value = Math.round(actor.stamina);
      const low = actor.stamina < 40;
      const state = value + ":" + low;
      if (this.staminaUI[key] === state) continue;
      this.staminaUI[key] = state;
      const meter = this.ui[key + "-stamina"];
      if (!meter) continue;
      const factors = staminaFactors(actor);
      meter.setAttribute("style", "--stamina:" + actor.stamina.toFixed(1) + "%");
      meter.setAttribute("aria-valuenow", String(value));
      meter.setAttribute("aria-valuetext", value + "点体力，跑速" + Math.round(factors.run * 100) +
        "%，击球力量" + Math.round(factors.power * 100) + "%");
      meter.dataset.low = String(low);
      meter.title = (key === "user" ? "你的" : "电脑的") + "体力 " + value + "/100";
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
    if (this.phase === "finished") return;
    this.paused = !this.paused;
    this.clearInput();
    this.ui.pause.classList.toggle("paused", this.paused);
    const label = this.paused ? "继续" : "暂停";
    this.ui.pause.setAttribute("aria-label", label);
    this.ui.pause.title = label + "（Esc）";
    this.syncShotControls();
    if (this.paused) {
      this.showMenu("已暂停", "继续");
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
      this.reset();
    }
  }

  serveUser(type) {
    if (this.paused || this.phase !== "serve" || this.server !== this.user) return;
    this.sound.start();
    this.serve(type);
  }

  pressShot(type, source) {
    if (this.paused || this.shotPress) return;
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
      const buffer = Math.max(INPUT_BUFFER, Math.min(VOLLEY_INPUT_BUFFER, untilBounce));
      this.queuedShot = { type, power, until: this.elapsed + buffer };
    }
  }

  serve(type = "drive") {
    this.sweetChain = 0;
    const human = this.server === this.user;
    const lob = type === "lob";
    const point = { x: human ? 2.95 : 9.1, z: 10.4, y: 0.77 };
    const target = { x: human ? Court.span + 1.15 : -1.32, z: lob ? 12.25 : 11.20, y: BOUNCE_HEIGHT };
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
    this.ball = flight(from, { ...shot, speed: shot.speed * staminaFactors(actor).power }, actor, receiver);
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
    return this.ball?.floorBounces === 0 ? Court.playerVolleyReach : Court.playerReach;
  }

  reachable(actor = this.user) {
    const ball = this.ball;
    if (this.phase !== "rally" || !ball || ball.receiver !== actor || !ball.frontHit) return false;
    const human = actor === this.user;
    const height = human ? (ball.floorBounces === 0 ? PLAYER_VOLLEY_HEIGHT : 2.14) : BOT_REACH_HEIGHT;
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
    const quality = contactQuality(this.bot, this.ball, BOT_REACH);
    const setup = driveSetup(this.bot, this.ball.position, quality);
    // Good wall-side contact sustains the length exchange. A loose ball opens the court.
    if (setup.wallDistance < 1.80 && setup.alignment >= .48 && quality >= .62) {
      const power = .22 + .28 * clamp((quality - .62) / .38, 0, 1);
      this.sendBall(this.bot, this.ball.position,
        playerShot(this.ball.position, "straight", power, false, quality, this.bot));
      return;
    }
    const control = clamp((quality - 0.30) / 0.60, 0, 1);
    const lane = this.user.x > 6 ? -1 : 1;
    const shift = this.humanReceives === 1 ? 1.4 : 2.7 + Math.min(this.humanReceives * 0.18, 1.45);
    const target = {
      x: mix(6, clamp(this.user.x + lane * shift, 2.3, 9.7), control),
      z: mix(6.0, this.humanReceives < 3 ? 8.9 : (this.humanReceives % 3 === 0 ? 11.4 : 8.7), control),
      y: BOUNCE_HEIGHT,
    };
    this.sendBall(this.bot, this.ball.position, {
      type: "return", target, quality,
      speed: (this.humanReceives === 1 ? 0.90 : 1.04) * mix(0.74, 1, control),
      wallHeight: mix(3.10, 2.47, control),
    });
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

  move(actor, vx, vz, dt) {
    const nx = clamp(actor.x + vx * dt, 0.60, Court.span - 0.60);
    const nz = clamp(actor.z + vz * dt, 1.3, Court.depth - 0.55);
    const travel = Math.hypot(nx - actor.x, nz - actor.z);
    const availableSpeed = (actor === this.user ? PLAYER_SPEED : BOT_SPEED) * staminaFactors(actor).run;
    actor.runEffort = clamp(travel / (dt * availableSpeed), 0, 1);
    actor.motion = mix(actor.motion, Math.min(1, travel / (dt * 5)), Math.min(1, dt * 14));
    actor.stride += travel * 2.8;
    if (Math.abs(nx - actor.x) > 0.018 && actor.swing <= 0) actor.face = Math.sign(nx - actor.x);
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
    // Consecutive good shots leave the bot less time to regain its balance.
    const reaction = ball.sweet ? 0.33 + Math.min(0.12, (this.sweetChain - 1) * 0.03) : 0.25;
    const dropRead = ball.type === "drop" ? 0.04 : 0;
    // Read the boast's change of direction at the side wall, with a cap for long approaches.
    const bankRead = ball.type === "boost" && ball.legs[0].surface === "side" ?
      Math.min(0.26, ball.legs[0].endTime + 0.07) : 0;
    if (receiving && ball.time < Math.max(reaction + dropRead, bankRead)) {
      this.move(this.bot, 0, 0, dt);
      return;
    }
    const serve = ball.type === "drive" || ball.type === "lob";
    const earliest = serve ? ball.legs.find((leg) => leg.surface === "back").endTime :
      Math.max(ball.frontTime, ball.firstBounce.endTime - 0.27);
    let target = { x: 6.1, z: 8.5 };
    if (receiving) {
      if (!this.botPlan || this.botPlan.ball !== ball || this.elapsed >= this.botPlan.until) {
        this.botPlan = { ball, until: this.elapsed + BOT_READ_INTERVAL,
          target: interceptionTarget(ball, this.bot, earliest) };
      }
      target = this.botPlan.target;
    }
    const gap = distance(this.bot, target);
    const speed = Math.min((receiving ? BOT_SPEED : BOT_RECOVERY_SPEED) *
      staminaFactors(this.bot).run, gap / dt);
    if (gap > 0.025) {
      this.move(this.bot, (target.x - this.bot.x) * speed / gap, (target.z - this.bot.z) * speed / gap, dt);
    } else {
      this.move(this.bot, 0, 0, dt);
    }
    if (receiving && ball.time >= earliest && this.reachable(this.bot)) {
      const quality = contactQuality(this.bot, ball, BOT_REACH);
      const setup = driveSetup(this.bot, ball.position, quality);
      const prepared = setup.wallDistance > 1.80 || setup.alignment >= .48;
      if ((quality >= .72 && prepared) || ball.time > ball.firstBounce.endTime + .06 ||
          ball.endTime - ball.time < .20) {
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
    this.user.motion = 0;
    this.bot.motion = 0;
    this.user.swing = 0;
    this.bot.swing = 0;
    winner.celebrate = 0.72;
    this.ball = null;
    if (!human) {
      this.showNotice("球落地两次", 0.80);
      this.sound.play("lost-point");
    } else {
      this.sound.play("point");
    }
  }

  update(dt) {
    if (this.paused || this.phase === "finished" || document.hidden) return;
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
      this.showMenu(human ? "你赢了！" : "这局电脑赢了", "再来一局", `${this.user.score} : ${this.bot.score}`);
    }
  }

  frame = (now) => {
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    if (!this.paused && this.phase !== "finished" && !document.hidden) {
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
