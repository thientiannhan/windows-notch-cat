/**
 * WebGL2 3D Smooth-Minimum SDF Cat Cursor renderer + 2D comic Effects & Yarn overlay.
 * Ported directly from `brocketdesign/cat-cursor` (`cat.hlsl`, `Effects.cs`, `Toys.cs`).
 */

import {
  Act,
  CANVAS_H,
  CANVAS_W,
  MAX_PRIMS,
  ORIGIN_X,
  ORIGIN_Y,
  yarnAt,
  type BouncingYarn,
  type DragYarn,
  type PetFollower,
  type RigOutput,
} from "./catRig3d";
import type { Style3D } from "./catStyles";

const VERT_SRC = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(float(gl_VertexID & 2), float((gl_VertexID << 1) & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
precision highp sampler2D;

out vec4 fragColor;

uniform sampler2D u_prims;
uniform vec4 u_view;      // scale, height, count, time
uniform vec4 u_headC;
uniform vec4 u_headF;
uniform vec4 u_headL;
uniform vec4 u_headU;
uniform vec4 u_fur;
uniform vec4 u_fur2;
uniform vec4 u_eye;
uniform vec4 u_pupil;
uniform vec4 u_outline;
uniform vec4 u_lineC;
uniform vec4 u_inner;
uniform vec4 u_acc;
uniform vec4 u_p1;        // pattern, outlineWidth, eyeMode, eyeOpen
uniform vec4 u_p2;        // mouth, spinner (-1 none), nose, eyeSize
uniform vec4 u_p3;        // shadowAlpha, pupilSize, animal, unused

float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }

float cone(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 ba = b - a;
  float l2 = dot(ba, ba);
  float dr = ra - rb;
  if (l2 <= dr * dr + 1e-4) return min(length(p - a) - ra, length(p - b) - rb);
  float l = sqrt(l2);
  vec2 d = ba / l;
  vec2 q = p - a;
  vec2 w = vec2(abs(cross2(d, q)), dot(d, q));
  float s = dr / l;
  float c = sqrt(max(0.0, 1.0 - s * s));
  float k = dot(w, vec2(-s, c));
  if (k < 0.0) return length(w) - ra;
  if (k > c * l) return length(w - vec2(0.0, l)) - rb;
  return dot(w, vec2(c, s)) - ra;
}

float smin(float a, float b, float k) {
  if (k < 0.01) return min(a, b);
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float cover(float d, float aa) { return clamp(0.5 - d / aa, 0.0, 1.0); }

float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }

vec4 shade(vec2 at) {
  float s = u_view.x;
  float aa = 1.3 / s;
  vec2 p = at / s; // WebGL2 gl_FragCoord.y is already y-UP matching Rig canvas!
  int n = int(u_view.z);

  float D = 1e3, best = -1e4, nearest = 1e3, S = 1e3;
  float dh = 1e3, headZ = -1e4, dl = 1e3, legZ = -1e4;
  float dEar = 1e3, dEar2 = 1e3, contact = 1e3;
  int win = 0, nearI = 0;
  float wt = 0.0, nt = 0.0;
  vec3 nrm = vec3(0.0, 0.0, 1.0);

  for (int i = 0; i < ${MAX_PRIMS}; i++) {
    if (i >= n) break;
    vec4 qa = texelFetch(u_prims, ivec2(0, i), 0);
    vec4 qb = texelFetch(u_prims, ivec2(1, i), 0);
    vec4 qsh = texelFetch(u_prims, ivec2(2, i), 0);
    vec4 qup = texelFetch(u_prims, ivec2(3, i), 0);
    vec4 qinfo = texelFetch(u_prims, ivec2(4, i), 0);

    float d = cone(p, qa.xy, qb.xy, qa.w, qb.w);
    D = smin(D, d, qup.w);
    vec2 ba = qb.xy - qa.xy;
    float t = clamp(dot(p - qa.xy, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0);
    float r = mix(qa.w, qb.w, t);
    float z = mix(qa.z, qb.z, t);
    int part = int(qinfo.x);
    if (d < nearest) { nearest = d; nearI = i; nt = t; }
    if (d < 0.0) {
      vec2 off = p - mix(qa.xy, qb.xy, t);
      float h = sqrt(max(r * r - dot(off, off), 0.0));
      float zz = z + h;
      if (zz > best) { best = zz; win = i; wt = t; nrm = vec3(off, h) / max(r, 1e-4); }
    }
    if (part == 2) { if (d < dh) { dh = d; headZ = z; } }
    if ((part == 4 || part == 6) && d > 0.0 && d < dl) { dl = d; legZ = z; }
    if (part == 8) { if (qinfo.w > 0.0) dEar = min(dEar, d); else dEar2 = min(dEar2, d); }
    vec2 gy = vec2(1.0, 2.1);
    float ds = cone(p * gy, qsh.xy * gy, qsh.zw * gy, qa.w * 0.85, qb.w * 0.85);
    S = smin(S, ds, 6.0);
    if (part == 7) contact = min(contact, ds);
  }

  if (best < -9e3) { win = nearI; wt = nt; }
  vec4 wup = texelFetch(u_prims, ivec2(3, win), 0);
  vec4 winfo = texelFetch(u_prims, ivec2(4, win), 0);
  int part = int(winfo.x);
  int pat = int(u_p1.x);
  float T = mix(winfo.y, winfo.z, wt);
  float dorsal = dot(nrm, wup.xyz);
  vec3 vF = u_headF.xyz, vL = u_headL.xyz, vU = u_headU.xyz;
  vec2 hq = (p - u_headC.xy) / u_headC.w;
  float hh = 1.0 - dot(hq, hq);
  vec3 hv = vec3(hq, sqrt(max(hh, 0.0)));
  float f = dot(hv, vF), l = dot(hv, vL), uu = dot(hv, vU);
  bool isHead = (part == 2 || part == 12);

  vec3 col = u_fur.rgb;
  float m = 0.0;
  if (part <= 9 || part == 12) {
    if (pat == 1) {
      float wv = 0.04 * sin(dorsal * 5.0);
      if (part == 0 || part == 1) {
        float b = abs(fract((T + (part == 1 ? 0.1 : 0.0) + wv) * 3.4) - 0.5) * 2.0;
        m = smoothstep(0.0, 0.12, b - mix(1.02, 0.60, clamp(dorsal * 0.75 + 0.55, 0.0, 1.0)));
      } else if (part == 9) {
        float b = abs(fract(T * 5.5) - 0.5) * 2.0;
        m = smoothstep(0.0, 0.15, b - 0.5);
      } else if (part >= 3 && part <= 6) {
        float b = abs(fract(T * 4.0 + 0.2) - 0.5) * 2.0;
        m = smoothstep(0.0, 0.15, b - 0.72) * step(0.2, T);
      } else if (part == 2 && hh > 0.0) {
        for (int k = -1; k <= 1; k++) {
          float len = k == 0 ? 0.30 : 0.42;
          m = max(m, (1.0 - smoothstep(0.03, 0.065, abs(l - float(k) * 0.2))) * smoothstep(len, len + 0.08, uu));
        }
        if (abs(l) > 0.72) m = max(m, 1.0 - smoothstep(0.03, 0.06, min(abs(uu - 0.02), abs(uu + 0.24))));
      }
    } else if (pat == 2) {
      if (part == 0) m = smoothstep(0.12, 0.2, -dorsal - 0.1);
      if (part == 1) m = smoothstep(0.0, 0.1, -dorsal - 0.15);
      if (part == 7) m = 1.0;
      if (part == 4 || part == 6) m = smoothstep(0.72, 0.76, T);
      if (part == 9) m = smoothstep(0.74, 0.76, T);
      if (part == 2 && hh > 0.0 && f > 0.0) {
        float noseStripe = (u_p3.z == 1.0 ? 0.0 : 1.0);
        m = max(
          smoothstep(0.0, 0.06, 0.50 - length(vec2(l * 0.95, uu + 0.52))),
          smoothstep(0.0, 0.03, 0.10 - abs(l) - max(0.0, uu) * 0.12) * step(uu, 0.7) * step(-0.5, uu) * noseStripe
        );
      }
      if (part == 12) m = step(dorsal, 0.25);
    } else if (pat == 3) {
      if (part == 0) m = step(0.42, sin(T * 6.5 + 1.2) * 0.7 + dorsal * 0.75);
      if (part == 2 && hh > 0.0) m = step(0.0, l * 1.1 + uu * 0.55 - 0.28 + 0.06 * sin(uu * 9.0));
      if (part == 8) m = winfo.w > 0.0 ? 1.0 : 0.0;
      if (part == 9) m = step(0.35, T);
      if (part == 5) m = step(T, 0.3);
      if (u_p3.z == 4.0 && part == 8) m = 1.0;
    } else if (pat == 4) {
      if (part >= 7 && part <= 9) m = 1.0;
      if (part == 4 || part == 6) m = smoothstep(0.45, 1.0, T);
      if (part == 2 && hh > 0.0) m = 1.0 - smoothstep(0.45, 0.95, length(vec2(l, uu + 0.22)) + (f < 0.0 ? 1.0 : 0.0));
      if (part == 12) m = 1.0;
    } else if (pat == 5) {
      vec2 g = part == 2 ? vec2(l, uu) * 2.6 + 7.0 : vec2(T * 4.0 + float(part) * 3.1, dorsal * 2.1 + 9.0);
      vec2 cell = floor(g), o = fract(g) - 0.5;
      float rr = hash2(cell);
      m = rr > 0.3 ? 1.0 - smoothstep(0.2, 0.28, length(o - (rr - 0.5) * 0.3)) : 0.0;
      if (part == 2 && f > 0.3 && uu < 0.25) m = 0.0;
      if (part == 7) m = 0.0;
    } else if (pat == 6) {
      // Urajiro chibi dog coat (cream cheeks, muzzle, chest bib, belly, paws & fluffy tail underside)
      if (part == 0 || part == 1) m = smoothstep(-0.22, 0.08, -dorsal);
      if (part == 7) m = 1.0;
      if (part == 4 || part == 6) m = smoothstep(0.58, 0.72, T);
      if (part == 9) m = smoothstep(0.48, 0.72, T) * smoothstep(-0.3, 0.3, -dorsal);
      if (part == 12) m = 1.0;
      if (part == 2 && hh > 0.0 && f > 0.0) {
        m = smoothstep(0.06, -0.06, uu + 0.06 - 0.16 * cos(clamp(l * 2.2, -1.57, 1.57)));
      }
    } else if (pat == 7) {
      // Chubby Panda coat: black round ears, shoulder saddle, arms/legs, paws & solid black bobtail
      if (part == 8 || part == 9 || (part >= 3 && part <= 7) || part == 1) m = 1.0;
      if (part == 0) m = smoothstep(0.54, 0.72, T);
    }
    col = mix(col, u_fur2.rgb, clamp(m, 0.0, 1.0));
    if (u_p3.z == 1.0 && part == 7) col = u_inner.rgb;
    if (u_p3.z == 3.0 && part == 12) col = u_fur2.rgb;
    if (part == 8 && u_p3.z != 4.0) {
      float ds = floor((u_p3.w - 1.0) * 0.5);
      bool skipInner = (u_p3.z == 5.0 && (ds == 2.0 || ds == 3.0));
      if (!skipInner) {
        float de = winfo.w > 0.0 ? dEar : dEar2;
        float low = (u_p3.z == 3.0 || u_p3.z == 5.0) ? 1.0 : smoothstep(0.12, 0.5, T);
        float earPad = (u_p3.z == 5.0) ? 3.2 : 2.9;
        col = mix(col, u_inner.rgb, cover(de + earPad, aa * 2.0) * smoothstep(0.12, 0.38, vF.z) * low);
      }
    }
  } else if (part == 10) {
    col = u_acc.rgb * mix(0.86, 1.0, clamp(nrm.y + 0.7, 0.0, 1.0));
  } else if (part == 11) {
    col = vec3(0.985, 0.98, 0.96) * mix(0.9, 1.0, clamp(nrm.y + 0.8, 0.0, 1.0));
  }

  col *= mix(vec3(0.945, 0.925, 0.90), vec3(1.0), smoothstep(-3.0, -0.6, (p.y - u_headC.y) / u_headC.w));

  if (!isHead && part != 8 && part < 10 && headZ > best && dh > 0.0) {
    vec2 nDir = normalize(p - u_headC.xy + vec2(1e-4));
    vec2 lDir = normalize(vec2(-vF.x, -0.45));
    col = mix(col, u_lineC.rgb, cover(abs(dh - 0.5) - 0.3, aa) * 0.85 * smoothstep(0.12, 0.4, vF.z) * smoothstep(-0.35, 0.75, dot(nDir, lDir)));
  }
  if (part < 8 && !isHead && legZ + 2.0 > best && dl < 2.0) {
    col = mix(col, u_lineC.rgb, cover(abs(dl - 0.4) - 0.25, aa) * 0.55);
  }

  // Face rendering
  if (isHead && hh > 0.0 && f > 0.0) {
    bool isChibiDogFace = (u_p3.z == 5.0);
    bool isPandaFace = (u_p1.x == 7.0);
    float fa = aa / u_headC.w * 1.2;

    // Panda slanted dark oval eye patches behind eyes (deeper black, bolder like reference)
    if (isPandaFace) {
      vec2 ep = vec2(abs(l) - 0.41, uu - 0.03);
      float ca = cos(0.32), sa = sin(0.32);
      vec2 er = vec2(ep.x * ca - ep.y * sa, ep.x * sa + ep.y * ca);
      float patchD = length(vec2(er.x / 0.31, er.y / 0.35)) - 1.0;
      col = mix(col, vec3(0.085, 0.08, 0.105), cover(patchD * 0.28, fa));
    }

    // Rosy pink oval cheek blushes + cute eyebrow beans for Chibi Dogs & Panda
    if (isChibiDogFace) {
      float blushD = length(vec2((abs(l) - 0.58) / 0.16, (uu + 0.21) / 0.085)) - 1.0;
      col = mix(col, vec3(0.965, 0.555, 0.61), cover(blushD * 0.085, fa * 1.6) * (isPandaFace ? 0.8 : 0.72));
      if (mod(u_p3.w - 1.0, 2.0) > 0.5) {
        float browD = length(vec2((abs(l) - 0.33) / 0.10, (uu - 0.33) / 0.065)) - 1.0;
        col = mix(col, u_acc.rgb, cover(browD * 0.065, fa));
      }
    }

    float es = 0.245 * u_p2.w;
    float ex = isChibiDogFace ? 0.39 : 0.43;
    vec2 e = vec2(abs(l) - ex, uu - (isChibiDogFace ? 0.06 : 0.03)) / es;
    float fw = max(aa / u_headC.w / es * 1.1 / max(0.3, abs(f)), 0.02);
    if (abs(l) < 1.0) {
      int mode = int(u_p1.z);
      float open = u_p1.w;
      if (mode == 0 && open < 0.25) mode = 2;
      if (mode == 0) {
        vec2 g = vec2(e.x, e.y / mix(0.4, 1.0, open));
        float r = length(g);
        if (isPandaFace) {
          // Deep glossy dark eyes inside bold black eye patches with 4-point star sparkle
          col = mix(col, vec3(0.03, 0.025, 0.035), cover(r - 0.90, fw));
          vec2 sg = abs(g - vec2(0.08, 0.24));
          float star = max(
            length(vec2(sg.x / 0.38, sg.y / 0.12)),
            0.0
          );
          float starV = length(vec2(sg.x / 0.12, sg.y / 0.38));
          float sparkle = min(star, starV) - 1.0;
          col = mix(col, vec3(1.0), cover(sparkle * 0.12, fw));
          col = mix(col, vec3(1.0), cover(length(g - vec2(-0.22, -0.22)) - 0.17, fw));
        } else {
          col = mix(col, u_eye.rgb, cover(r - 1.0, fw));
          col = mix(col, u_pupil.rgb, cover(r - u_p3.y, fw));
          float gl = isChibiDogFace ? 0.27 : (u_p3.y > 0.8 ? 0.24 : 0.15);
          col = mix(col, vec3(1.0), cover(length(g - vec2(-0.22, 0.26)) - gl, fw));
          if (isChibiDogFace) {
            col = mix(col, vec3(1.0), cover(length(g - vec2(0.16, -0.20)) - 0.12, fw));
          }
        }
      } else if (mode == 3) {
        float r = length(e);
        float a = atan(e.y, e.x) / 6.28318 * (l > 0.0 ? 1.0 : -1.0);
        float sp = abs(fract(r * 2.1 - a - u_view.w * 1.5) - 0.5) * 2.0;
        col = mix(col, u_eye.rgb, cover(r - 1.05, fw) * smoothstep(0.35, 0.6, sp));
      } else {
        float sg = mode == 1 ? 1.0 : -1.0;
        vec2 g = vec2(e.x, e.y * sg + 0.45);
        float arc = max(abs(length(g) - 1.0) - 0.17, -(g.y - 0.25));
        vec3 diff = abs(u_eye.rgb - u_fur.rgb);
        vec3 ec = isPandaFace
          ? vec3(0.96, 0.96, 0.96)
          : (diff.r + diff.g + diff.b > 0.5 && u_p3.y < 0.8) ? u_eye.rgb : u_pupil.rgb;
        vec3 diff2 = abs(ec - u_fur.rgb);
        if (!isPandaFace && diff2.r + diff2.g + diff2.b < 0.3) ec = u_eye.rgb;
        col = mix(col, ec, cover(arc, fw));
      }
    }

    if (u_p2.x > 0.03) {
      float k = u_p2.x;
      vec2 g = vec2(l, uu + 0.42);
      float mth = max(length(g / vec2(0.20, 0.30 * k)) - 1.0, (g.y - 0.12 * k) / 0.2) * 0.2;
      col = mix(col, vec3(0.66, 0.13, 0.18), cover(mth, fa));
      col = mix(col, vec3(0.95, 0.50, 0.52), cover(max(mth, (length((g + vec2(0.0, 0.22 * k)) / vec2(0.13, 0.12)) - 1.0) * 0.12), fa));
      float tooth = max(abs(abs(l) - 0.09) - 0.035 * clamp((g.y + 0.02) / (0.12 * k), 0.0, 1.0), -g.y - 0.02);
      col = mix(col, vec3(1.0), cover(max(tooth, mth), fa) * step(0.4, k));
    } else if (isChibiDogFace && vF.z > -0.1) {
      // Cute happy smile + tiny pink tongue for resting/walking Chibi Dogs
      vec2 g = vec2(l, uu + 0.36);
      float tongue = length(vec2(g.x / 0.11, (g.y + 0.04) / 0.10)) - 1.0;
      col = mix(col, vec3(0.95, 0.49, 0.54), cover(tongue * 0.09, fa) * step(g.y, 0.02));
      float sL = abs(length(vec2(l + 0.095, uu + 0.27)) - 0.095) - 0.022;
      float sR = abs(length(vec2(l - 0.095, uu + 0.27)) - 0.095) - 0.022;
      float smile = min(sL, sR);
      smile = max(smile, uu + 0.26);
      col = mix(col, vec3(0.15, 0.11, 0.10), cover(smile, fa));
    }

    if (u_p2.y >= 0.0) {
      vec2 g = vec2(l, uu - 0.52);
      float r = length(g);
      float a = atan(g.x, g.y) / 6.28318;
      float cell = floor(a * 8.0 + 0.5);
      float ca = cell / 8.0 * 6.28318;
      vec2 cc = vec2(sin(ca), cos(ca)) * 0.155;
      float on = fract(cell / 8.0 - u_p2.y);
      float fl = dot(u_fur.rgb, vec3(0.33));
      vec3 sc = fl > 0.5 ? vec3(0.1) : vec3(1.0);
      col = mix(col, sc, cover(length(g - cc) - 0.036, fa) * mix(0.15, 1.0, on * on) * step(r, 0.3));
    }
  }

  if ((u_p2.z > 0.0 || u_p3.z == 1.0 || u_p3.z == 4.0) && isHead && vF.z > -0.25) {
    bool isChibiDogNose = (u_p3.z == 5.0);
    float reach = isChibiDogNose ? 1.06 : (u_p3.z == 1.0 ? 1.34 : (u_p3.z == 4.0 ? 1.36 : (u_p3.z == 3.0 ? 1.12 : 0.97)));
    float drop = isChibiDogNose ? 0.18 : (reach > 1.05 ? 0.24 : 0.26);
    vec2 c = u_headC.xy + (vF.xy * reach - vU.xy * drop) * u_headC.w;
    vec2 g = (p - c) / u_headC.w;
    vec3 nc = isChibiDogNose ? vec3(0.12, 0.09, 0.09) : (reach > 1.05 ? vec3(0.1, 0.07, 0.07) : vec3(0.93, 0.50, 0.55));
    float w2 = (isChibiDogNose ? 0.125 : (reach > 1.05 ? 0.15 : 0.085)) * max(0.55, abs(vF.z));
    float h2 = isChibiDogNose ? 0.085 : (reach > 1.05 ? 0.11 : 0.06);
    col = mix(col, nc, cover((length(g / vec2(w2, h2)) - 1.0) * h2, aa / u_headC.w));
    if (isChibiDogNose) {
      col = mix(col, vec3(1.0), cover(length(g - vec2(-w2 * 0.28, h2 * 0.25)) - h2 * 0.28, aa / u_headC.w) * 0.78);
    }
  }

  float inside = cover(D, aa);
  float ow = u_p1.y;
  float rim = cover(D - ow, aa);
  float shadow = u_p3.x * (0.85 * smoothstep(9.0, -12.0, S) + 0.75 * smoothstep(8.0, -5.0, contact));
  float halo = 0.12 * smoothstep(ow + 3.5, ow, D);
  vec4 c = vec4(0.0, 0.0, 0.0, max(shadow, halo));
  c = c * (1.0 - rim) + vec4(u_outline.rgb, 1.0) * rim;
  c = c * (1.0 - inside) + vec4(col, 1.0) * inside;
  // Premultiplied alpha for clean Canvas 2D compositing
  return vec4(c.rgb * c.a, c.a);
}

void main() {
  vec2 at = gl_FragCoord.xy;
  vec4 c = shade(at);
  vec3 e = fwidth(c.rgb);
  if (max(e.x, max(e.y, e.z)) < 0.06) {
    fragColor = c;
    return;
  }
  fragColor = (
    shade(at + vec2(-0.125, -0.375)) +
    shade(at + vec2( 0.375, -0.125)) +
    shade(at + vec2(-0.375,  0.125)) +
    shade(at + vec2( 0.125,  0.375))
  ) * 0.25;
}
`;

export class CatWebGLRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private primTex: WebGLTexture | null = null;
  private locs: Record<string, WebGLUniformLocation | null> = {};
  private pxScale = 2;

  constructor(pxScale = 2) {
    this.pxScale = pxScale;
    this.canvas = document.createElement("canvas");
    this.canvas.width = CANVAS_W * pxScale;
    this.canvas.height = CANVAS_H * pxScale;
    this.init();
  }

  private compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("Cat shader error:", gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private init() {
    const gl = this.canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;

    const vs = this.compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("Cat program link error:", gl.getProgramInfoLog(prog));
      return;
    }

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      5,
      MAX_PRIMS,
      0,
      gl.RGBA,
      gl.FLOAT,
      new Float32Array(5 * MAX_PRIMS * 4)
    );

    const names = [
      "u_prims",
      "u_view",
      "u_headC",
      "u_headF",
      "u_headL",
      "u_headU",
      "u_fur",
      "u_fur2",
      "u_eye",
      "u_pupil",
      "u_outline",
      "u_lineC",
      "u_inner",
      "u_acc",
      "u_p1",
      "u_p2",
      "u_p3",
    ];
    for (const n of names) {
      this.locs[n] = gl.getUniformLocation(prog, n);
    }

    this.gl = gl;
    this.program = prog;
    this.primTex = tex;
  }

  get available(): boolean {
    return this.gl !== null && this.program !== null && this.primTex !== null;
  }

  drawTo(
    ctx: CanvasRenderingContext2D,
    rig: RigOutput,
    follower: PetFollower,
    style: Style3D
  ) {
    const gl = this.gl;
    const prog = this.program;
    const tex = this.primTex;
    if (!gl || !prog || !tex) return;

    const S = follower.scale;
    const w = this.canvas.width;
    const h = this.canvas.height;

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      5,
      rig.primCount,
      gl.RGBA,
      gl.FLOAT,
      rig.prims.subarray(0, rig.primCount * 20)
    );

    gl.uniform1i(this.locs.u_prims, 0);
    gl.uniform4f(this.locs.u_view, this.pxScale, h, rig.primCount, follower.anim.time);
    gl.uniform4f(this.locs.u_headC, rig.headC[0], rig.headC[1], rig.headC[2], rig.headC[3]);
    gl.uniform4f(this.locs.u_headF, rig.headF[0], rig.headF[1], rig.headF[2], 0);
    gl.uniform4f(this.locs.u_headL, rig.headL[0], rig.headL[1], rig.headL[2], 0);
    gl.uniform4f(this.locs.u_headU, rig.headU[0], rig.headU[1], rig.headU[2], 0);
    gl.uniform4f(this.locs.u_fur, rig.fur[0], rig.fur[1], rig.fur[2], 1);
    gl.uniform4f(this.locs.u_fur2, rig.fur2[0], rig.fur2[1], rig.fur2[2], 1);
    gl.uniform4f(this.locs.u_eye, rig.eye[0], rig.eye[1], rig.eye[2], 1);
    gl.uniform4f(this.locs.u_pupil, rig.pupil[0], rig.pupil[1], rig.pupil[2], 1);
    gl.uniform4f(this.locs.u_outline, rig.outline[0], rig.outline[1], rig.outline[2], 1);
    gl.uniform4f(this.locs.u_lineC, rig.lineC[0], rig.lineC[1], rig.lineC[2], 1);
    gl.uniform4f(this.locs.u_inner, rig.inner[0], rig.inner[1], rig.inner[2], 1);
    gl.uniform4f(this.locs.u_acc, rig.acc[0], rig.acc[1], rig.acc[2], 1);
    gl.uniform4f(this.locs.u_p1, rig.p1[0], rig.p1[1], rig.p1[2], rig.p1[3]);
    gl.uniform4f(this.locs.u_p2, rig.p2[0], rig.p2[1], rig.p2[2], rig.p2[3]);
    gl.uniform4f(this.locs.u_p3, rig.p3[0], rig.p3[1], rig.p3[2], rig.p3[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Rest cushion (matches original Cat Cursor Image 2 golden round mat!)
    const drawW = CANVAS_W * S;
    const drawH = CANVAS_H * S;
    const ox = follower.x - ORIGIN_X * S;
    const oy = follower.y - (CANVAS_H - ORIGIN_Y) * S;

    if (follower.anim.act === Act.sleep) {
      ctx.save();
      ctx.fillStyle = "rgba(235, 198, 92, 0.85)";
      ctx.strokeStyle = "rgba(255, 250, 232, 0.9)";
      ctx.lineWidth = 2.5 * S;
      ctx.beginPath();
      ctx.ellipse(follower.x, follower.y + 2 * S, 48 * S, 19 * S, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Composite GPU-rendered cat onto main 2D overlay
    ctx.drawImage(this.canvas, ox, oy, drawW, drawH);

    // Draw yarn toy during idle play
    if (follower.anim.toyShow > 0.02) {
      this.drawIdleYarn(ctx, follower, ox, oy, S);
    }

    // Draw tossed screen-space bouncing yarn ball or live drag yarn ball
    if (follower.ball) {
      this.drawBouncingYarn(ctx, follower.ball, S, 1);
    }
    if (follower.dragBall) {
      this.drawBouncingYarn(ctx, follower.dragBall, S, follower.dragBall.alpha);
    }

    // Draw comic hand-drawn effects (tap marks, MEOW! bubble, hearts, dizzy stars, Zzz)
    this.drawEffects(ctx, rig, follower, style, ox, oy, S);
  }

  private drawIdleYarn(
    ctx: CanvasRenderingContext2D,
    f: PetFollower,
    ox: number,
    oy: number,
    S: number
  ) {
    const s = yarnAt(f.anim.toyTime);
    const h = f.anim.heading;
    const k = f.anim.toyShow;
    const cx = 120 + s.p.x * Math.cos(h) - s.p.y * Math.sin(h);
    const cy = 58 + (s.p.x * Math.sin(h) + s.p.y * Math.cos(h)) * 0.42 + s.p.z * 0.9075;
    const sx = ox + cx * S;
    const sy = oy + (CANVAS_H - cy) * S;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(k * S, k * S);
    ctx.rotate(-s.turn);
    drawStickerYarnBall(ctx, 11.5);
    ctx.restore();
  }

  private drawBouncingYarn(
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
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.beginPath();
    ctx.ellipse(2 * S, 14 * S, 12.5 * S, 4 * S, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(S, S);
    drawStickerYarnBall(ctx, 13.5, b.spin, b.tailAngle);
    ctx.restore();
  }

  private drawEffects(
    ctx: CanvasRenderingContext2D,
    rig: RigOutput,
    f: PetFollower,
    style: Style3D,
    ox: number,
    oy: number,
    S: number
  ) {
    const a = f.anim;
    const t = a.t;
    const toSx = (x: number) => ox + x * S;
    const toSy = (y: number) => oy + (CANVAS_H - y) * S;
    const hx = toSx(rig.head2D[0]);
    const hy = toSy(rig.head2D[1]);
    const topY = toSy(rig.earTopY);
    const flX = toSx(rig.fl2D[0]);
    const flY = toSy(rig.fl2D[1]);
    const frX = toSx(rig.fr2D[0]);
    const frY = toSy(rig.fr2D[1]);
    const accent = `#${style.accent}`;

    if (a.act === Act.leftPaw || a.act === Act.rightPaw || a.act === Act.bothPaws) {
      const k = (t - 0.08) / 0.32;
      if (k > 0 && k < 1) {
        const way = Math.atan2(-Math.sin(a.heading) * 0.42, Math.cos(a.heading));
        const targets: [number, number, number][] =
          a.act === Act.bothPaws
            ? [
                [flX, flY, way - 0.45],
                [frX, frY, way + 0.45],
              ]
            : a.act === Act.leftPaw
              ? [[flX, flY, way]]
              : [[frX, frY, way]];
        for (const [px, py, baseWay] of targets) {
          drawPawTapBurst(ctx, px, py, baseWay, k, S);
        }
      }
    } else if (a.act === Act.sleep && t > 0.9) {
      for (let i = 0; i < 3; i++) {
        const k = ((t - 0.9) / 2.7 + i / 3) % 1;
        const alpha = Math.min(1, k * 6) * (1 - k);
        const zx = hx + (12 + 17 * k + Math.sin(k * 7) * 2) * S;
        const zy = topY - (4 + 34 * k) * S;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = `900 ${(10 + 9 * k) * S}px "Segoe UI", sans-serif`;
        ctx.lineWidth = 3 * S;
        ctx.strokeStyle = "#FAFAF7";
        ctx.fillStyle = "#22252E";
        ctx.strokeText("Z", zx, zy);
        ctx.fillText("Z", zx, zy);
        ctx.restore();
      }
    } else if (a.act === Act.meow) {
      const pop = Math.min(1, t / 0.13);
      const fade = Math.max(0, (t - 0.88) / 0.22);
      const size = (0.68 + 0.45 * a.loudness) * (pop < 1 ? pop * 1.12 : 1) * (1 - fade * 0.35);
      const al = 1 - fade;
      if (size > 0.05 && al > 0.02) {
        const side = Math.cos(a.heading) > 0.2 ? 1 : -1;
        const word = style.word || "MEOW!";
        ctx.save();
        ctx.globalAlpha = al;
        ctx.font = `900 ${19 * S}px "Comic Sans MS", "Segoe UI Black", sans-serif`;
        const w = Math.max(66 * S, ctx.measureText(word).width + 26 * S);
        const bx = hx + side * 24 * S;
        const by = topY - 26 * S;
        ctx.translate(bx, by);
        ctx.scale(size, size);
        // Little comic thought dots
        for (const [dx, dy, r] of [
          [-side * 12 * S, 22 * S, 3.8 * S],
          [-side * 17 * S, 30 * S, 2.5 * S],
        ]) {
          ctx.fillStyle = "#FFFFFF";
          ctx.strokeStyle = "#141414";
          ctx.lineWidth = 1.8 * S;
          ctx.beginPath();
          ctx.arc(dx, dy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.rotate(-0.04 + Math.sin(t * 18) * 0.02);
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#141414";
        ctx.lineWidth = 2.6 * S;
        ctx.beginPath();
        ctx.ellipse(0, 0, w * 0.5, 16 * S, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#141414";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(word, 0, 1 * S);
        ctx.restore();
      }
    } else if (a.act === Act.purr) {
      drawHeartsAndVibes(ctx, hx, topY, f.x, f.y, t, S, accent);
    } else if (a.act === Act.fall && t > 0.8) {
      const fade = Math.min(1, (t - 0.8) * 5) * Math.min(1, Math.max(0, (2.6 - t) * 4));
      drawOrbitStars(ctx, hx, hy - 26 * S, t, S, fade, accent);
    }
  }
}

export function drawPawTapBurst(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  baseAngle: number,
  k: number,
  S: number
) {
  ctx.save();
  ctx.lineCap = "round";
  for (let i = -2; i <= 2; i++) {
    const q = baseAngle + i * 0.52;
    const r0 = (9 + 7.5 * k) * S;
    const r1 = r0 + 7.5 * (1 - k * 0.55) * S;
    const ux = Math.cos(q);
    const uy = Math.sin(q) * 0.78;
    ctx.strokeStyle = `rgba(255,255,255,${(0.9 * (1 - k)).toFixed(2)})`;
    ctx.lineWidth = 4.2 * S;
    ctx.beginPath();
    ctx.moveTo(px + ux * r0, py + uy * r0);
    ctx.lineTo(px + ux * r1, py + uy * r1);
    ctx.stroke();
    ctx.strokeStyle = `rgba(25,25,28,${(1 - k).toFixed(2)})`;
    ctx.lineWidth = 1.9 * S;
    ctx.beginPath();
    ctx.moveTo(px + ux * r0, py + uy * r0);
    ctx.lineTo(px + ux * r1, py + uy * r1);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStickerYarnBall(
  ctx: CanvasRenderingContext2D,
  r: number,
  spin = 0,
  tailAngle = 0.25
) {
  ctx.save();
  // Loose wavy golden yarn tail with crisp white sticker outline (matches Cat cursor Drag yarn!)
  ctx.save();
  ctx.rotate(tailAngle);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(r * 0.6, r * 0.45);
  ctx.bezierCurveTo(r * 1.45, r * 0.85, r * 1.8, -r * 0.15, r * 2.55, r * 0.35);
  ctx.strokeStyle = "#FAFAF7";
  ctx.lineWidth = 5.0;
  ctx.stroke();
  ctx.strokeStyle = "#E5B437";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();

  // White sticker halo
  ctx.fillStyle = "#FAFAF7";
  ctx.beginPath();
  ctx.arc(0, 0, r + 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Golden yarn body
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 1, 0, 0, r);
  g.addColorStop(0, "#F7D977");
  g.addColorStop(0.7, "#E5B437");
  g.addColorStop(1, "#C49123");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Clipped rotating Bezier yarn wraps (exact Overlay.cs look)
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.5, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = "rgba(138, 96, 18, 0.62)";
  ctx.lineWidth = 1.25;
  const groups: [number, number][] = [
    [0.5, 5],
    [-1.0, 4],
    [2.2, 4],
  ];
  for (const [turn, lines] of groups) {
    ctx.save();
    ctx.rotate(turn - spin);
    for (let i = 0; i < lines; i++) {
      const q = -r * 0.5 + i * (r * 0.25);
      ctx.beginPath();
      ctx.moveTo(-r, q - 4);
      ctx.bezierCurveTo(-r * 0.3, q + 3, r * 0.25, q + 3.5, r * 0.85, q - 2.5);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  ctx.strokeStyle = "#8C6318";
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawHeartsAndVibes(
  ctx: CanvasRenderingContext2D,
  hx: number,
  topY: number,
  feetX: number,
  feetY: number,
  t: number,
  S: number,
  accent: string
) {
  for (let i = 0; i < 4; i++) {
    const k = t / 1.5 - i * 0.16;
    if (k <= 0 || k >= 1) continue;
    const x = hx + (i % 2 === 0 ? 1 : -1) * (17 + i * 4) * S + Math.sin(k * 8) * 2 * S;
    const y = topY - (8 + 34 * k) * S;
    const r = (5.8 + (i % 3) * 1.5) * S;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.8);
    ctx.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.8, -r * 1.25, 0, -r * 0.45);
    ctx.bezierCurveTo(r * 0.8, -r * 1.25, r * 1.5, -r * 0.1, 0, r * 0.8);
    ctx.closePath();
    ctx.strokeStyle = "#FAFAF7";
    ctx.lineWidth = 2.6 * S;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }
  // Gentle side shake lines (( ))
  const v = Math.sin(t * 45) * S;
  ctx.save();
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const lx = feetX + side * (44 + i * 6) * S + side * v;
      const ly = feetY - 36 * S;
      ctx.strokeStyle = i === 0 ? "rgba(110,110,120,0.75)" : "rgba(110,110,120,0.35)";
      ctx.lineWidth = 1.6 * S;
      ctx.beginPath();
      ctx.moveTo(lx, ly - 10 * S);
      ctx.quadraticCurveTo(lx + side * 4.5 * S, ly, lx, ly + 10 * S);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawOrbitStars(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  S: number,
  alpha: number,
  accent: string
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  for (let i = 0; i < 5; i++) {
    const q = (i / 5) * Math.PI * 2 + t * 4;
    const x = cx + Math.cos(q) * 24 * S;
    const y = cy + Math.sin(q) * 7.5 * S;
    const r = (4.4 - Math.sin(q)) * S;
    ctx.beginPath();
    for (let j = 0; j < 10; j++) {
      const a = (j / 10) * Math.PI * 2 - Math.PI / 2;
      const k = j % 2 === 0 ? r : r * 0.48;
      if (j === 0) ctx.moveTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
      else ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
    }
    ctx.closePath();
    ctx.strokeStyle = "#FAFAF7";
    ctx.lineWidth = 2.4 * S;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fill();
  }
  ctx.restore();
}
