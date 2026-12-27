/**
 * 3D Smooth-Minimum SDF Cat Cursor rig, spring-driven pose animator, and mouse follower.
 * Ported directly from `brocketdesign/cat-cursor` (`Rig.cs`, `Pose.cs`, `Follower.cs`).
 *
 * Internal coordinate space:
 * - Rig space: x forward, y left, z up.
 * - Canvas space: 240 x 220 units, ground origin at (120, 58), y UP.
 * - Follower space: screen pixels with y UP (`yUp = screenH - screenY`).
 */

import { hexToRgbNorm, type Style3D } from "./catStyles";

export const CANVAS_W = 240;
export const CANVAS_H = 220;
export const ORIGIN_X = 120;
export const ORIGIN_Y = 58;
export const MAX_PRIMS = 100;

const CAM_S = 0.42;
const CAM_C = 0.9075;
const PI = Math.PI;

export const enum Act {
  idle = 0,
  walk,
  run,
  sit,
  loading,
  sleep,
  wake,
  leftPaw,
  rightPaw,
  bothPaws,
  drag,
  fall,
  purr,
  stretch,
  meow,
  roll,
  play,
}

export const enum EyeMode {
  open = 0,
  happy = 1,
  closed = 2,
  dizzy = 3,
}

const ANIMAL_ID: Record<Style3D["animal"], number> = {
  cat: 0,
  fox: 1,
  bunny: 2,
  bear: 3,
  dog: 4,
  chibidog: 5,
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const clamp01 = (x: number) => clamp(x, 0, 1);
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const frac = (x: number) => x - Math.floor(x);
const wrapAngle = (a: number) => {
  let x = a % (2 * PI);
  if (x > PI) x -= 2 * PI;
  if (x < -PI) x += 2 * PI;
  return x;
};
const rnd = (a: number, b: number) => a + (b - a) * Math.random();

function actDuration(a: Act): number | null {
  switch (a) {
    case Act.leftPaw:
    case Act.rightPaw:
      return 0.42;
    case Act.bothPaws:
      return 0.5;
    case Act.fall:
      return 2.6;
    case Act.purr:
      return 2.0;
    case Act.stretch:
      return 1.3;
    case Act.wake:
      return 0.9;
    case Act.meow:
      return 1.1;
    default:
      return null;
  }
}

interface V3 {
  x: number;
  y: number;
  z: number;
}
const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mul3 = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const mix3 = (a: V3, b: V3, t: number): V3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const unit3 = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1e-5;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

// ---------------------------------------------------------------- Pose array (46 floats)
const P_LEN = 46;
const enum P {
  hipX = 0, hipY, hipZ,
  chestX, chestY, chestZ,
  headX, headY, headZ,
  flX, flY, flZ,
  frX, frY, frZ,
  hlX, hlY, hlZ,
  hrX, hrY, hrZ,
  tbX, tbY, tbZ,
  headYaw, headPitch, headRoll,
  earBack,
  tailUp, tailCurl, tailSide, tailSideCurl,
  rollX, rollY, lift,
  hipR, chestR,
  eyeOpen, mouth, tuck, squash, tailWave,
}

function makeRestPose(): Float32Array {
  const p = new Float32Array(P_LEN);
  p[P.hipX] = -17; p[P.hipY] = 0; p[P.hipZ] = 33;
  p[P.chestX] = 11; p[P.chestY] = 0; p[P.chestZ] = 34;
  p[P.headX] = 23; p[P.headY] = 0; p[P.headZ] = 58;
  p[P.flX] = 13; p[P.flY] = 7; p[P.flZ] = 5;
  p[P.frX] = 13; p[P.frY] = -7; p[P.frZ] = 5;
  p[P.hlX] = -20; p[P.hlY] = 7.5; p[P.hlZ] = 5;
  p[P.hrX] = -20; p[P.hrY] = -7.5; p[P.hrZ] = 5;
  p[P.tbX] = -11; p[P.tbY] = 0; p[P.tbZ] = 7;
  p[P.headPitch] = 0.24;
  p[P.tailUp] = 0.98;
  p[P.tailCurl] = 0.135;
  p[P.hipR] = 14.5;
  p[P.chestR] = 13.5;
  p[P.eyeOpen] = 1;
  p[P.tailWave] = 0.1;
  return p;
}

const POSE_SPEED = (() => {
  const s = new Float32Array(P_LEN);
  s.fill(1);
  s[P.headX] = s[P.headY] = s[P.headZ] = 0.82;
  for (let i = P.flX; i <= P.hrZ; i++) s[i] = 1.5;
  s[P.headYaw] = 0.8; s[P.headPitch] = 0.8; s[P.headRoll] = 0.7;
  s[P.earBack] = 0.95;
  s[P.tailUp] = 0.55; s[P.tailCurl] = 0.42; s[P.tailSide] = 0.5; s[P.tailSideCurl] = 0.4;
  s[P.rollX] = 0.8; s[P.rollY] = 0.8;
  s[P.eyeOpen] = 2; s[P.mouth] = 1.4; s[P.tuck] = 1.2; s[P.squash] = 0.9; s[P.tailWave] = 0.6;
  return s;
})();

const POSE_CALM = (() => {
  const c = new Float32Array(P_LEN);
  c.fill(1);
  for (let i = P.hipX; i <= P.chestZ; i++) c[i] = 0.68;
  c[P.headX] = c[P.headY] = c[P.headZ] = 0.55;
  c[P.headYaw] = 0.6; c[P.headPitch] = 0.5; c[P.headRoll] = 0.5;
  c[P.earBack] = 0.35;
  c[P.tailUp] = 0.75; c[P.tailCurl] = 0.7; c[P.tailSide] = 0.5; c[P.tailSideCurl] = 0.55;
  c[P.rollX] = 0.8; c[P.lift] = 0.8;
  c[P.hipR] = 0.6; c[P.chestR] = 0.6;
  c[P.mouth] = 0.7; c[P.squash] = 0.34;
  return c;
})();

function springPose(x: Float32Array, v: Float32Array, goal: Float32Array, rate: number, dt: number) {
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  for (let i = 0; i < P_LEN; i++) {
    const w = rate * POSE_SPEED[i];
    const ww = w * w * h;
    const damp = 1 + 2 * POSE_CALM[i] * w * h;
    const gi = goal[i];
    let xi = x[i];
    let vi = v[i];
    for (let n = 0; n < steps; n++) {
      vi = (vi + ww * (gi - xi)) / damp;
      xi += vi * h;
    }
    x[i] = xi;
    v[i] = vi;
  }
}

const REST = makeRestPose();

function getV3(p: Float32Array, idx: number): V3 {
  return { x: p[idx], y: p[idx + 1], z: p[idx + 2] };
}
function setV3(p: Float32Array, idx: number, val: V3) {
  p[idx] = val.x;
  p[idx + 1] = val.y;
  p[idx + 2] = val.z;
}
function addToV3(p: Float32Array, idx: number, val: V3) {
  p[idx] += val.x;
  p[idx + 1] += val.y;
  p[idx + 2] += val.z;
}

// ---------------------------------------------------------------- Yarn Toy (in cat space)
export function yarnAt(t: number): { p: V3; turn: number } {
  const c = t / 0.75;
  const n = Math.floor(c);
  const side = n % 2 === 0 ? 1 : -1;
  const q = frac(c);
  const high = n % 5 === 4;
  const e = 1 - (1 - q) * (1 - q);
  const p = v3(42, side * 12 * (1 - 2 * e), 8.5 + (high ? 34 : 4) * 4 * q * (1 - q));
  return { p, turn: -p.y / 8.5 };
}

// ---------------------------------------------------------------- Animator
export class CatAnimator {
  act: Act = Act.idle;
  t = 0;
  time = 0;
  pose = makeRestPose();
  private motion = new Float32Array(P_LEN);
  private goal = makeRestPose();
  turnRate = 0;
  push = 0;
  heading = -2.3;
  phase = 0;
  gait = 1.3;
  held = false;
  rollAngle = 0;
  rollSpeed = 5;
  loudness = 0.7;
  toyTime = 0;
  toyShow = 0;
  private blinkAt = 2;
  private twitchAt = 3;

  get finished(): boolean {
    const d = actDuration(this.act);
    return d !== null && this.t >= d;
  }

  get eyes(): EyeMode {
    switch (this.act) {
      case Act.sleep:
        return this.t > 0.8 ? EyeMode.closed : EyeMode.open;
      case Act.purr:
      case Act.meow:
        return EyeMode.happy;
      case Act.fall:
        return EyeMode.dizzy;
      case Act.wake:
        return this.t < 0.55 ? EyeMode.closed : EyeMode.open;
      case Act.stretch:
        return this.t > 0.35 && this.t < 0.95 ? EyeMode.closed : EyeMode.open;
      default:
        return EyeMode.open;
    }
  }

  get spin(): number {
    if (this.act === Act.purr) return smooth(this.t / 2) * 2 * PI;
    if (this.act === Act.fall) return smooth(this.t / 0.8) * 4 * PI;
    return 0;
  }

  private get viewSide(): number {
    return Math.cos(this.heading) <= 0 ? 1 : -1;
  }

  play(a: Act, restart = false) {
    if (a === this.act && !restart) return;
    const act = this.act;
    if ((act === Act.run && (a === Act.idle || a === Act.walk)) || act === Act.roll) {
      this.motion[P.squash] -= 2.6;
    } else if (act === Act.run) {
      this.motion[P.squash] -= 1.6;
    } else if (a === Act.sit || a === Act.sleep) {
      this.motion[P.squash] -= 1.4;
    } else if (a === Act.meow || a === Act.purr) {
      this.motion[P.squash] += 1.8;
    } else if (a === Act.bothPaws) {
      this.motion[P.squash] += 2.4;
    } else if (a === Act.stretch || a === Act.wake) {
      this.motion[P.squash] += 1.0;
    }
    this.act = a;
    this.t = 0;
    if (a === Act.roll) this.rollAngle = 0;
  }

  step(dt: number) {
    this.time += dt;
    if (
      this.held &&
      (this.act === Act.leftPaw || this.act === Act.rightPaw || this.act === Act.bothPaws) &&
      this.t > 0.16
    ) {
      this.t = 0.16;
    } else {
      this.t += dt;
    }
    const d = actDuration(this.act);
    if (d !== null && this.t > d) this.t = d;

    if (this.act === Act.play) this.toyTime = this.t;
    this.toyShow +=
      ((this.act === Act.play ? 1 : 0) - this.toyShow) *
      (1 - Math.exp(-(this.act === Act.play ? 9 : 16) * dt));

    this.phase = frac(this.phase + this.gait * dt);
    if (this.act === Act.roll) this.rollAngle += this.rollSpeed * dt;
    if (this.time > this.blinkAt + 0.16) this.blinkAt = this.time + rnd(1.8, 4.5);
    if (this.time > this.twitchAt + 0.25) this.twitchAt = this.time + rnd(2.5, 6);

    let rate = 19;
    switch (this.act) {
      case Act.leftPaw:
      case Act.rightPaw:
      case Act.bothPaws:
        rate = 46;
        break;
      case Act.walk:
      case Act.run:
      case Act.drag:
      case Act.roll:
        rate = 34;
        break;
      case Act.sleep:
      case Act.sit:
      case Act.loading:
        rate = 11;
        break;
      case Act.play:
        rate = 24;
        break;
    }

    if (this.act !== Act.roll && Math.abs(this.pose[P.rollY]) > PI) {
      this.pose[P.rollY] = wrapAngle(this.pose[P.rollY]);
      this.motion[P.rollY] = 0;
    }

    this.buildTarget(this.goal);
    springPose(this.pose, this.motion, this.goal, rate, Math.min(dt, 0.05));

    if (this.act === Act.roll) {
      this.pose[P.rollY] = this.goal[P.rollY];
      this.motion[P.rollY] = 0;
    }
    this.pose[P.squash] = clamp(this.pose[P.squash], -0.22, 0.2);
    this.pose[P.eyeOpen] = clamp01(this.pose[P.eyeOpen]);
    this.pose[P.mouth] = Math.max(0, this.pose[P.mouth]);
    this.pose[P.tuck] = clamp01(this.pose[P.tuck]);
    this.pose[P.earBack] = clamp(this.pose[P.earBack], -0.15, 1);
    if (this.act !== Act.roll) {
      this.pose[P.tailUp] = Math.max(-0.35, this.pose[P.tailUp]);
      this.pose[P.tailCurl] = Math.max(-0.12, this.pose[P.tailCurl]);
    }
  }

  private foot(p: number, amp: number, lift: number): V3 {
    const f = frac(p);
    if (f < 0.55) {
      return v3(amp * (1 - (2 * f) / 0.55), 0, 0);
    }
    const q = (f - 0.55) / 0.45;
    return v3(amp * (-1 + 2 * smooth(q)), 0, lift * Math.sin(PI * q));
  }

  private walk(p: Float32Array) {
    const a = 11;
    const w = this.phase * 2 * PI;
    addToV3(p, P.flX, this.foot(this.phase, a, 8));
    addToV3(p, P.hrX, this.foot(this.phase + 0.08, a, 7));
    addToV3(p, P.frX, this.foot(this.phase + 0.5, a, 8));
    addToV3(p, P.hlX, this.foot(this.phase + 0.58, a, 7));
    const bob = Math.sin(w * 2) * 1.6;
    p[P.hipZ] += bob;
    p[P.chestZ] -= bob * 0.6;
    p[P.headZ] -= bob * 0.5;
    p[P.headX] += Math.sin(w * 2 + 0.6) * 0.9;
    p[P.hipY] = Math.sin(w) * 1.2;
    p[P.chestY] = -Math.sin(w) * 1.0;
    p[P.tailUp] = 0.95 + Math.sin(w * 2) * 0.07;
    p[P.tailSide] = Math.sin(w) * 0.32;
    p[P.tailCurl] = 0.15;
    p[P.tailWave] = 0.14;
    p[P.squash] = Math.sin(w * 2 + 0.5) * 0.022;
    p[P.headRoll] = Math.sin(w) * 0.045;
  }

  private run(p: Float32Array) {
    const w = this.phase * 2 * PI;
    const s = Math.sin(w);
    const c = Math.cos(w);
    setV3(p, P.hipX, v3(-18 - s * 4, 0, 29 + c * 4));
    setV3(p, P.chestX, v3(12 + s * 4, 0, 30 - c * 3));
    setV3(p, P.headX, v3(27 + s * 3, 0, 50 - c * 2.5));
    p[P.lift] = Math.max(0, s) * 7;
    setV3(p, P.flX, v3(14 + s * 20, 6, 5 + Math.max(0, c) * 9));
    setV3(p, P.frX, v3(14 + Math.sin(w - 0.5) * 20, -6, 5 + Math.max(0, Math.cos(w - 0.5)) * 9));
    setV3(p, P.hlX, v3(-17 - s * 19, 6.5, 5 + Math.max(0, -c) * 7));
    setV3(p, P.hrX, v3(-17 - Math.sin(w - 0.4) * 19, -6.5, 5 + Math.max(0, -Math.cos(w - 0.4)) * 7));
    p[P.squash] = s * 0.05;
    p[P.tailUp] = 0.6 + c * 0.2;
    p[P.tailCurl] = 0.07 + s * 0.05;
    p[P.tailWave] = 0.16;
    p[P.earBack] = 0.35;
    p[P.hipR] = 13.5;
    p[P.chestR] = 12.5;
  }

  private sit(p: Float32Array) {
    const b = Math.sin(this.time * 2.1);
    setV3(p, P.hipX, v3(-8, 0, 17));
    setV3(p, P.chestX, v3(4, 0, 38 + b * 0.5));
    setV3(p, P.headX, v3(9, 0, 63 + b * 0.8));
    p[P.hipR] = 18.5 + b * 0.2;
    p[P.chestR] = 14.5;
    setV3(p, P.flX, v3(12, 5, 5));
    setV3(p, P.frX, v3(12, -5, 5));
    setV3(p, P.hlX, v3(5, 11, 5));
    setV3(p, P.hrX, v3(5, -11, 5));
    setV3(p, P.tbX, v3(-13, 0, -10));
    p[P.tailUp] = -0.1;
    p[P.tailCurl] = 0.07 + Math.max(0, Math.sin(this.time * 1.3)) * 0.09;
    p[P.tailSide] = 0.85 + Math.sin(this.time * 0.9) * 0.12;
    p[P.tailSideCurl] = 0.25 + Math.sin(this.time * 0.9 - 0.8) * 0.07;
    p[P.tailWave] = 0;
  }

  private loaf(p: Float32Array) {
    const b = Math.sin(this.time * 1.6);
    setV3(p, P.hipX, v3(-12, 0, 15 + b * 0.5));
    setV3(p, P.chestX, v3(6, 0, 14));
    setV3(p, P.headX, v3(17, 3, 20 + b * 0.5));
    p[P.hipR] = 16 + b * 0.5;
    p[P.chestR] = 14;
    setV3(p, P.flX, v3(14, 7, 5));
    setV3(p, P.frX, v3(14, -7, 5));
    setV3(p, P.hlX, v3(-6, 11, 5));
    setV3(p, P.hrX, v3(-6, -11, 5));
    p[P.headPitch] = 0.1;
    p[P.headRoll] = 0.13;
    setV3(p, P.tbX, v3(-13, 0, -9));
    p[P.tailUp] = 0;
    p[P.tailCurl] = 0;
    p[P.tailSide] = 1;
    p[P.tailSideCurl] = 0.42;
    p[P.tailWave] = 0;
  }

  private bow(p: Float32Array) {
    setV3(p, P.hipX, v3(-14, 0, 37));
    setV3(p, P.chestX, v3(15, 0, 19));
    setV3(p, P.headX, v3(24, 0, 34));
    p[P.headPitch] = 0.2;
    setV3(p, P.flX, v3(35, 6, 5));
    setV3(p, P.frX, v3(35, -6, 5));
    p[P.tailUp] = 1.2;
    p[P.tailCurl] = 0.1;
  }

  private buildTarget(p: Float32Array) {
    p.set(REST);
    const t = this.t;
    const time = this.time;
    const breathe = Math.sin(time * 2.4);

    switch (this.act) {
      case Act.idle:
      case Act.purr:
      case Act.meow:
      case Act.leftPaw:
      case Act.rightPaw:
      case Act.bothPaws:
        p[P.headZ] += breathe * 0.7;
        p[P.chestZ] += breathe * 0.4;
        p[P.tailUp] += Math.sin(time * 1.7) * 0.14;
        p[P.tailCurl] += Math.sin(time * 1.7 - 0.9) * 0.1;
        p[P.tailSide] = Math.sin(time * 1.1) * 0.3;
        break;
      case Act.walk:
        this.walk(p);
        break;
      case Act.run:
        this.run(p);
        break;
      case Act.sit:
        this.sit(p);
        break;
      case Act.play: {
        const y = yarnAt(t).p.y;
        const z = yarnAt(t).p.z;
        const c = t / 0.75;
        const n = Math.floor(c);
        const a = n % 2 === 0 ? 1 : -1;
        const q = frac(c);
        const high = n % 5 === 4;
        setV3(p, P.tbX, v3(-13, 0, -4));
        p[P.tailUp] = 0.35;
        p[P.tailCurl] = 0.1;
        p[P.tailSide] = Math.sin(t * 5) * 0.6;
        p[P.tailSideCurl] = Math.sin(t * 5 - 0.9) * 0.12;
        setV3(p, P.hipX, v3(-11, 0, 18));
        setV3(p, P.chestX, v3(6, 0, 30));
        setV3(p, P.headX, v3(17, y * 0.3, 50 + (high ? (z - 8) * 0.3 : 0)));
        p[P.hipR] = 18;
        p[P.chestR] = 14;
        p[P.headPitch] = -0.22 + (high ? (z - 8) * 0.022 : 0);
        p[P.headYaw] = y * 0.035;
        p[P.headRoll] = -y * 0.008;
        setV3(p, P.flX, v3(19, 7, 5));
        setV3(p, P.frX, v3(19, -7, 5));
        setV3(p, P.hlX, v3(-1, 11, 5));
        setV3(p, P.hrX, v3(-1, -11, 5));
        const hit = v3(36, a * (12 - 10 * Math.min(1, q / 0.25)), 11);
        const wait = v3(30, -a * 13, 7 + 11 * smooth((q - 0.45) / 0.3));
        if (q < 0.35) setV3(p, a > 0 ? P.flX : P.frX, hit);
        if (q > 0.45) setV3(p, a > 0 ? P.frX : P.flX, wait);
        break;
      }
      case Act.loading:
        this.sit(p);
        p[P.headRoll] = Math.sin(time * 2.6) * 0.2;
        p[P.headY] = -Math.sin(time * 2.6) * 2.5;
        break;
      case Act.sleep:
        if (t < 0.45) this.sit(p);
        else this.loaf(p);
        break;
      case Act.wake:
        if (t < 0.12) this.loaf(p);
        else if (t < 0.65) this.bow(p);
        break;
      case Act.stretch:
        if (t < 1.1) {
          this.bow(p);
          p[P.tailUp] += Math.sin(time * 6) * 0.1;
        }
        break;
      case Act.drag: {
        this.walk(p);
        const hl = getV3(p, P.hlX);
        const hr = getV3(p, P.hrX);
        this.bow(p);
        setV3(p, P.hlX, hl);
        setV3(p, P.hrX, hr);
        setV3(p, P.hipX, v3(-13, 0, 35));
        setV3(p, P.chestX, v3(15, 0, 24));
        setV3(p, P.headX, v3(25, 0, 41));
        setV3(p, P.flX, v3(32, 5, 7));
        setV3(p, P.frX, v3(32, -5, 7));
        break;
      }
      case Act.roll:
        setV3(p, P.hipX, v3(-6, 0, 21));
        setV3(p, P.chestX, v3(6, 0, 23));
        setV3(p, P.headX, v3(9, 0, 27));
        p[P.hipR] = 18.5;
        p[P.chestR] = 18;
        setV3(p, P.flX, v3(12, 5, 11));
        setV3(p, P.frX, v3(12, -5, 11));
        setV3(p, P.hlX, v3(3, 7, 7));
        setV3(p, P.hrX, v3(3, -7, 7));
        p[P.headPitch] = -0.7;
        p[P.earBack] = 0.8;
        p[P.tuck] = 1;
        setV3(p, P.tbX, v3(-13, 0, -4));
        p[P.tailUp] = -1.2;
        p[P.tailCurl] = 0.62;
        p[P.tailWave] = 0;
        p[P.rollY] = this.rollAngle;
        break;
      case Act.fall:
        p[P.tailUp] = 0.5;
        if (t < 0.8) {
          this.run(p);
          p[P.headZ] += 4;
        } else if (t < 2.15) {
          const k = Math.sin(time * 9) * 1.5;
          p[P.rollX] = PI * 0.9;
          p[P.lift] = 2;
          setV3(p, P.hipX, v3(-16, 0, 33));
          setV3(p, P.chestX, v3(12, 0, 34));
          setV3(p, P.headX, v3(34, 0, 37));
          p[P.headPitch] = -0.85;
          p[P.headYaw] = 0.35 * this.viewSide;
          setV3(p, P.flX, v3(14 + k, 8, 1));
          setV3(p, P.frX, v3(10 - k, -8, 1));
          setV3(p, P.hlX, v3(-20 - k, 8, 1));
          setV3(p, P.hrX, v3(-16 + k, -8, 1));
          p[P.tailUp] = 0;
          p[P.tailCurl] = 0.02;
        } else {
          this.loaf(p);
          p[P.headZ] += 8;
        }
        break;
    }

    // Overlay reactions
    if (this.act === Act.leftPaw || this.act === Act.rightPaw || this.act === Act.bothPaws) {
      const both = this.act === Act.bothPaws;
      const hit = 0.07;
      if (t < hit) {
        p[P.squash] = 0.07;
        if (both) {
          p[P.lift] = 9;
          setV3(p, P.flX, v3(29, 6, 26));
          setV3(p, P.frX, v3(29, -6, 26));
          p[P.chestZ] += 6;
          p[P.headZ] += 5;
        } else {
          p[P.chestZ] += 4;
          p[P.headX] -= 2;
          p[P.headZ] += 4;
          if (this.act === Act.leftPaw) setV3(p, P.flX, v3(25, 7, 32));
          else setV3(p, P.frX, v3(25, -7, 32));
        }
      } else if (t < 0.3) {
        setV3(p, P.chestX, v3(16, 0, 26));
        setV3(p, P.headX, v3(28, 0, 45));
        p[P.headPitch] = 0.05;
        if (both || this.act === Act.leftPaw) setV3(p, P.flX, v3(32, 4, 5));
        if (both || this.act === Act.rightPaw) setV3(p, P.frX, v3(32, -4, 5));
        p[P.tailUp] = 1.5;
        p[P.squash] = both ? -0.12 : -0.07;
      }
    } else if (this.act === Act.meow) {
      const k = smooth(t / 0.12) * (1 - smooth((t - 0.8) / 0.25));
      p[P.squash] = 0.07 * k;
      p[P.headPitch] = 0.24 + 0.3 * k;
      p[P.headZ] += 3 * k;
      p[P.mouth] = k;
      p[P.earBack] = 0.35 * k;
    } else if (this.act === Act.purr) {
      p[P.headY] = Math.sin(time * 40) * 0.5;
      p[P.hipY] = -Math.sin(time * 40) * 0.5;
      p[P.headPitch] = 0.22;
      addToV3(p, P.flX, this.foot(this.phase, 3, 4));
      addToV3(p, P.hrX, this.foot(this.phase, 3, 4));
      addToV3(p, P.frX, this.foot(this.phase + 0.5, 3, 4));
      addToV3(p, P.hlX, this.foot(this.phase + 0.5, 3, 4));
    }

    // Face viewer when resting
    const look = wrapAngle(-PI / 2 - this.heading);
    if (this.act === Act.sit || this.act === Act.loading || this.act === Act.sleep) {
      p[P.headYaw] = clamp(look, -0.5, 0.5);
      p[P.tailSide] *= this.viewSide;
      p[P.tailSideCurl] *= this.viewSide;
    } else if (this.act === Act.idle) {
      p[P.headYaw] = clamp(look, -0.25, 0.25);
    }

    if (this.act === Act.idle || this.act === Act.walk || this.act === Act.run) {
      const lean = this.push * 6;
      const bend = clamp(this.turnRate * 0.09, -1, 1);
      p[P.chestX] -= lean * 0.4;
      p[P.headX] -= lean;
      p[P.headZ] -= Math.abs(lean) * 0.3;
      p[P.hipZ] -= Math.max(0, -lean) * 0.6;
      p[P.earBack] += Math.max(0, this.push) * 0.5;
      p[P.tailUp] -= this.push * 0.12;
      p[P.tailSide] -= bend * 0.8;
      p[P.tailSideCurl] -= bend * 0.05;
      p[P.headYaw] += bend * 0.35;
      p[P.headRoll] -= bend * 0.16;
      p[P.headY] += bend * 3;
      p[P.hipY] -= bend * 2;
    }

    if (
      this.act === Act.idle ||
      this.act === Act.sit ||
      this.act === Act.walk ||
      this.act === Act.loading ||
      this.act === Act.play
    ) {
      if (time > this.blinkAt) p[P.eyeOpen] = 0;
      if (time > this.twitchAt) p[P.earBack] += 0.3;
    }
  }
}

// ---------------------------------------------------------------- Rig Frame Builder
export interface RigOutput {
  primCount: number;
  /** Packed as 5 RGBA32F texels per primitive (stride = 20 floats). */
  prims: Float32Array;
  /** Uniform blocks matching shader uniforms. */
  headC: [number, number, number, number];
  headF: [number, number, number];
  headL: [number, number, number];
  headU: [number, number, number];
  fur: [number, number, number];
  fur2: [number, number, number];
  eye: [number, number, number];
  pupil: [number, number, number];
  outline: [number, number, number];
  lineC: [number, number, number];
  inner: [number, number, number];
  acc: [number, number, number];
  p1: [number, number, number, number];
  p2: [number, number, number, number];
  p3: [number, number, number, number];
  head2D: [number, number];
  earTopY: number;
  paw2D: [number, number];
  fl2D: [number, number];
  fr2D: [number, number];
}

export class RigBuilder {
  readonly prims = new Float32Array(MAX_PRIMS * 20);
  private count = 0;
  private ch = 1;
  private sh = 0;
  private cx = 1;
  private sx = 0;
  private cy = 1;
  private sy = 0;
  private rolling = false;
  private squash = 0;
  private lift = 0;

  private rot(v: V3): V3 {
    if (!this.rolling) return v;
    const ax = v.x * this.cy + v.z * this.sy;
    const az = -v.x * this.sy + v.z * this.cy;
    return {
      x: ax,
      y: v.y * this.cx - az * this.sx,
      z: v.y * this.sx + az * this.cx,
    };
  }

  private world(q: V3): V3 {
    const pivot = 23;
    const r = this.rot({ x: q.x, y: q.y, z: q.z - pivot });
    const sx = r.x * (1 - this.squash * 0.5);
    const sy = r.y * (1 - this.squash * 0.5);
    const sz = (r.z + pivot) * (1 + this.squash) + this.lift;
    return {
      x: sx * this.ch - sy * this.sh,
      y: sx * this.sh + sy * this.ch,
      z: sz,
    };
  }

  private viewDir(d: V3): V3 {
    const q = this.rot(d);
    const wx = q.x * this.ch - q.y * this.sh;
    const wy = q.x * this.sh + q.y * this.ch;
    return {
      x: wx,
      y: wy * CAM_S + q.z * CAM_C,
      z: -wy * CAM_C + q.z * CAM_S,
    };
  }

  private proj(w: V3): V3 {
    return {
      x: w.x + ORIGIN_X,
      y: w.y * CAM_S + w.z * CAM_C + ORIGIN_Y,
      z: -w.y * CAM_C + w.z * CAM_S,
    };
  }

  private ground(w: V3): [number, number] {
    return [w.x + w.z * 0.24 + ORIGIN_X, (w.y - w.z * 0.02) * CAM_S + ORIGIN_Y - 1];
  }

  private flat(p: V3): [number, number] {
    const q = this.proj(this.world(p));
    return [q.x, q.y];
  }

  private add(
    a: V3,
    ra: number,
    b: V3,
    rb: number,
    part: number,
    k: number,
    up: V3 = { x: 0, y: 0, z: 1 },
    t0 = 0,
    t1 = 1,
    side = 0
  ) {
    if (this.count >= MAX_PRIMS) return;
    const wa = this.world(a);
    const wb = this.world(b);
    const pa = this.proj(wa);
    const pb = this.proj(wb);
    const ga = this.ground(wa);
    const gb = this.ground(wb);
    const vu = this.viewDir(up);
    const off = this.count * 20;
    const d = this.prims;
    d[off] = pa.x; d[off + 1] = pa.y; d[off + 2] = pa.z; d[off + 3] = ra;
    d[off + 4] = pb.x; d[off + 5] = pb.y; d[off + 6] = pb.z; d[off + 7] = rb;
    d[off + 8] = ga[0]; d[off + 9] = ga[1]; d[off + 10] = gb[0]; d[off + 11] = gb[1];
    d[off + 12] = vu.x; d[off + 13] = vu.y; d[off + 14] = vu.z; d[off + 15] = k;
    d[off + 16] = part; d[off + 17] = t0; d[off + 18] = t1; d[off + 19] = side;
    this.count++;
  }

  private leg(root: V3, paw: V3, front: boolean) {
    const knee = add3(mix3(root, paw, 0.52), v3(front ? -2 : 4, 0, 0));
    const foot = add3(paw, v3(3.2, 0, 0));
    this.add(root, front ? 8 : 9.4, knee, 6.7, front ? 3 : 5, 6, undefined, 0, 0.5);
    this.add(knee, 6.7, paw, 6, front ? 4 : 6, 4, undefined, 0.5, 1);
    this.add(paw, 6.2, foot, 6, 7, 2);
  }

  build(
    pose: Float32Array,
    s: Style3D,
    heading: number,
    eyes: EyeMode,
    spinner: number,
    time: number,
    shadow = 1
  ): RigOutput {
    this.count = 0;
    this.ch = Math.cos(heading);
    this.sh = Math.sin(heading);
    const rx = pose[P.rollX];
    const ry = pose[P.rollY];
    this.cx = Math.cos(rx);
    this.sx = Math.sin(rx);
    this.cy = Math.cos(ry);
    this.sy = Math.sin(ry);
    this.rolling = Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01;
    this.squash = pose[P.squash];
    this.lift = pose[P.lift];

    const isChibiDog = s.animal === "chibidog";
    const dogStyle = s.dogStyle ?? 0;
    const isCorgi = isChibiDog && dogStyle === 1;

    const rawHip = getV3(pose, P.hipX);
    const rawChest = getV3(pose, P.chestX);
    const rawHead = getV3(pose, P.headX);
    const hip = isCorgi ? add3(rawHip, v3(0, 0, -4)) : rawHip;
    const chest = isCorgi ? add3(rawChest, v3(0, 0, -4)) : rawChest;
    const head = isCorgi ? add3(rawHead, v3(0, 0, -5)) : rawHead;
    const fl = getV3(pose, P.flX);
    const fr = getV3(pose, P.frX);
    const hl = getV3(pose, P.hlX);
    const hr = getV3(pose, P.hrX);
    const tailBase = getV3(pose, P.tbX);

    // Torso
    const axis = unit3(sub3(chest, hip));
    const dorsal = unit3(v3(-axis.z, 0, axis.x + 0.001));
    const hipR = pose[P.hipR] * s.chub;
    const chestR = pose[P.chestR] * s.chub;
    this.add(hip, hipR, chest, chestR, 0, 0, dorsal);

    // Head frame
    const cyaw = Math.cos(pose[P.headYaw]);
    const syaw = Math.sin(pose[P.headYaw]);
    const cp = Math.cos(pose[P.headPitch]);
    const sp = Math.sin(pose[P.headPitch]);
    const cr2 = Math.cos(pose[P.headRoll]);
    const sr = Math.sin(pose[P.headRoll]);
    const F = v3(cyaw * cp, syaw * cp, sp);
    const L0 = v3(-syaw, cyaw, 0);
    const U0 = cross3(F, L0);
    const L = add3(mul3(L0, cr2), mul3(U0, sr));
    const U = sub3(mul3(U0, cr2), mul3(L0, sr));
    const hs = s.head * 1.1;
    const H = (f: number, l: number, u: number): V3 =>
      add3(head, mul3(add3(add3(mul3(F, f), mul3(L, l)), mul3(U, u)), hs));

    const neckEnd = mix3(chest, head, 0.6);
    this.add(chest, chestR * 0.92, neckEnd, 13 * hs, 1, 9, dorsal);
    const R = isChibiDog ? 19.5 * hs : 19 * hs;
    const fox = s.animal === "fox";
    if (isChibiDog) {
      // Adorable wide round chibi head + puffy cheeks + short button muzzle
      this.add(H(-1, 0, 2), 18.5 * hs, H(2.5, 0, -2.5), 17.5 * hs, 2, 8, U);
      for (const side of [1, -1]) {
        this.add(
          H(1.5, side * 10.5, -5.5),
          11.5 * hs,
          H(3.5, side * 11.5, -6),
          10.5 * hs,
          2,
          7,
          U
        );
      }
      this.add(H(8.5, 0, -6.5), 8.2 * hs, H(12.2, 0, -7.2), 6.2 * hs, 12, 4, U);
    } else {
      this.add(H(-1.5, 0, 2), 18 * hs, H(3, 0, -3), 16 * hs, 2, 8, U);
      if (fox || s.animal === "dog") {
        this.add(H(8, 0, -6), 10 * hs, H(fox ? 23 : 19, 0, -7), (fox ? 3.2 : 7) * hs, 12, 5, U);
      }
      if (s.animal === "bear") {
        this.add(H(8, 0, -6), 9 * hs, H(15, 0, -6), 7 * hs, 12, 3, U);
      }
    }

    // Ears
    const eScale = s.ears;
    const back = pose[P.earBack];
    const tuck = pose[P.tuck];
    for (const side of [1, -1]) {
      if (isChibiDog) {
        if (dogStyle === 1) {
          // Big adorable rounded Corgi ears
          const mid = H(-3 - 3 * back, side * 15, 19 + 8 * eScale);
          const tip = H(-4 - 8 * back, side * 18.5, 17 + 19 * eScale * (1 - tuck * 0.45));
          this.add(H(-2, side * 10, 9), 11, mid, 8.5, 8, 5, F, 0, 0.5, side);
          this.add(mid, 8.5, tip, 5.2, 8, 5, F, 0.5, 1, side);
        } else if (dogStyle === 2) {
          // Plush rounded floppy Golden ears hugging the cheeks
          const mid = H(-1.5 - 4 * back, side * 18.5, 3);
          const tip = H(-1 - 7 * back, side * 18.5, -6.5);
          this.add(H(-1, side * 13.5, 10.5), 7.2, mid, 8.2, 8, 4, F, 0, 0.5, side);
          this.add(mid, 8.2, tip, 6.5, 8, 4, F, 0.5, 1, side);
        } else if (dogStyle === 3) {
          // Cute round teddy-panda ears
          this.add(H(-2, side * 12.5, 13.5), 8.2, H(-2.5 - 3 * back, side * 14.5, 18.5), 8.2, 8, 2.5, F, 0, 1, side);
        } else {
          // Perky upright rounded-triangular Shiba / Samoyed ears
          const mid = H(-3 - 3 * back, side * 12, 18 + 6 * eScale);
          const tip = H(-4 - 8 * back, side * 14, 15 + 16 * eScale * (1 - tuck * 0.45));
          this.add(H(-2, side * 9.5, 9), 10, mid, 7.2, 8, 5, F, 0, 0.5, side);
          this.add(mid, 7.2, tip, 3.8, 8, 5, F, 0.5, 1, side);
        }
      } else if (s.animal === "bunny") {
        const flop = 0.12 + back * 0.7;
        const mid = H(-3 - 18 * flop, side * 9, 12 + 22 * eScale);
        const tip = H(-4 - 46 * flop, side * (11 + 6 * flop), 10 + 46 * eScale * (1 - flop * 0.5));
        this.add(H(-1, side * 7, 11), 6, mid, 7.2, 8, 5, F, 0, 0.5, side);
        this.add(mid, 7.2, tip, 3.6, 8, 3, F, 0.5, 1, side);
      } else if (s.animal === "bear") {
        this.add(H(-2, side * 12, 12), 7 * eScale, H(-3 - 4 * back, side * 14, 17), 7 * eScale, 8, 2, F, 0, 1, side);
      } else if (s.animal === "dog") {
        this.add(H(-2, side * 13, 12), 6, H(-3 - 6 * back, side * 20, 6), 7.5 * eScale, 8, 3, F, 0, 0.5, side);
        this.add(H(-3 - 6 * back, side * 20, 6), 7.5 * eScale, H(-2 - 12 * back, side * 21, 6 - 15 * eScale), 6 * eScale, 8, 2, F, 0.5, 1, side);
      } else {
        const tall = (24 - 6 * back) * eScale * (1 - tuck * 0.55);
        const mid = H(-2.5 - 4 * back, side * (11 + 2 * back), 9 + tall * 0.5);
        const tip = H(-4 - 11 * back, side * (13 + 6 * back), 9 + tall);
        this.add(H(-2, side * 9, 7), 10.5, mid, 6.9, 8, 6, F, 0, 0.5, side);
        this.add(mid, 6.9, tip, 1.5 + tuck * 3, 8, 5, F, 0.5, 1, side);
      }
    }

    // 4 Legs (slightly stubbier for Corgi)
    if (isCorgi) {
      this.leg(add3(chest, v3(0, 6.5, -2)), v3(fl.x, fl.y, Math.max(4, fl.z * 0.8)), true);
      this.leg(add3(chest, v3(0, -6.5, -2)), v3(fr.x, fr.y, Math.max(4, fr.z * 0.8)), true);
      this.leg(add3(hip, v3(-1, 7.5, -2)), v3(hl.x, hl.y, Math.max(4, hl.z * 0.8)), false);
      this.leg(add3(hip, v3(-1, -7.5, -2)), v3(hr.x, hr.y, Math.max(4, hr.z * 0.8)), false);
    } else {
      this.leg(add3(chest, v3(0, 6, -3)), fl, true);
      this.leg(add3(chest, v3(0, -6, -3)), fr, true);
      this.leg(add3(hip, v3(-1, 7, -3)), hl, false);
      this.leg(add3(hip, v3(-1, -7, -3)), hr, false);
    }

    // Tail
    let tp = add3(hip, tailBase);
    let el = pose[P.tailUp];
    let sd = pose[P.tailSide];
    if (isChibiDog && (dogStyle === 1 || dogStyle === 3)) {
      // Adorable fluffy Corgi / Panda bobtail puff
      const n = add3(hip, v3(-hipR * 0.85, 0, 5));
      this.add(n, dogStyle === 3 ? 7.6 : 8.5, add3(n, v3(-4.2, 0, 3.2)), dogStyle === 3 ? 6.6 : 7.2, 9, 4);
    } else if (isChibiDog && dogStyle === 0) {
      // Curled fluffy donut tail (Shiba / Kuro Shiba / Samoyed)
      const n = 12;
      const seg = (48 * s.tail * (1 - tuck * 0.5)) / n;
      tp = add3(hip, v3(-hipR * 0.65, 0, 8));
      el = 1.15 + Math.max(-0.3, pose[P.tailUp] * 0.25);
      sd = pose[P.tailSide] * 0.45;
      for (let i = 0; i < n; i++) {
        const q = add3(
          tp,
          mul3(v3(-Math.cos(el) * Math.cos(sd), Math.cos(el) * Math.sin(sd), Math.sin(el)), seg)
        );
        if (!this.rolling) q.z = Math.max(q.z, 8);
        const t0 = i / n;
        const t1 = (i + 1) / n;
        const rad = (t: number) => 6.2 + 2.8 * Math.sin(PI * t);
        this.add(tp, rad(t0), q, rad(t1), 9, i === 0 ? 5 : 2.2, v3(-1, 0, 0), t0, t1);
        tp = q;
        const w = i / (n - 1);
        el += 0.36;
        sd += pose[P.tailWave] * Math.sin(time * 4.5 - w * 2.5) * 0.22;
      }
    } else if (s.animal === "bunny" || s.animal === "bear") {
      const n = add3(hip, v3(-hipR * 0.95, 0, 4));
      this.add(n, 7 * s.tail, add3(n, v3(-1, 0, 1)), 7 * s.tail, s.animal === "bunny" ? 11 : 9, 1);
    } else {
      const n = 18;
      const seg = (60 * s.tail * (1 - tuck * 0.55)) / n;
      const rad = (t: number) =>
        5.2 - 2.2 * t + (s.fluff - 1) * 4.2 * Math.sin(PI * Math.min(1, 0.12 + t * 0.86)) + (t === 0 ? 0.8 : 0);
      for (let i = 0; i < n; i++) {
        const q = add3(
          tp,
          mul3(v3(-Math.cos(el) * Math.cos(sd), Math.cos(el) * Math.sin(sd), Math.sin(el)), seg)
        );
        if (!this.rolling) q.z = Math.max(q.z, 4.5);
        const t0 = i / n;
        const t1 = (i + 1) / n;
        this.add(tp, rad(t0), q, rad(t1), 9, i === 0 ? 7 : 1.5, v3(-1, 0, 0), t0, t1);
        tp = q;
        const w = i / (n - 1);
        const share = (7 / n) * (0.55 + 0.9 * w);
        el += pose[P.tailCurl] * 1.16 * share;
        sd += (pose[P.tailSideCurl] + pose[P.tailWave] * Math.sin(time * 3.2 - w * 3.4)) * share;
      }
    }

    // Accessories
    if (s.accessory === "collar" || s.accessory === "bow") {
      const n = mix3(chest, head, 0.42);
      const f = unit3(sub3(head, chest));
      const fw = unit3(v3(f.z, 0, -f.x + 0.001));
      const r = 12.6 * Math.max(s.chub, hs);
      let prev = add3(n, mul3(fw, r * 0.9));
      for (let i = 1; i <= 10; i++) {
        const a = (i / 10) * 2 * PI;
        const q = add3(n, mul3(add3(mul3(fw, Math.cos(a) * 0.9), v3(0, Math.sin(a), 0)), r));
        this.add(prev, 2.6, q, 2.6, 10, 0);
        prev = q;
      }
      const c = sub3(add3(n, mul3(fw, r + 2.5)), f);
      if (s.accessory === "collar") {
        this.add(sub3(c, mul3(f, 2.5)), 4, sub3(c, mul3(f, 3)), 4, 11, 0);
      } else {
        for (const y of [1, -1]) {
          this.add(add3(c, v3(0, y, 0)), 1.6, add3(add3(c, v3(0, y * 8.5, 0)), mul3(f, 0.5)), 5, 10, 0);
        }
        this.add(add3(c, mul3(fw, 2)), 2.6, add3(c, mul3(fw, 2)), 2.5, 11, 0);
      }
    }

    const hc = this.proj(this.world(H(1.2, 0, 0)));
    const vf = this.viewDir(F);
    const vl = this.viewDir(L);
    const vu = this.viewDir(U);
    const fur = hexToRgbNorm(s.fur);
    const lum = fur[0] * 0.3 + fur[1] * 0.59 + fur[2] * 0.11;
    const lc = (x: number) => (lum < 0.25 ? x + (1 - x) * 0.26 : x * 0.72);
    const pawMid = add3(mix3(fl, fr, clamp01((fr.x - fl.x) / 12 + 0.5)), v3(5, 0, -4));

    const dogFlag = isChibiDog ? (s.eyebrows ? 1 : 0) + dogStyle * 2 + 1 : 0;

    return {
      primCount: this.count,
      prims: this.prims,
      headC: [hc.x, hc.y, hc.z, R],
      headF: [vf.x, vf.y, vf.z],
      headL: [vl.x, vl.y, vl.z],
      headU: [vu.x, vu.y, vu.z],
      fur,
      fur2: hexToRgbNorm(s.fur2),
      eye: hexToRgbNorm(s.eye),
      pupil: hexToRgbNorm(s.pupil),
      outline: hexToRgbNorm(s.outline),
      lineC: [lc(fur[0]), lc(fur[1]), lc(fur[2])],
      inner: hexToRgbNorm(s.inner),
      acc: hexToRgbNorm(s.accessoryColor),
      p1: [s.pattern, 3.4 * s.outlineWidth, eyes, pose[P.eyeOpen]],
      p2: [pose[P.mouth], spinner, s.nose ? 1 : 0, s.eyeSize],
      p3: [0.17 * shadow, s.pupilSize, ANIMAL_ID[s.animal], dogFlag],
      head2D: [hc.x, hc.y],
      earTopY: Math.max(this.flat(H(-4, 13, 38))[1], this.flat(H(-4, -13, 38))[1]),
      paw2D: this.flat(pawMid),
      fl2D: this.flat(add3(fl, v3(5, 0, -3))),
      fr2D: this.flat(add3(fr, v3(5, 0, -3))),
    };
  }
}

// ---------------------------------------------------------------- Follower (Mouse State Machine)
export interface MouseSample {
  /** Screen pixel coords (y DOWN — converted internally to y UP). */
  x: number;
  y: number;
  left: boolean;
  right: boolean;
  middle: boolean;
  busy: boolean;
  screenW: number;
  screenH: number;
  leftClicks: number;
  rightClicks: number;
  middleClicks: number;
  scroll: number;
  inUi: boolean;
}

export interface BouncingYarn {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  age: number;
  grabbed: boolean;
  tailAngle: number;
  trail: { x: number; y: number }[];
}

export interface DragYarn {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  alpha: number;
  tailAngle: number;
  active: boolean;
  releaseAge: number;
  trail: { x: number; y: number }[];
}

export class PetFollower {
  readonly anim = new CatAnimator();
  /** Feet position in screen pixels (y DOWN). */
  x = 640;
  y = 420;
  vx = 0;
  vy = 0;
  scale = 1.0;
  mode: "follow" | "roam" | "sleep" = "follow";
  screenW = 1280;
  screenH = 720;

  /** Extra manual action hold timers (seconds). */
  private manualLoadT = 0;
  private manualRollT = 0;
  private scrollIdle = 9;
  private pendingScroll = 0;
  private pendingVolume: number | null = null;

  private lastPx: number | null = null;
  private lastPy: number | null = null;
  private trailX: number | null = null;
  private trailY: number | null = null;
  private downX: number | null = null;
  private downY: number | null = null;
  private prevLeft = false;
  private prevRight = false;
  private prevMiddle = false;

  private dragging = false;
  private velocity = 0;
  private idle = 0;
  private calm = 0;
  private playFrom = 11;
  private playFor = 14;
  private nextStretch = 14;
  private dirX = 0;
  private runX = 0;
  private runStart = 0;
  private clock = 0;
  private cooldown = 0;
  private wanted = -2.3;
  private reversals: { at: number; speed: number }[] = [];

  private roamX = 640;
  private roamY = 420;
  private roamWait = 0;

  private prevMouseX: number | null = null;
  private prevMouseY: number | null = null;
  private dragBatTimer = 0;

  ball: BouncingYarn | null = null;
  dragBall: DragYarn | null = null;

  constructor(w: number, h: number) {
    this.screenW = w;
    this.screenH = h;
    this.x = w * 0.52;
    this.y = h * 0.55;
    this.roamX = this.x;
    this.roamY = this.y;
  }

  resize(w: number, h: number) {
    this.screenW = w;
    this.screenH = h;
  }

  setMode(m: "follow" | "roam" | "sleep") {
    const changed = this.mode !== m;
    this.mode = m;
    if (changed) {
      this.manualLoadT = 0;
      this.manualRollT = 0;
    }
    if (m === "sleep") {
      this.anim.play(Act.sleep);
    } else if (this.anim.act === Act.sleep) {
      this.anim.play(Act.wake);
    }
    if (m === "roam" && changed) this.roamWait = 0;
  }

  wake() {
    this.idle = 0;
    this.calm = 0;
    this.manualLoadT = 0;
    this.lastPx = null;
    this.lastPy = null;
    this.prevMouseX = null;
    this.prevMouseY = null;
    if (this.mode !== "sleep" && this.anim.act === Act.sleep) {
      this.anim.play(Act.wake);
    }
  }

  triggerVolume(loudness: number) {
    this.pendingVolume = clamp(loudness, 0.2, 1.0);
  }

  triggerAction(name: string) {
    if (name === "meow") {
      this.anim.loudness = 0.8;
      this.anim.play(Act.meow, true);
    } else if (name === "purr") {
      this.anim.play(Act.purr, true);
    } else if (name === "stretch") {
      this.anim.play(Act.stretch, true);
    } else if (name === "dizzy" || name === "fall") {
      this.anim.heading = Math.cos(this.anim.heading) <= 0 ? -2.75 : -0.4;
      this.wanted = this.anim.heading;
      this.anim.play(Act.fall, true);
    } else if (name === "loading") {
      this.manualLoadT = 4.2;
      this.anim.play(Act.loading, true);
    } else if (name === "roll") {
      this.manualRollT = 1.25;
      this.anim.rollSpeed = 9;
      this.anim.play(Act.roll, true);
    } else if (name === "wave") {
      this.anim.play(Act.rightPaw, true);
    } else if (name === "both") {
      this.anim.play(Act.bothPaws, true);
    } else if (name === "play") {
      this.anim.play(Act.play, true);
      this.idle = 20;
      this.calm = 20;
    }
  }

  tossYarn() {
    const side = Math.random() > 0.5 ? 1 : -1;
    this.ball = {
      x: side > 0 ? 52 : this.screenW - 52,
      y: 120 + Math.random() * Math.max(120, this.screenH * 0.45),
      vx: -side * (360 + Math.random() * 220),
      vy: 120 + Math.random() * 190,
      spin: 0,
      age: 0,
      grabbed: false,
      tailAngle: side > 0 ? 2.8 : 0.25,
      trail: [],
    };
    if (this.mode === "sleep") this.setMode("follow");
    this.manualLoadT = 0;
  }

  step(dtRaw: number, m: MouseSample) {
    const dt = clamp(dtRaw, 0.001, 0.05);
    this.clock += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.manualLoadT = Math.max(0, this.manualLoadT - dt);
    this.manualRollT = Math.max(0, this.manualRollT - dt);
    this.dragBatTimer = Math.max(0, this.dragBatTimer - dt);

    const k = this.scale;
    const rawLeftClick = m.leftClicks > 0 || (m.left && !this.prevLeft);
    const rawRightClick = m.rightClicks > 0 || (m.right && !this.prevRight);
    const rawMidClick = m.middleClicks > 0 || (m.middle && !this.prevMiddle);
    this.prevLeft = m.left;
    this.prevRight = m.right;
    this.prevMiddle = m.middle;

    const leftClick = rawLeftClick && !m.inUi;
    const rightClick = rawRightClick && !m.inUi;
    const midClick = rawMidClick && !m.inUi;

    const curVx = this.prevMouseX !== null ? (m.x - this.prevMouseX) / dt : 0;
    const curVy = this.prevMouseY !== null ? (m.y - this.prevMouseY) / dt : 0;
    const cursorSpeed = Math.hypot(curVx, curVy);
    this.prevMouseX = m.x;
    this.prevMouseY = m.y;

    // Real global mouse wheel scroll -> spin roll!
    if (Math.abs(m.scroll) > 0.001) {
      this.idle = 0;
      this.calm = 0;
      this.scrollIdle = 0;
      this.pendingScroll += m.scroll;
      this.anim.rollSpeed = clamp(m.scroll * 3.0, -24, 24);
      this.anim.rollAngle += m.scroll * 0.55;
    } else if (this.anim.act === Act.roll && this.manualRollT <= 0) {
      this.anim.rollSpeed *= Math.exp(-5.5 * dt);
    }

    // Update interactive tossed yarn ball (grab, fling, swipe, right-click dismiss)
    if (this.ball) {
      const b = this.ball;
      b.age += dt;
      const distCursor = Math.hypot(b.x - m.x, b.y - m.y);
      if (rightClick && distCursor < 34 * k) {
        this.ball = null;
      } else {
        if (leftClick && distCursor < 36 * k) {
          b.grabbed = true;
          b.vx = 0;
          b.vy = 0;
        }
        if (b.grabbed) {
          if (m.left) {
            b.vx += (curVx - b.vx) * 0.38;
            b.vy += (curVy - b.vy) * 0.38;
            b.spin += (m.x - b.x) / Math.max(10, 15 * k);
            b.x = m.x;
            b.y = m.y;
            if (Math.hypot(curVx, curVy) > 25) {
              const targetTail = Math.atan2(-curVy, -curVx);
              b.tailAngle += wrapAngle(targetTail - b.tailAngle) * Math.min(1, dt * 10);
            }
          } else {
            b.grabbed = false;
            const s = Math.hypot(b.vx, b.vy);
            if (s > 1500) {
              b.vx *= 1500 / s;
              b.vy *= 1500 / s;
            }
          }
        } else {
          if (!m.left && distCursor < 24 * k && cursorSpeed > 380) {
            const n = Math.max(distCursor, 1);
            const push = Math.min(720, cursorSpeed * 0.45);
            b.vx = ((b.x - m.x) / n) * push * 0.4 + (curVx / cursorSpeed) * push;
            b.vy = ((b.y - m.y) / n) * push * 0.4 + (curVy / cursorSpeed) * push;
          }
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          const damp = Math.exp(-1.2 * dt);
          b.vx *= damp;
          b.vy *= damp;
          b.spin += (b.vx / 14) * dt;
          if (Math.hypot(b.vx, b.vy) > 40) {
            const targetTail = Math.atan2(-b.vy, -b.vx);
            b.tailAngle += wrapAngle(targetTail - b.tailAngle) * Math.min(1, dt * 8);
          }
        }
        if (b.x < 18) { b.x = 18; b.vx = Math.abs(b.vx) * 0.78; }
        if (b.x > this.screenW - 18) { b.x = this.screenW - 18; b.vx = -Math.abs(b.vx) * 0.78; }
        if (b.y < 18) { b.y = 18; b.vy = Math.abs(b.vy) * 0.78; }
        if (b.y > this.screenH - 68) { b.y = this.screenH - 68; b.vy = -Math.abs(b.vy) * 0.78; }
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 14) b.trail.shift();
        if (b.age > 35 && !b.grabbed) this.ball = null;
      }
    }

    // Track drag state early so Drag Yarn spawns cleanly on desktop drags
    if (leftClick) {
      this.downX = m.x;
      this.downY = this.screenH - m.y;
    }
    if (!m.left || m.inUi) {
      this.downX = null;
      this.downY = null;
      this.dragging = false;
    } else if (
      this.downX !== null &&
      this.downY !== null &&
      Math.hypot(m.x - this.downX, this.screenH - m.y - this.downY) > 10
    ) {
      this.dragging = true;
    }

    // Live Drag Yarn ball right under cursor while dragging on desktop
    if (!this.ball?.grabbed && this.dragging && !m.inUi && this.mode === "follow") {
      if (!this.dragBall) {
        this.dragBall = {
          x: m.x,
          y: m.y,
          vx: curVx * 0.5,
          vy: curVy * 0.5,
          spin: 0,
          alpha: 1,
          tailAngle: 0.25,
          active: true,
          releaseAge: 0,
          trail: [{ x: m.x, y: m.y }],
        };
      } else {
        const db = this.dragBall;
        db.vx += (curVx - db.vx) * 0.35;
        db.vy += (curVy - db.vy) * 0.35;
        db.spin += (m.x - db.x) / Math.max(10, 15 * k);
        db.x = m.x;
        db.y = m.y;
        db.active = true;
        db.alpha = 1;
        db.releaseAge = 0;
        if (Math.hypot(curVx, curVy) > 20) {
          const targetTail = Math.atan2(-curVy, -curVx);
          db.tailAngle += wrapAngle(targetTail - db.tailAngle) * Math.min(1, dt * 11);
        }
        db.trail.push({ x: db.x, y: db.y });
        if (db.trail.length > 16) db.trail.shift();
      }
    } else if (this.dragBall) {
      const db = this.dragBall;
      if (db.active) {
        db.active = false;
        db.releaseAge = 0;
        const s = Math.hypot(db.vx, db.vy);
        if (s > 1300) {
          db.vx *= 1300 / s;
          db.vy *= 1300 / s;
        }
      }
      db.releaseAge += dt;
      const flung = Math.hypot(db.vx, db.vy) > 90 || db.releaseAge < 0.05;
      db.x += db.vx * dt;
      db.y += db.vy * dt;
      const damp = Math.exp(-2.1 * dt);
      db.vx *= damp;
      db.vy *= damp;
      db.spin += (db.vx / 14) * dt;
      if (db.x < 18) { db.x = 18; db.vx = Math.abs(db.vx) * 0.72; }
      if (db.x > this.screenW - 18) { db.x = this.screenW - 18; db.vx = -Math.abs(db.vx) * 0.72; }
      if (db.y < 18) { db.y = 18; db.vy = Math.abs(db.vy) * 0.72; }
      if (db.y > this.screenH - 68) { db.y = this.screenH - 68; db.vy = -Math.abs(db.vy) * 0.72; }
      db.trail.push({ x: db.x, y: db.y });
      if (db.trail.length > 12) db.trail.shift();
      const maxAge = flung ? 1.8 : 0.35;
      const fadeStart = flung ? 1.25 : 0.05;
      if (db.releaseAge > fadeStart) {
        db.alpha = clamp01(1 - (db.releaseAge - fadeStart) / Math.max(0.1, maxAge - fadeStart));
      }
      if (db.releaseAge >= maxAge || db.alpha <= 0.01) {
        this.dragBall = null;
      }
    }

    // Target in screen pixels (follow yarn ball -> drag yarn -> cursor -> roam)
    let tgtScreenX = m.x;
    let tgtScreenY = m.y;
    if (this.ball && this.mode !== "sleep") {
      tgtScreenX = this.ball.x;
      tgtScreenY = this.ball.y + 8;
    } else if (this.dragBall && this.mode !== "sleep") {
      tgtScreenX = this.dragBall.x;
      tgtScreenY = this.dragBall.y + 6;
    } else if (this.mode === "roam") {
      if (this.roamWait > 0) {
        this.roamWait -= dt;
      } else if (Math.hypot(this.roamX - this.x, this.roamY - this.y) < 28) {
        this.roamWait = 2.0 + Math.random() * 3.5;
        this.roamX = 110 + Math.random() * Math.max(200, this.screenW - 220);
        this.roamY = 140 + Math.random() * Math.max(160, this.screenH - 280);
      }
      tgtScreenX = this.roamX;
      tgtScreenY = this.roamY;
    } else if (this.mode === "sleep") {
      tgtScreenX = this.x;
      tgtScreenY = this.y;
    }

    // Convert target + position to y-UP space for exact brocketdesign math
    const mx = tgtScreenX;
    const my = this.screenH - tgtScreenY;
    const fromX = this.lastPx ?? mx;
    const fromY = this.lastPy ?? my;
    this.lastPx = mx;
    this.lastPy = my;

    const dx = mx - fromX;
    const moved = Math.hypot(dx, my - fromY);
    const wasIdle = this.idle;
    if (moved > 0.5 || leftClick || rightClick || midClick || Math.abs(m.scroll) > 0.001) {
      this.idle = 0;
    } else {
      this.idle += dt;
    }
    if (this.idle < wasIdle) this.nextStretch = rnd(12, 17);
    if (this.idle === 0) {
      if (this.calm > 0) {
        this.playFrom = rnd(11, 14);
        this.playFor = rnd(14, 20);
      }
      this.calm = 0;
    } else {
      this.calm += dt;
    }

    // Shake detection (gentle = purr, hard = dizzy tumble fall!)
    if (dx !== 0 && this.mode === "follow") {
      if (dx * this.dirX < 0) {
        if (Math.abs(this.runX) > 14 && this.clock - this.runStart < 0.6) {
          this.reversals.push({
            at: this.clock,
            speed: Math.abs(this.runX) / Math.max(0.01, this.clock - this.runStart),
          });
        }
        this.runX = 0;
        this.runStart = this.clock;
      }
      if (this.runX === 0) this.runStart = this.clock - dt;
      this.runX += dx;
      this.dirX = dx;
    }
    this.reversals = this.reversals.filter((r) => this.clock - r.at > 1.3);
    let shake: Act | null = null;
    if (this.reversals.length >= 5 && this.cooldown <= 0 && !m.left) {
      const avgSpeed = this.reversals.reduce((s, r) => s + r.speed, 0) / this.reversals.length;
      shake = avgSpeed > 1100 ? Act.fall : Act.purr;
      this.reversals = [];
      this.cooldown = 3.0;
    }

    // Leash heading calculation
    const act = this.anim.act;
    let posYUp = this.screenH - this.y;
    const tailX = this.trailX ?? mx;
    const tailY = this.trailY ?? my;
    const px = mx - tailX;
    const py = my - tailY;
    const leash = Math.hypot(px, py);
    const reachLeash = 12 * k;
    this.trailX = tailX;
    this.trailY = tailY;
    if (leash > reachLeash) {
      this.trailX = mx - (px / leash) * reachLeash;
      this.trailY = my - (py / leash) * reachLeash;
      this.wanted = Math.atan2(py / 0.62, px);
    } else if (this.idle > 0.35 && !m.left && act !== Act.fall && act !== Act.purr) {
      this.wanted = Math.cos(this.wanted) <= 0 ? -2.35 : -0.8;
    }

    const locked = (act === Act.fall || act === Act.purr) && !this.anim.finished;
    if (!locked) {
      let turn = wrapAngle(this.wanted - this.anim.heading);
      if (
        Math.abs(turn) > 2.2 &&
        Math.sin(this.wanted) < 0.4 &&
        Math.sin(this.anim.heading + turn / 2) > 0.1
      ) {
        turn -= turn > 0 ? 2 * PI : -2 * PI;
      }
      const maxTurn = dt * 15;
      const now = clamp(turn * (1 - Math.exp(-18 * dt)), -maxTurn, maxTurn);
      this.anim.heading = wrapAngle(this.anim.heading + now);
      this.anim.turnRate += (now / dt - this.anim.turnRate) * (1 - Math.exp(-20 * dt));
    } else {
      this.anim.turnRate = 0;
    }

    const gx = Math.cos(this.anim.heading) * 33;
    const gy = Math.sin(this.anim.heading) * 33 * CAM_S;
    const ex = mx - gx * k - this.x;
    const ey = my - (gy * k - 1) - posYUp;
    const err = Math.hypot(ex, ey);
    let speed = 0;
    const pullIn = this.mode === "sleep" ? 0 : locked ? Math.max(0, 1 - 90 / Math.max(err, 1)) : 1;
    const oldX = this.x;
    const oldY = this.y;
    if (pullIn > 0) {
      const f = (1 - Math.exp(-(m.left ? 18.0 : 9.5) * dt)) * pullIn;
      this.x += ex * f;
      posYUp += ey * f;
      speed = (err * f) / dt;
    }
    this.y = clamp(this.screenH - posYUp, 90 * k, this.screenH - 58);
    this.x = clamp(this.x, 42, this.screenW - 42);
    this.vx = (this.x - oldX) / dt;
    this.vy = (this.y - oldY) / dt;

    // Kick tossed yarn ball (or bat released drag yarn once) if pet reaches it
    if (this.ball && !this.ball.grabbed && Math.hypot(this.ball.x - this.x, this.ball.y - (this.y - 12 * k)) < 46 * k) {
      if (Math.hypot(this.ball.vx, this.ball.vy) < 200) {
        const ang = Math.atan2(this.ball.y - this.y, this.ball.x - this.x) + (Math.random() - 0.5) * 1.1;
        const pwr = 360 + Math.random() * 280;
        this.ball.vx = Math.cos(ang) * pwr;
        this.ball.vy = Math.sin(ang) * pwr;
        this.anim.play(Math.random() > 0.5 ? Act.leftPaw : Act.rightPaw, true);
      }
    } else if (
      this.dragBall &&
      !this.dragBall.active &&
      this.dragBatTimer <= 0 &&
      Math.hypot(this.dragBall.x - this.x, this.dragBall.y - (this.y - 12 * k)) < 48 * k
    ) {
      const ang = Math.atan2(this.dragBall.y - this.y, this.dragBall.x - this.x) + (Math.random() - 0.5) * 0.8;
      this.dragBall.vx = Math.cos(ang) * 280;
      this.dragBall.vy = Math.sin(ang) * 280;
      this.dragBatTimer = 0.6;
      this.anim.play(Math.random() > 0.5 ? Act.leftPaw : Act.rightPaw, true);
    }

    const unit = speed / k;
    const push = (unit - this.velocity) * (1 - Math.exp(-9 * dt));
    this.velocity += push;
    this.anim.push = clamp(push / dt / 2200, -1, 1);

    this.anim.held = (m.left || m.right || m.middle) && !m.inUi;
    this.scrollIdle = this.pendingScroll !== 0 ? 0 : this.scrollIdle + dt;
    const moving = unit > 26 || err > 10 * k;
    const dist = Math.hypot(mx - this.x, my - posYUp);

    if (this.mode === "sleep") {
      this.anim.play(Act.sleep);
    } else if (shake !== null) {
      if (shake === Act.fall) {
        this.anim.heading = Math.cos(this.anim.heading) <= 0 ? -2.75 : -0.4;
        this.wanted = this.anim.heading;
      }
      this.anim.play(shake, true);
    } else if (leftClick) {
      this.anim.play(Act.leftPaw, true);
    } else if (rightClick) {
      this.anim.play(Act.rightPaw, true);
    } else if (midClick) {
      this.anim.play(Act.bothPaws, true);
    } else if (this.dragging && this.mode === "follow") {
      this.anim.play(Act.drag);
    } else if (this.pendingVolume !== null) {
      this.anim.loudness = this.pendingVolume;
      this.pendingVolume = null;
      const again = act === Act.meow;
      this.anim.play(Act.meow, true);
      if (again) this.anim.step(0.13);
    } else if (this.manualRollT > 0) {
      this.anim.play(Act.roll);
    } else if (this.manualLoadT > 0) {
      this.anim.play(Act.loading);
    } else if (
      actDuration(act) !== null &&
      !this.anim.finished &&
      !(moving && (act === Act.stretch || act === Act.wake) && dist > 70 * k)
    ) {
      // Hold current one-shot reaction
    } else if (this.scrollIdle < 0.36 && (this.pendingScroll !== 0 || act === Act.roll)) {
      this.anim.play(Act.roll);
    } else if (moving) {
      if (act === Act.sleep && this.anim.t > 3 && dist < 90 * k) this.anim.play(Act.wake);
      else this.anim.play(unit > (act === Act.run ? 190 : 260) ? Act.run : Act.walk);
    } else if (m.busy) {
      this.anim.play(Act.loading);
    } else if (act === Act.sleep && this.idle < 0.1) {
      this.anim.play(Act.wake);
    } else if (this.idle > 50) {
      this.anim.play(Act.sleep);
    } else if (this.calm > this.playFrom && !this.ball) {
      if (this.calm < this.playFrom + this.playFor) {
        this.anim.play(Act.play);
      } else {
        this.playFrom = this.calm + rnd(8, 14);
        this.playFor = rnd(14, 20);
        this.anim.play(Act.sit);
      }
    } else if (this.idle > 6) {
      if (this.idle > this.nextStretch) {
        this.nextStretch = this.idle + rnd(14, 24);
        this.anim.play(Act.stretch, true);
      } else {
        this.anim.play(Act.sit);
      }
    } else {
      this.anim.play(Act.idle);
    }

    this.pendingScroll = 0;
    this.anim.gait =
      this.anim.act === Act.run
        ? clamp(unit / 120, 2.0, 3.4)
        : clamp(unit / 55, 1.1, 2.6);
    this.anim.step(dt);
  }
}
