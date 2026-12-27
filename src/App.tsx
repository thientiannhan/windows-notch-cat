import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { CatOverlay } from "./cat/CatOverlay";
import { DockWindow } from "./dock/DockWindow";
import { NotchWindow } from "./notch/NotchWindow";

function resolveWindowMode(): "cat" | "notch" | "dock" {
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get("window");
  if (queryMode === "notch") return "notch";
  if (queryMode === "dock") return "dock";
  if (queryMode === "cat") return "cat";

  try {
    const label = getCurrentWebviewWindow().label;
    if (label === "notch-window") return "notch";
    if (label === "dock-window") return "dock";
  } catch {
    // Browser preview fallback
  }
  return "cat";
}

export default function App() {
  const mode = resolveWindowMode();
  if (mode === "notch") return <NotchWindow />;
  if (mode === "dock") return <DockWindow />;
  return <CatOverlay />;
}
