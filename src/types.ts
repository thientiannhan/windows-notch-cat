export type CatColor =
  // 13 Cat Cursor 3D SDF Coats
  | "black"
  | "orange"
  | "white"
  | "calico"
  | "ragdoll"
  | "mochi"
  | "kitsune"
  | "galaxy"
  | "shorthair"
  | "tuxedo"
  | "gray"
  | "cream"
  | "puppy3d"
  | "panda"
  // 6 Dog / Sprite Presets
  | "samoyed"
  | "shiba"
  | "corgi"
  | "shiba_black"
  | "golden"
  | "custom_dog";

export type CatMode = "follow" | "roam" | "sleep";

export type NotchTheme = "classic" | "liquid" | "frost" | "smoke" | "light";

export type NotchShape = "notch" | "pill";

export function isDogBreed(color: CatColor): boolean {
  return (
    color === "shiba" ||
    color === "shiba_black" ||
    color === "corgi" ||
    color === "samoyed" ||
    color === "golden" ||
    color === "puppy3d" ||
    color === "custom_dog"
  );
}

export interface BreedMeta {
  key: CatColor;
  label: string;
  shortLabel: string;
  swatch: string;
  species: "cat" | "dog";
}

export const LUNA_CATS: BreedMeta[] = [
  {
    key: "black",
    label: "Midnight (Cat Cursor 3D gốc)",
    shortLabel: "Midnight",
    swatch: "radial-gradient(circle at 65% 38%,#E5B437 0%,#E5B437 22%,#050505 26%)",
    species: "cat",
  },
  {
    key: "orange",
    label: "Marmalade (Cam sọc)",
    shortLabel: "Cam",
    swatch: "linear-gradient(135deg,#F08C2E 52%,#B9531A 100%)",
    species: "cat",
  },
  {
    key: "tuxedo",
    label: "Tuxedo (Nơ đỏ)",
    shortLabel: "Tuxedo",
    swatch: "linear-gradient(135deg,#17181C 52%,#FBFAF6 52%)",
    species: "cat",
  },
  {
    key: "calico",
    label: "Calico (Tam thể)",
    shortLabel: "Calico",
    swatch: "linear-gradient(135deg,#E58A3A 33%,#FBF5EA 33% 66%,#171310 66%)",
    species: "cat",
  },
  {
    key: "ragdoll",
    label: "Siamese / Ragdoll",
    shortLabel: "Ragdoll",
    swatch: "linear-gradient(135deg,#EFE2CC 44%,#4A382F 100%)",
    species: "cat",
  },
  {
    key: "gray",
    label: "Smoke (Xám)",
    shortLabel: "Smoke",
    swatch: "linear-gradient(135deg,#8E97A3 52%,#59626F 100%)",
    species: "cat",
  },
  {
    key: "white",
    label: "Snow (Trắng)",
    shortLabel: "Trắng",
    swatch: "radial-gradient(circle at 65% 38%,#56AEF0 0%,#56AEF0 18%,#F8F8F5 23%)",
    species: "cat",
  },
  {
    key: "kitsune",
    label: "Fox (Cáo 3D)",
    shortLabel: "Fox",
    swatch: "linear-gradient(135deg,#E2642B 52%,#FFF6EA 52%)",
    species: "cat",
  },
];

export const EXTRA_CATS: BreedMeta[] = [
  {
    key: "mochi",
    label: "Mochi Hồng 3D",
    shortLabel: "Mochi",
    swatch: "linear-gradient(135deg,#FFF8FA 35%,#F7BDD0 100%)",
    species: "cat",
  },
  {
    key: "galaxy",
    label: "Galaxy 3D",
    shortLabel: "Galaxy",
    swatch: "linear-gradient(135deg,#1D173B 30%,#4F3B9E 70%,#F7CE5B 100%)",
    species: "cat",
  },
  {
    key: "shorthair",
    label: "Smoke BSH 3D",
    shortLabel: "BSH",
    swatch: "linear-gradient(135deg,#8E97A3 40%,#59626F 100%)",
    species: "cat",
  },
  {
    key: "cream",
    label: "Cream 3D",
    shortLabel: "Kem",
    swatch: "linear-gradient(135deg,#F3E0C4 55%,#C8A377 100%)",
    species: "cat",
  },
  {
    key: "puppy3d",
    label: "Puppy 3D",
    shortLabel: "Puppy 3D",
    swatch: "linear-gradient(135deg,#C97A3E 52%,#FFF4E2 52%)",
    species: "dog",
  },
];

export const CHIBI_DOGS: BreedMeta[] = [
  {
    key: "samoyed",
    label: "Cún Trắng 3D Chibi (có tùy chọn 2D)",
    shortLabel: "Cún Trắng",
    swatch: "linear-gradient(135deg,#FFFFFF 60%,#F5B2B8 100%)",
    species: "dog",
  },
  {
    key: "shiba",
    label: "Shiba 3D Chibi (có tùy chọn 2D)",
    shortLabel: "Shiba",
    swatch: "linear-gradient(135deg,#F29B38 52%,#FFF5E0 52%)",
    species: "dog",
  },
  {
    key: "corgi",
    label: "Corgi 3D Chibi (tai to, chân ngắn, đuôi cụt)",
    shortLabel: "Corgi",
    swatch: "linear-gradient(135deg,#EB9338 52%,#FFF8EE 52%)",
    species: "dog",
  },
  {
    key: "shiba_black",
    label: "Shiba Đen 3D Chibi (có tùy chọn 2D)",
    shortLabel: "Shiba Đen",
    swatch: "linear-gradient(135deg,#2E2D36 54%,#E89D52 54% 78%,#FFF5E4 78%)",
    species: "dog",
  },
  {
    key: "golden",
    label: "Cún Kem 3D Chibi (tai cụp, có tùy chọn 2D)",
    shortLabel: "Cún Kem",
    swatch: "linear-gradient(135deg,#F2C26B 56%,#FFF6E0 56%)",
    species: "dog",
  },
  {
    key: "panda",
    label: "Panda Mập 3D Chibi",
    shortLabel: "Panda",
    swatch: "radial-gradient(circle at 35% 35%,#23222A 0%,#23222A 24%,#FFFFFF 26%,#FFFFFF 72%,#23222A 74%)",
    species: "dog",
  },
];

export const CUSTOM_DOG_META: BreedMeta = {
  key: "custom_dog",
  label: "Ảnh 2×2 tự tải",
  shortLabel: "Tùy chỉnh",
  swatch: "linear-gradient(135deg,#7C72F2 50%,#F2B6AC 50%)",
  species: "dog",
};

export const ALL_CAT_BREEDS: BreedMeta[] = [
  ...LUNA_CATS,
  ...EXTRA_CATS,
  ...CHIBI_DOGS,
  CUSTOM_DOG_META,
];

export interface Settings {
  catColor: CatColor;
  catMode: CatMode;
  catScale: number;
  catEnabled: boolean;
  notchVisible: boolean;
  dockVisible: boolean;
  replaceTaskbar: boolean;
  notchTheme: NotchTheme;
  notchShape: NotchShape;
}

export interface CursorPayload {
  x: number;
  y: number;
  screenW: number;
  screenH: number;
  left?: boolean;
  right?: boolean;
  middle?: boolean;
  busy?: boolean;
  leftClicks?: number;
  rightClicks?: number;
  middleClicks?: number;
  scroll?: number;
  inUi?: boolean;
}

export interface HoverPayload {
  hovered: boolean;
  dragging: boolean;
}

export interface MediaInfo {
  title: string;
  artist: string;
  isPlaying: boolean;
  hasSession: boolean;
}

export interface TelemetryPayload {
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskFreeGb: number;
  diskTotalGb: number;
  diskUsedPercent: number;
  batteryPercent: number | null;
  batteryCharging: boolean;
  media: MediaInfo;
}

export interface ShelfItem {
  id: string;
  kind: "text" | "file";
  label: string;
  textContent?: string;
  fileSize?: number;
  mimeType?: string;
  objectUrl?: string;
  createdAt: number;
}

export interface WinEntry {
  hwnd: number;
  title: string;
  exe: string;
  active: boolean;
  minimized: boolean;
  icon: string | null;
}

export interface QuickState {
  volume: number;
  muted: boolean;
  hasAudio: boolean;
  audioDeviceId: string;
  audioDeviceName: string;
  audioHeadphones: boolean;
  brightness: number | null;
  wifiOn: boolean | null;
  wifiName: string;
  online: boolean;
  bluetoothOn: boolean | null;
  btDeviceName: string;
  powerMode: "efficiency" | "balanced" | "performance" | string;
  powerPlanName: string;
  batteryPercent: number | null;
  batteryCharging: boolean;
  batteryPlugged: boolean;
  batteryMinutes: number | null;
}

export interface WifiNetwork {
  ssid: string;
  signal: number;
  secure: boolean;
  known: boolean;
  connected: boolean;
  profile: string;
}

export interface WifiScanResult {
  networks: WifiNetwork[];
  blocked: boolean;
  wifiOn: boolean;
}

export interface BluetoothDeviceInfo {
  name: string;
  connected: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  headphones: boolean;
  active: boolean;
}

export interface PowerPlanInfo {
  id: string;
  name: string;
  active: boolean;
}

export interface PowerDetails {
  mode: string;
  plans: PowerPlanInfo[];
}

export type TaskTag = "work" | "personal" | "study" | "health" | "urgent";

export interface TaskTagMeta {
  key: TaskTag;
  label: string;
  dot: string;
  bgDark: string;
  bgLight: string;
  borderDark: string;
  borderLight: string;
}

export const TASK_TAGS: TaskTagMeta[] = [
  {
    key: "work",
    label: "Công việc",
    dot: "#93C5FD",
    bgDark: "rgba(147, 197, 253, 0.14)",
    bgLight: "rgba(147, 197, 253, 0.24)",
    borderDark: "rgba(147, 197, 253, 0.34)",
    borderLight: "rgba(59, 130, 246, 0.30)",
  },
  {
    key: "personal",
    label: "Cá nhân",
    dot: "#FDBA74",
    bgDark: "rgba(253, 186, 116, 0.14)",
    bgLight: "rgba(253, 186, 116, 0.26)",
    borderDark: "rgba(253, 186, 116, 0.34)",
    borderLight: "rgba(234, 88, 12, 0.28)",
  },
  {
    key: "study",
    label: "Học tập",
    dot: "#C4B5FD",
    bgDark: "rgba(196, 181, 253, 0.15)",
    bgLight: "rgba(196, 181, 253, 0.26)",
    borderDark: "rgba(196, 181, 253, 0.34)",
    borderLight: "rgba(124, 58, 237, 0.28)",
  },
  {
    key: "health",
    label: "Sức khỏe",
    dot: "#86EFAC",
    bgDark: "rgba(134, 239, 172, 0.14)",
    bgLight: "rgba(134, 239, 172, 0.26)",
    borderDark: "rgba(134, 239, 172, 0.32)",
    borderLight: "rgba(22, 163, 74, 0.26)",
  },
  {
    key: "urgent",
    label: "Gấp",
    dot: "#FDA4AF",
    bgDark: "rgba(253, 164, 175, 0.15)",
    bgLight: "rgba(253, 164, 175, 0.28)",
    borderDark: "rgba(253, 164, 175, 0.36)",
    borderLight: "rgba(225, 29, 72, 0.28)",
  },
];

export interface TaskItem {
  id: string;
  title: string;
  done: boolean;
  pinned: boolean;
  dueTime: string | null;
  dueDate?: string | null;
  tag?: TaskTag | null;
  createdAt: number;
}
