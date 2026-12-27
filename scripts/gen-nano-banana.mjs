#!/usr/bin/env node
/**
 * Generate 2x2 chibi pet sprite sheets using Google Gemini Nano Banana models
 * (`gemini-nano-banana-3`, `gemini-3-pro-image`, `gemini-nano-banana-2.1`) via the Interactions API.
 *
 * Batch mode (generates Corgi & Golden Retriever floppy-ear sheets and slices them automatically):
 *   $env:GEMINI_API_KEY = "AIza..."
 *   npm run gen:dogs
 *
 * Single sheet mode:
 *   $env:GEMINI_API_KEY = "AIza..."
 *   node scripts/gen-nano-banana.mjs --prompt "..." --out sheet.png [--ref ref.jpg] [--model gemini-nano-banana-3]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function argVal(flag, fallback = "") {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey || apiKey.length < 20) {
  console.error(
    "Missing or invalid GEMINI_API_KEY environment variable.\n" +
      "Get a key at https://aistudio.google.com/apikey and set it in PowerShell:\n" +
      '  $env:GEMINI_API_KEY = "YOUR_REAL_KEY"\n' +
      "Then run:\n" +
      "  npm run gen:dogs"
  );
  process.exit(1);
}

const MODELS = ["gemini-nano-banana-3", "gemini-3-pro-image", "gemini-nano-banana-2.1"];

const BASE_STYLE =
  "A single square (1:1) kawaii 2D chibi vector sticker sprite sheet in a clean 2x2 grid, " +
  "matching a cute thick-outlined Japanese LINE sticker set. " +
  "Flat uniform solid light sky-blue background (#D5E9FD) everywhere — NO gradients, NO grid lines, " +
  "NO borders, NO text, NO watermarks. Bold smooth completely closed dark charcoal-black outlines (#1B1918), " +
  "flat cel-shading, rosy pink oval cheek blushes, happy smiling mouths with pink tongues. " +
  "Generous empty #D5E9FD sky-blue margins between all 4 quadrants and edges: " +
  "Top-Left: sitting upright facing front. " +
  "Top-Right: lying down resting happily on belly facing front-right. " +
  "Bottom-Left: playful walking trot clearly facing RIGHT. " +
  "Bottom-Right: sitting raising the front paw on the viewer's LEFT side waving, showing pink paw pads. ";

const BATCH_SPECS = [
  {
    name: "corgi",
    flag: "-CorgiSheet",
    out: "scripts/.cache/corgi_sheet.png",
    prompt:
      BASE_STYLE +
      "Character: adorable chubby Pembroke Welsh Corgi puppy with warm orange-fawn coat (#E89238), " +
      "pure cream-white (#FFF9F0) chest ruff, muzzle, belly, and stubby paws, big upright rounded-triangular Corgi ears " +
      "with soft pink inner ears, stubby short legs, cute fluffy bobtail.",
  },
  {
    name: "golden",
    flag: "-GoldenSheet",
    out: "scripts/.cache/golden_sheet.png",
    prompt:
      BASE_STYLE +
      "Character: adorable chubby fluffy Golden Retriever puppy with warm honey cream-gold coat (#F2C16B), " +
      "lighter cream chest fluff, muzzle, and paws (#FFF4D9), cute floppy rounded golden ears (#DDA046), fluffy wagging tail.",
  },
];

async function generateOne(prompt, outPath, refPath = "", preferredModel = "") {
  const candidates = preferredModel
    ? [preferredModel, ...MODELS.filter((m) => m !== preferredModel)]
    : MODELS;

  const input = [{ type: "text", text: prompt }];
  if (refPath) {
    const absRef = path.resolve(refPath);
    const ext = path.extname(absRef).toLowerCase();
    const mime = ext === ".png" ? "image/png" : "image/jpeg";
    const b64 = fs.readFileSync(absRef).toString("base64");
    input.push({ type: "image", mime_type: mime, data: b64 });
  }

  let lastErr = "";
  for (const model of candidates) {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
        "Api-Revision": "2026-05-20",
      },
      body: JSON.stringify({
        model,
        input,
        response_format: {
          type: "image",
          aspect_ratio: "1:1",
          image_size: "1K",
        },
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      lastErr = `${model} (${res.status}): ${txt.slice(0, 300)}`;
      console.warn(`Model ${model} unavailable (${res.status}), trying next...`);
      continue;
    }

    const json = await res.json();
    let imgB64 = json?.output_image?.data ?? null;
    if (!imgB64 && Array.isArray(json?.steps)) {
      for (const step of json.steps) {
        if (Array.isArray(step?.content)) {
          for (const part of step.content) {
            if (part?.type === "image" && part?.data) {
              imgB64 = part.data;
            }
          }
        }
      }
    }

    if (!imgB64) {
      lastErr = `${model}: no image data returned.`;
      continue;
    }

    const absOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, Buffer.from(imgB64, "base64"));
    console.log(`Saved [${model}] sprite sheet to: ${absOut}`);
    return absOut;
  }

  throw new Error(`All Gemini Nano Banana models failed. Last error: ${lastErr}`);
}

const isBatch = process.argv.includes("--all");
if (isBatch) {
  const psArgs = [
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.resolve("scripts/extract-dog-sprites.ps1"),
  ];
  for (const spec of BATCH_SPECS) {
    console.log(`Generating 2x2 chibi sprite sheet for ${spec.name}...`);
    const absOut = await generateOne(spec.prompt, spec.out);
    psArgs.push(spec.flag, absOut);
  }
  console.log("Extracting & removing backgrounds into public/sprites/...");
  execFileSync("powershell", psArgs, { stdio: "inherit" });
  console.log("Done! Restart or reload the app to see the new Corgi & Golden Chibi sprites.");
} else {
  const model = argVal("--model", "");
  const outPath = argVal("--out", "generated_sprite_sheet.png");
  const refPath = argVal("--ref", "");
  const prompt =
    argVal("--prompt", "") ||
    BASE_STYLE +
      "Character: adorable chubby golden Shiba Inu puppy with cream cheeks and chest (#FFF3DC), " +
      "small cream eyebrow beans, and curled fluffy tail.";
  await generateOne(prompt, outPath, refPath, model);
}
