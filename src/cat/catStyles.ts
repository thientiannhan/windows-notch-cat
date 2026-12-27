import type { CatColor } from "../types";

export type Animal3D = "cat" | "fox" | "bunny" | "bear" | "dog" | "chibidog";
export type Accessory3D = "none" | "collar" | "bow" | "santa";

export interface Style3D {
  animal: Animal3D;
  /** 0 solid, 1 tabby, 2 tuxedo, 3 patches, 4 points, 5 spots, 6 urajiro (chibi dog), 7 panda */
  pattern: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** 0 = perky ears + curled tail, 1 = big Corgi ears + bobtail, 2 = floppy ears + plumed tail, 3 = round panda ears + bobtail */
  dogStyle?: 0 | 1 | 2 | 3;
  /** Show cute oval eyebrow beans on chibi dog */
  eyebrows?: boolean;
  fur: string;
  fur2: string;
  eye: string;
  pupil: string;
  pupilSize: number;
  eyeSize: number;
  outline: string;
  outlineWidth: number;
  inner: string;
  nose: boolean;
  accent: string;
  accessory: Accessory3D;
  accessoryColor: string;
  chub: number;
  head: number;
  ears: number;
  tail: number;
  fluff: number;
  word: string;
}

const BASE_CAT: Style3D = {
  animal: "cat",
  pattern: 0,
  dogStyle: 0,
  eyebrows: false,
  fur: "050505",
  fur2: "2A2A2A",
  eye: "E5B437",
  pupil: "050505",
  pupilSize: 0.68,
  eyeSize: 1.0,
  outline: "FAFAF7",
  outlineWidth: 1.0,
  inner: "161616",
  nose: false,
  accent: "E5B437",
  accessory: "none",
  accessoryColor: "D8392F",
  chub: 1.0,
  head: 1.0,
  ears: 1.0,
  tail: 1.0,
  fluff: 1.0,
  word: "MEOW!",
};

export const STYLES_3D: Record<string, Style3D> = {
  black: { ...BASE_CAT },
  orange: {
    ...BASE_CAT,
    pattern: 1,
    fur: "F08C2E",
    fur2: "B9531A",
    eye: "FFFFFF",
    pupil: "1A1210",
    pupilSize: 0.84,
    inner: "F6B07A",
    accent: "F08C2E",
  },
  tuxedo: {
    ...BASE_CAT,
    pattern: 2,
    fur: "17181C",
    fur2: "FBFAF6",
    eye: "8CCB5E",
    pupil: "0B0B0B",
    pupilSize: 0.7,
    outline: "FAFAF7",
    inner: "E9A7A7",
    nose: true,
    accessory: "bow",
    accent: "E05858",
  },
  calico: {
    ...BASE_CAT,
    pattern: 3,
    fur: "FBF5EA",
    fur2: "E58A3A",
    eye: "5B9E6B",
    pupil: "171310",
    pupilSize: 0.74,
    outline: "FAF5EC",
    inner: "F2B6AC",
    nose: true,
    accent: "E58A3A",
  },
  ragdoll: {
    ...BASE_CAT,
    pattern: 4,
    fur: "EFE2CC",
    fur2: "4A382F",
    eye: "6FB6E8",
    pupil: "14202B",
    pupilSize: 0.62,
    inner: "6B5145",
    accent: "6FB6E8",
  },
  gray: {
    ...BASE_CAT,
    pattern: 1,
    fur: "8E97A3",
    fur2: "59626F",
    eye: "F2D24B",
    pupil: "15181C",
    pupilSize: 0.66,
    inner: "C8A3A6",
    nose: true,
    accessory: "collar",
    accessoryColor: "D8392F",
    chub: 1.1,
    accent: "F2D24B",
  },
  shorthair: {
    ...BASE_CAT,
    pattern: 1,
    fur: "8E97A3",
    fur2: "59626F",
    eye: "F2D24B",
    pupil: "15181C",
    pupilSize: 0.66,
    inner: "C8A3A6",
    nose: true,
    accessory: "collar",
    accessoryColor: "EA8738",
    chub: 1.14,
    accent: "F2D24B",
  },
  white: {
    ...BASE_CAT,
    pattern: 0,
    fur: "F8F8F5",
    fur2: "E2E5EC",
    eye: "56AEF0",
    pupil: "0F1722",
    pupilSize: 0.68,
    outline: "E8ECF2",
    inner: "F4B2B8",
    nose: true,
    accent: "56AEF0",
  },
  cream: {
    ...BASE_CAT,
    pattern: 1,
    fur: "F3E0C4",
    fur2: "C8A377",
    eye: "7BA368",
    pupil: "1B1712",
    pupilSize: 0.7,
    inner: "F2C2BA",
    nose: true,
    accent: "E2AE73",
  },
  mochi: {
    ...BASE_CAT,
    pattern: 4,
    fur: "FFF8FA",
    fur2: "F7BDD0",
    eye: "E26D9A",
    pupil: "24131B",
    pupilSize: 0.76,
    inner: "F7A8C0",
    nose: true,
    accessory: "bow",
    accessoryColor: "F0719E",
    chub: 1.14,
    accent: "F0719E",
  },
  galaxy: {
    ...BASE_CAT,
    pattern: 5,
    fur: "1D173B",
    fur2: "4F3B9E",
    eye: "F7CE5B",
    pupil: "120D24",
    pupilSize: 0.66,
    inner: "B98CE8",
    accessory: "collar",
    accessoryColor: "7C62E8",
    accent: "F7CE5B",
  },
  kitsune: {
    ...BASE_CAT,
    animal: "fox",
    pattern: 2,
    fur: "E2642B",
    fur2: "FFF6EA",
    eye: "2A1712",
    pupil: "1A0E0A",
    pupilSize: 0.9,
    eyeSize: 0.85,
    inner: "3A2019",
    nose: true,
    ears: 1.05,
    tail: 1.05,
    fluff: 2.6,
    accent: "E2642B",
    word: "YIP!",
  },
  puppy3d: {
    ...BASE_CAT,
    animal: "dog",
    pattern: 3,
    fur: "FFF4E2",
    fur2: "C97A3E",
    eye: "2A1B12",
    pupil: "1B110B",
    pupilSize: 0.9,
    outline: "FAFAF7",
    inner: "A86A3D",
    nose: true,
    accessory: "collar",
    accessoryColor: "3E8EDE",
    accent: "E68E45",
    word: "WOOF!",
  },
  // 5 Ultra-Cute 3D Chibi Dogs (full 3D motion + LINE-sticker cuteness & dark closed outline)
  samoyed: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 0,
    eyebrows: false,
    pattern: 0,
    fur: "FFFFFF",
    fur2: "FFF8F5",
    inner: "F6A8B8",
    eye: "1D1716",
    pupil: "1D1716",
    pupilSize: 0.92,
    eyeSize: 1.08,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.16,
    head: 1.12,
    ears: 0.95,
    tail: 0.92,
    fluff: 2.3,
    nose: true,
    accent: "F28BA8",
    word: "WOOF!",
  },
  shiba: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 0,
    eyebrows: true,
    pattern: 6,
    fur: "F29B38",
    fur2: "FFF5E0",
    inner: "F4A3AC",
    accessoryColor: "FFF2D4",
    eye: "241914",
    pupil: "241914",
    pupilSize: 0.92,
    eyeSize: 1.08,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.14,
    head: 1.12,
    ears: 1.0,
    tail: 0.9,
    fluff: 2.0,
    nose: true,
    accent: "F39A27",
    word: "WOOF!",
  },
  corgi: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 1,
    eyebrows: true,
    pattern: 6,
    fur: "EB9338",
    fur2: "FFF8EE",
    inner: "F6A6B2",
    accessoryColor: "FFF2D6",
    eye: "241914",
    pupil: "241914",
    pupilSize: 0.92,
    eyeSize: 1.1,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.2,
    head: 1.12,
    ears: 1.25,
    tail: 0.35,
    fluff: 2.2,
    nose: true,
    accent: "EB9338",
    word: "WOOF!",
  },
  shiba_black: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 0,
    eyebrows: true,
    pattern: 6,
    fur: "2E2D36",
    fur2: "FFF5E4",
    inner: "F3A1AC",
    accessoryColor: "E89D52",
    eye: "1B1513",
    pupil: "1B1513",
    pupilSize: 0.92,
    eyeSize: 1.08,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.14,
    head: 1.12,
    ears: 1.0,
    tail: 0.9,
    fluff: 2.0,
    nose: true,
    accent: "E89D52",
    word: "WOOF!",
  },
  golden: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 2,
    eyebrows: false,
    pattern: 6,
    fur: "F2C26B",
    fur2: "FFF6E0",
    inner: "E5A655",
    eye: "261B14",
    pupil: "261B14",
    pupilSize: 0.92,
    eyeSize: 1.1,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.16,
    head: 1.13,
    ears: 1.0,
    tail: 0.95,
    fluff: 2.3,
    nose: true,
    accent: "E9B949",
    word: "WOOF!",
  },
  panda: {
    ...BASE_CAT,
    animal: "chibidog",
    dogStyle: 3,
    eyebrows: false,
    pattern: 7,
    fur: "FFFFFF",
    fur2: "23222A",
    inner: "23222A",
    eye: "141215",
    pupil: "141215",
    pupilSize: 0.9,
    eyeSize: 1.0,
    outline: "231E1D",
    outlineWidth: 1.05,
    chub: 1.28,
    head: 1.15,
    ears: 1.05,
    tail: 0.35,
    fluff: 1.6,
    nose: true,
    accent: "F28BA8",
    word: "MUNCH!",
  },
};

export function usesSpriteSheet(color: CatColor, prefer2dDogs = false): boolean {
  if (color === "custom_dog") return true;
  if (!prefer2dDogs) return false;
  return (
    color === "samoyed" ||
    color === "shiba" ||
    color === "shiba_black" ||
    color === "golden" ||
    color === "corgi"
  );
}

export function style3DFor(color: CatColor): Style3D {
  return STYLES_3D[color] ?? STYLES_3D.black;
}

export function hexToRgbNorm(hex: string): [number, number, number] {
  const v = parseInt(hex.replace("#", ""), 16) || 0;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
