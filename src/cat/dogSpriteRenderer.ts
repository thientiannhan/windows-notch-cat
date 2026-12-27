/**
 * High-resolution 2D Sprite Sheet Renderer for all Chibi Dogs
 * (`samoyed`, `shiba`, `corgi`, `shiba_black`, `golden`, and user-uploaded `custom_dog`).
 * Includes spring-damped pose blending, collar-anchored stride shear, ground contact shadow,
 * mirrored left/right paw taps, middle-click joyful jump, wheel-scroll belly spin, and live Drag Yarn.
 */

import type { CatColor } from "../types";
import { Act, type BouncingYarn, type DragYarn, type PetFollower } from "./catRig3d";
import {
  drawHeartsAndVibes,
  drawOrbitStars,
  drawPawTapBurst,
  drawStickerYarnBall,
} from "./catWebgl";

export interface DogSpritePack {
  sit: HTMLImageElement | null;
  rest: HTMLImageElement | null;
  walk_a: HTMLImageElement | null;
  wave: HTMLImageElement | null;
}

export const CUSTOM_SPRITE_STORAGE_KEY = "wnc_custom_dog_sprites";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 16 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawLoadingSpinner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  time: number,
  S: number
) {
  const n = 8;
  const active = Math.floor(time * 9) % n;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(S, S);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const dist = (active - i + n) % n;
    const alpha = Math.max(0.18, 1 - dist * 0.12);
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
    ctx.strokeStyle = `rgba(0,0,0,${(alpha * 0.45).toFixed(2)})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.roundRect(5.2, -1.6, 5.2, 3.2, 1.6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawYarn(
  ctx: CanvasRenderingContext2D,
  b: BouncingYarn | DragYarn,
  S: number,
  alpha: number
) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (b.trail.length > 1) {
    ctx.strokeStyle = "rgba(229, 180, 55, 0.45)";
    ctx.lineWidth = 2.4 * S;
    ctx.lineCap = "round";
    ctx.beginPath();
    b.trail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  ctx.translate(b.x, b.y);
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.beginPath();
  ctx.ellipse(2 * S, 13.5 * S, 12 * S, 3.8 * S, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(S, S);
  drawStickerYarnBall(ctx, 13.5, b.spin, b.tailAngle);
  ctx.restore();
}

export class DogSpriteRenderer {
  private packs = new Map<string, DogSpritePack>();
  private loading = new Set<string>();

  // Smooth spring/lerp animation state
  private curSx = 1;
  private curSy = 1;
  private curYOff = 0;
  private curRot = 0;
  private curShearX = 0;
  private lastDrawMs = 0;

  preloadBuiltin() {
    this.loadFolder("samoyed");
    this.loadFolder("shiba");
    this.loadFolder("corgi");
    this.loadFolder("shiba_black");
    this.loadFolder("golden");
    this.reloadCustom();
  }

  hasPack(name: string): boolean {
    const p = this.packs.get(name);
    return Boolean(p && (p.sit || p.walk_a || p.wave || p.rest));
  }

  private loadFolder(name: string) {
    if (this.loading.has(name)) return;
    this.loading.add(name);
    Promise.all([
      loadImage(`/sprites/${name}/sit.png`),
      loadImage(`/sprites/${name}/rest.png`),
      loadImage(`/sprites/${name}/walk_a.png`),
      loadImage(`/sprites/${name}/wave.png`),
    ]).then(([sit, rest, walk_a, wave]) => {
      if (sit || rest || walk_a || wave) {
        this.packs.set(name, { sit, rest, walk_a, wave });
      }
    });
  }

  reloadCustom() {
    try {
      const raw = localStorage.getItem(CUSTOM_SPRITE_STORAGE_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) as Partial<
        Record<"sit" | "rest" | "walk_a" | "wave", string>
      >;
      Promise.all([
        obj.sit ? loadImage(obj.sit) : Promise.resolve(null),
        obj.rest ? loadImage(obj.rest) : Promise.resolve(null),
        obj.walk_a ? loadImage(obj.walk_a) : Promise.resolve(null),
        obj.wave ? loadImage(obj.wave) : Promise.resolve(null),
      ]).then(([sit, rest, walk_a, wave]) => {
        if (sit || rest || walk_a || wave) {
          this.packs.set("custom_dog", { sit, rest, walk_a, wave });
        }
      });
    } catch {
      // Ignore malformed storage
    }
  }

  private getPack(color: CatColor): DogSpritePack | null {
    if (color === "custom_dog") {
      return this.packs.get("custom_dog") ?? this.packs.get("samoyed") ?? null;
    }
    if (
      color === "shiba" ||
      color === "corgi" ||
      color === "shiba_black" ||
      color === "golden"
    ) {
      return this.packs.get(color) ?? this.packs.get("shiba") ?? this.packs.get("samoyed") ?? null;
    }
    return this.packs.get("samoyed") ?? null;
  }

  drawTo(ctx: CanvasRenderingContext2D, f: PetFollower, color: CatColor) {
    const pack = this.getPack(color);
    if (!pack) return;

    const nowMs = performance.now();
    const dt = this.lastDrawMs > 0 ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastDrawMs) / 1000)) : 0.016;
    this.lastDrawMs = nowMs;

    const a = f.anim;
    const S = f.scale;
    const act = a.act;
    const t = a.t;
    const baseSize = 112 * S;
    const facingRight = Math.cos(a.heading) >= 0;

    let sprite = pack.sit ?? pack.wave ?? pack.walk_a ?? pack.rest;
    let flipX = false;
    let targetYOff = 0;
    let targetRot = 0;
    let targetSx = 1;
    let targetSy = 1;
    let targetShearX = 0;
    let pivotCenter = false;

    if (act === Act.walk || act === Act.run || act === Act.drag) {
      sprite = pack.walk_a ?? pack.sit;
      // All built-in walk_a sprites face RIGHT; flip horizontally when heading LEFT
      flipX = !facingRight;
      const ph = a.phase * Math.PI * 2;
      const bounce = Math.abs(Math.sin(ph));
      const amp = act === Act.run ? 10 : act === Act.drag ? 7 : 6.5;
      targetYOff = -bounce * amp * S;
      const leanDir = act === Act.drag ? (facingRight ? 0.09 : -0.09) : 0;
      targetRot = leanDir + Math.sin(ph) * (act === Act.run ? 0.07 : 0.048);
      targetShearX = Math.sin(ph) * (act === Act.run ? 0.13 : 0.095);
      targetSx = 1 + (1 - bounce) * (act === Act.run ? 0.06 : 0.04);
      targetSy = 1 - (1 - bounce) * (act === Act.run ? 0.05 : 0.035);
    } else if (act === Act.leftPaw) {
      sprite = pack.wave ?? pack.sit;
      flipX = false; // wave.png raises viewer's LEFT paw
      const pop = Math.sin(Math.min(1, t / 0.24) * Math.PI);
      targetYOff = -pop * 7 * S;
      targetRot = -pop * 0.06 + Math.sin(t * 16) * 0.03;
      targetSx = 1 + pop * 0.04;
      targetSy = 1 + pop * 0.06;
    } else if (act === Act.rightPaw) {
      sprite = pack.wave ?? pack.sit;
      flipX = true; // mirrored raises viewer's RIGHT paw
      const pop = Math.sin(Math.min(1, t / 0.24) * Math.PI);
      targetYOff = -pop * 7 * S;
      targetRot = pop * 0.06 - Math.sin(t * 16) * 0.03;
      targetSx = 1 + pop * 0.04;
      targetSy = 1 + pop * 0.06;
    } else if (act === Act.bothPaws) {
      // Middle click: joyful high jump!
      sprite = pack.wave ?? pack.sit;
      flipX = Math.floor(t * 8) % 2 === 1;
      const p = Math.min(1, t / 0.46);
      const jump = Math.sin(p * Math.PI);
      targetYOff = -jump * 26 * S;
      targetRot = Math.sin(p * Math.PI * 2) * 0.06;
      targetSx = 1 - jump * 0.06 + (p > 0.85 ? 0.07 : 0);
      targetSy = 1 + jump * 0.1 - (p > 0.85 ? 0.07 : 0);
    } else if (act === Act.meow || act === Act.purr || act === Act.play) {
      sprite = pack.wave ?? pack.sit;
      const pop = Math.sin(Math.min(1, t / 0.25) * Math.PI);
      targetYOff = -pop * 5 * S;
      targetRot = act === Act.purr ? Math.sin(a.time * 28) * 0.065 : Math.sin(t * 14) * 0.04;
      targetSx = 1 + pop * 0.04;
      targetSy = 1 + pop * 0.05;
    } else if (act === Act.sleep || act === Act.stretch) {
      sprite = pack.rest ?? pack.sit;
      const br = Math.sin(a.time * 1.9);
      targetSx = 1 + br * 0.025;
      targetSy = 1 - br * 0.022;
    } else if (act === Act.fall) {
      sprite = pack.rest ?? pack.wave ?? pack.sit;
      pivotCenter = true;
      targetRot = t < 0.8 ? t * 14 : Math.PI + Math.sin(a.time * 10) * 0.08;
      targetYOff = t < 0.8 ? -Math.sin((t / 0.8) * Math.PI) * 28 * S : -12 * S;
    } else if (act === Act.roll) {
      sprite = pack.rest ?? pack.sit;
      pivotCenter = true;
      targetRot = a.rollAngle * 1.15;
      targetYOff = -8 * S;
      targetSx = 0.94;
      targetSy = 0.94;
    } else {
      sprite = pack.sit ?? pack.wave;
      const br = Math.sin(a.time * 2.4);
      targetSx = 1 - br * 0.015;
      targetSy = 1 + br * 0.02;
    }

    if (!sprite) return;

    // Smoothly blend pose parameters (keep instant spin tracking on roll/fall)
    const blend = 1 - Math.exp(-20 * dt);
    this.curSx += (targetSx - this.curSx) * blend;
    this.curSy += (targetSy - this.curSy) * blend;
    this.curYOff += (targetYOff - this.curYOff) * blend;
    this.curShearX += (targetShearX - this.curShearX) * blend;
    if (pivotCenter) {
      this.curRot = targetRot;
    } else {
      this.curRot += (targetRot - this.curRot) * blend;
    }

    // Ground yarn balls (tossed or live Drag Yarn)
    if (f.ball) {
      drawYarn(ctx, f.ball, S, 1);
    }
    if (f.dragBall) {
      drawYarn(ctx, f.dragBall, S, f.dragBall.alpha);
    }

    // Soft ground contact shadow that shrinks as the puppy jumps higher
    const shadowScale = 1 / (1 + Math.max(0, -this.curYOff) * 0.016);
    ctx.save();
    ctx.fillStyle = "rgba(18, 22, 32, 0.16)";
    ctx.beginPath();
    ctx.ellipse(
      f.x,
      f.y - 1 * S,
      36 * S * shadowScale,
      8.5 * S * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Draw sprite anchored cleanly at feet (or belly center for roll/fall)
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (pivotCenter) {
      const centerY = f.y - baseSize * 0.44 + this.curYOff;
      ctx.translate(f.x, centerY);
      ctx.rotate(this.curRot);
      ctx.scale(flipX ? -this.curSx : this.curSx, this.curSy);
      ctx.drawImage(sprite, -baseSize * 0.5, -baseSize * 0.5, baseSize, baseSize);
    } else {
      ctx.translate(f.x, f.y - baseSize * 0.04 + this.curYOff);
      ctx.rotate(this.curRot);
      ctx.transform(1, 0, this.curShearX, 1, 0, 0);
      ctx.scale(flipX ? -this.curSx : this.curSx, this.curSy);
      ctx.drawImage(sprite, -baseSize * 0.5, -baseSize * 0.94, baseSize, baseSize);
    }
    ctx.restore();

    // Comic motion spin arcs during mouse-wheel scroll roll
    if (act === Act.roll) {
      const cy = f.y - baseSize * 0.44 + this.curYOff;
      const rr = baseSize * 0.46;
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 3.2 * S;
      ctx.lineCap = "round";
      for (let i = 0; i < 2; i++) {
        const ang = a.rollAngle * 1.15 + i * Math.PI;
        ctx.beginPath();
        ctx.arc(f.x, cy, rr, ang, ang + 0.95);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(35,38,48,0.45)";
      ctx.lineWidth = 1.4 * S;
      for (let i = 0; i < 2; i++) {
        const ang = a.rollAngle * 1.15 + i * Math.PI;
        ctx.beginPath();
        ctx.arc(f.x, cy, rr, ang, ang + 0.95);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Comic radial paw-tap bursts for Left, Right, and Middle clicks
    if (act === Act.leftPaw || act === Act.rightPaw || act === Act.bothPaws) {
      const k = (t - 0.06) / 0.32;
      if (k > 0 && k < 1) {
        if (act === Act.leftPaw) {
          drawPawTapBurst(ctx, f.x - 30 * S, f.y - 54 * S + this.curYOff, Math.PI * 1.15, k, S);
        } else if (act === Act.rightPaw) {
          drawPawTapBurst(ctx, f.x + 30 * S, f.y - 54 * S + this.curYOff, -Math.PI * 0.15, k, S);
        } else {
          drawPawTapBurst(ctx, f.x - 32 * S, f.y - 58 * S + this.curYOff, Math.PI * 1.15, k, S);
          drawPawTapBurst(ctx, f.x + 32 * S, f.y - 58 * S + this.curYOff, -Math.PI * 0.15, k, S);
        }
      }
    }

    const hx = f.x;
    const topY = f.y - baseSize * 0.92;
    const accent =
      color === "shiba" || color === "corgi"
        ? "#F39A27"
        : color === "golden"
          ? "#E9B949"
          : "#F28BA8";

    if (act === Act.loading) {
      drawLoadingSpinner(ctx, f.x, f.y - baseSize * 0.72, a.time, S * 1.1);
    } else if (act === Act.sleep) {
      for (let i = 0; i < 3; i++) {
        const k = (t / 2.7 + i / 3) % 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, k * 6) * (1 - k));
        ctx.font = `900 ${(10 + 9 * k) * S}px "Segoe UI", sans-serif`;
        ctx.lineWidth = 3 * S;
        ctx.strokeStyle = "#FAFAF7";
        ctx.fillStyle = "#22252E";
        ctx.strokeText("Z", hx + (14 + 18 * k) * S, topY - (4 + 28 * k) * S);
        ctx.fillText("Z", hx + (14 + 18 * k) * S, topY - (4 + 28 * k) * S);
        ctx.restore();
      }
    } else if (act === Act.meow) {
      const pop = Math.min(1, t / 0.13);
      const fade = Math.max(0, (t - 0.88) / 0.22);
      const al = 1 - fade;
      if (al > 0.02) {
        ctx.save();
        ctx.globalAlpha = al;
        ctx.translate(hx + 22 * S, topY - 14 * S);
        ctx.scale(pop, pop);
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#2D221E";
        ctx.lineWidth = 2.4 * S;
        ctx.beginPath();
        ctx.ellipse(0, 0, 36 * S, 16 * S, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = `900 ${17 * S}px "Comic Sans MS", "Segoe UI Black", sans-serif`;
        ctx.fillStyle = "#2D221E";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("WOOF!", 0, 1 * S);
        ctx.restore();
      }
    } else if (act === Act.purr) {
      drawHeartsAndVibes(ctx, hx, topY, f.x, f.y, t, S, accent);
    } else if (act === Act.fall && t > 0.8) {
      const fade = Math.min(1, (t - 0.8) * 5) * Math.min(1, Math.max(0, (2.6 - t) * 4));
      drawOrbitStars(ctx, hx, topY + 2 * S, t, S, fade, accent);
    }
  }
}

/**
 * Slices a user-uploaded 2x2 sprite sheet in the browser and automatically removes
 * its uniform corner background color using an exterior 8-connected BFS flood fill.
 */
export async function sliceUploaded2x2Sheet(
  file: File
): Promise<Record<"sit" | "rest" | "walk_a" | "wave", string>> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const hw = Math.floor(img.width / 2);
    const hh = Math.floor(img.height / 2);
    const rects: ["sit" | "rest" | "walk_a" | "wave", number, number][] = [
      ["sit", 0, 0],
      ["rest", hw, 0],
      ["walk_a", 0, hh],
      ["wave", hw, hh],
    ];
    const out = {} as Record<"sit" | "rest" | "walk_a" | "wave", string>;

    for (const [key, rx, ry] of rects) {
      const c = document.createElement("canvas");
      c.width = hw;
      c.height = hh;
      const g = c.getContext("2d")!;
      g.drawImage(img, rx, ry, hw, hh, 0, 0, hw, hh);
      const id = g.getImageData(0, 0, hw, hh);
      const d = id.data;

      // Sample 4 corner pixels average
      let br = 0,
        bg = 0,
        bb = 0,
        cnt = 0;
      const pts = [
        [2, 2],
        [hw - 3, 2],
        [2, hh - 3],
        [hw - 3, hh - 3],
      ];
      for (const [px, py] of pts) {
        const i = (py * hw + px) * 4;
        br += d[i];
        bg += d[i + 1];
        bb += d[i + 2];
        cnt++;
      }
      br /= cnt;
      bg /= cnt;
      bb /= cnt;

      const dist = (i: number) => Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
      const mask = new Uint8Array(hw * hh);
      const q: number[] = [];
      const seed = (x: number, y: number) => {
        const p = y * hw + x;
        if (!mask[p] && dist(p * 4) < 52) {
          mask[p] = 1;
          q.push(p);
        }
      };
      for (let x = 0; x < hw; x++) {
        seed(x, 0);
        seed(x, hh - 1);
      }
      for (let y = 0; y < hh; y++) {
        seed(0, y);
        seed(hw - 1, y);
      }
      let head = 0;
      while (head < q.length) {
        const p = q[head++];
        const cx = p % hw;
        const cy = (p - cx) / hw;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = cy + oy;
          if (ny < 0 || ny >= hh) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = cx + ox;
            if (nx < 0 || nx >= hw) continue;
            const np = ny * hw + nx;
            if (!mask[np] && dist(np * 4) < 52) {
              mask[np] = 1;
              q.push(np);
            }
          }
        }
      }

      const bgIsSkyBlue = bb - br > 18;
      let minX = hw,
        minY = hh,
        maxX = 0,
        maxY = 0;
      for (let y = 0; y < hh; y++) {
        for (let x = 0; x < hw; x++) {
          const p = y * hw + x;
          const i = p * 4;
          if (mask[p] || (bgIsSkyBlue && dist(i) < 26 && d[i + 2] - d[i] > 18 && d[i + 2] > 185)) {
            d[i + 3] = 0;
            continue;
          }
          if (d[i + 3] > 20) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      g.putImageData(id, 0, 0);

      const outC = document.createElement("canvas");
      outC.width = 256;
      outC.height = 256;
      const og = outC.getContext("2d")!;
      if (maxX > minX && maxY > minY) {
        const tw = maxX - minX + 1;
        const th = maxY - minY + 1;
        const sc = 216 / Math.max(tw, th);
        const dw = Math.round(tw * sc);
        const dh = Math.round(th * sc);
        og.drawImage(c, minX, minY, tw, th, Math.round((256 - dw) / 2), 242 - dh, dw, dh);
      } else {
        og.drawImage(c, 0, 0, hw, hh, 0, 0, 256, 256);
      }
      out[key] = outC.toDataURL("image/png");
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
