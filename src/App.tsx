import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { DockWindow } from "./dock/DockWindow";
import { NotchWindow } from "./notch/NotchWindow";

function resolveWindowMode(): "notch" | "dock" {
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get("window");
  if (queryMode === "dock") return "dock";
  if (queryMode === "notch") return "notch";

  try {
    const label = getCurrentWebviewWindow().label;
    if (label === "dock-window") return "dock";
  } catch {
    // Browser preview fallback
  }
  return "notch";
}

export default function App() {
  return resolveWindowMode() === "dock" ? <DockWindow /> : <NotchWindow />;
}
