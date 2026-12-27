import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { ALL_CAT_BREEDS, type CatColor, type CatMode, type CursorPayload, type Settings } from "../types";
import { Act, PetFollower, RigBuilder, type MouseSample } from "./catRig3d";
import { style3DFor, usesSpriteSheet } from "./catStyles";
import { CatWebGLRenderer } from "./catWebgl";
import { DogSpriteRenderer } from "./dogSpriteRenderer";

const COLORS = new Set<string>(ALL_CAT_BREEDS.map((b) => b.key));
const MODES = new Set<string>(["follow", "roam", "sleep"]);
const BASE_SCALE = 0.88;

export function CatOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const follower = new PetFollower(window.innerWidth, window.innerHeight);
    follower.scale = BASE_SCALE;
    const rigBuilder = new RigBuilder();
    const webgl = new CatWebGLRenderer(2);
    const dogSprites = new DogSpriteRenderer();
    dogSprites.preloadBuiltin();

    let color: CatColor = "black";
    let prefer2dDogs = (() => {
      try {
        return localStorage.getItem("wnc_dog_render_mode") === "2d";
      } catch {
        return false;
      }
    })();
    const sample: MouseSample = {
      x: window.innerWidth * 0.55,
      y: window.innerHeight * 0.55,
      left: false,
      right: false,
      middle: false,
      busy: false,
      screenW: window.innerWidth,
      screenH: window.innerHeight,
      leftClicks: 0,
      rightClicks: 0,
      middleClicks: 0,
      scroll: 0,
      inUi: false,
    };

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      follower.resize(w, h);
      sample.screenW = w;
      sample.screenH = h;
    };
    resize();
    window.addEventListener("resize", resize);

    let disposed = false;
    const unlisten: UnlistenFn[] = [];
    const on = <T,>(name: string, cb: (p: T) => void) => {
      listen<T>(name, (e) => !disposed && cb(e.payload))
        .then((u) => (disposed ? u() : unlisten.push(u)))
        .catch(() => {});
    };

    const setColor = (c: string) => {
      if (COLORS.has(c)) color = c as CatColor;
    };

    const applySettings = (s: Settings) => {
      setColor(s.catColor);
      if (MODES.has(s.catMode)) follower.setMode(s.catMode);
      follower.scale = BASE_SCALE * (s.catScale || 1);
    };

    invoke<Settings>("get_settings")
      .then((s) => {
        if (!disposed) applySettings(s);
      })
      .catch(() => {});

    on<Settings>("settings-changed", applySettings);
    on<CursorPayload>("cursor-position", (p) => {
      sample.x = p.x;
      sample.y = p.y;
      sample.screenW = p.screenW || window.innerWidth;
      sample.screenH = p.screenH || window.innerHeight;
      sample.left = Boolean(p.left);
      sample.right = Boolean(p.right);
      sample.middle = Boolean(p.middle);
      sample.busy = Boolean(p.busy);
      sample.leftClicks += p.leftClicks || 0;
      sample.rightClicks += p.rightClicks || 0;
      sample.middleClicks += p.middleClicks || 0;
      sample.scroll += p.scroll || 0;
      sample.inUi = Boolean(p.inUi);
    });
    on<null>("cat-wake", () => {
      last = performance.now();
      follower.wake();
    });
    on<string>("dog-render-mode-changed", (mode) => {
      prefer2dDogs = mode === "2d";
    });
    on<string>("cat-color-changed", setColor);
    on<string>("cat-mode-changed", (m) => {
      if (MODES.has(m)) follower.setMode(m as CatMode);
    });
    on<number>("cat-scale-changed", (s) => {
      follower.scale = BASE_SCALE * s;
    });
    on<number>("cat-volume", (loud) => {
      follower.triggerVolume(typeof loud === "number" ? loud : 0.7);
    });
    on<null>("cat-toss", () => follower.tossYarn());
    on<string>("cat-action", (a) => follower.triggerAction(a));
    on("custom-sprites-updated", () => dogSprites.reloadCustom());

    let raf = 0;
    let last = performance.now();
    const onVisibility = () => {
      if (!document.hidden) {
        last = performance.now();
        follower.wake();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const frame = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;

      follower.step(dt, sample);
      sample.leftClicks = 0;
      sample.rightClicks = 0;
      sample.middleClicks = 0;
      sample.scroll = 0;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (
        usesSpriteSheet(color, prefer2dDogs) &&
        (color !== "corgi" || dogSprites.hasPack("corgi"))
      ) {
        dogSprites.drawTo(ctx, follower, color);
      } else if (webgl.available) {
        const style = style3DFor(color);
        const spinner = follower.anim.act === Act.loading ? (follower.anim.time * 1.1) % 1 : -1;
        const rig = rigBuilder.build(
          follower.anim.pose,
          style,
          follower.anim.heading + follower.anim.spin,
          follower.anim.eyes,
          spinner,
          follower.anim.time,
          1.0
        );
        webgl.drawTo(ctx, rig, follower, style);
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", resize);
      unlisten.forEach((u) => u());
    };
  }, []);

  return <canvas ref={canvasRef} className="cat-canvas" />;
}
