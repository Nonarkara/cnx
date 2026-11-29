#!/usr/bin/env node
// patch-og-wasm.mjs — post-build shims for the OpenNext worker.
//
// 1. opennextjs/cloudflare hard-imports `./cloudflare/images.js` even
//    when IMAGES binding is unset — we strip that import and any
//    handleImageRequest / handleCdnCgiImageRequest call sites, then
//    retain the vendor revalidation guard. This app does not configure
//    image optimization: those endpoints return 404, never fetch themselves.
//
// 2. unenv 1.10 sometimes ships `node/tty.mjs` that imports
//    `./internal/tty/write-stream.mjs` — without the file. We
//    create a noop stub at the expected path so wrangler's bundler
//    can resolve it.
//
// Idempotent. Exits 0 even if patches are already applied.

import { readFile, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

let touched = false;

// ─── 1. OpenNext worker.js — strip cloudflare/images import ────────
const workerPath = join(ROOT, ".open-next", "worker.js");
if (await exists(workerPath)) {
  let src = await readFile(workerPath, "utf8");

  // Remove the images import (and the //@ts-expect-error line above).
  const beforeImport = src;
  src = src.replace(
    /\/\/@ts-expect-error: Will be resolved by wrangler build\nimport \{[^}]*handleCdnCgiImageRequest[^}]*\} from "\.\/cloudflare\/images\.js";\n?/,
    "// cloudflare/images.js import removed by patch-og-wasm.mjs\n",
  );
  if (src !== beforeImport) {
    console.log("[patch] removed cloudflare/images.js import in worker.js");
    touched = true;
  }

  // OpenNext 1.20.19 routes every request through this pure predicate.
  // Keep its security guard when removing the unsupported images runtime:
  // revalidation requests must not become arbitrary image fetches.
  if (/\bisCdnCgiImageRequest\(/.test(src) && !/function isCdnCgiImageRequest\(/.test(src)) {
    src = `// Mirrors OpenNext 1.20.19 images.ts; retain the revalidation guard.
function isCdnCgiImageRequest(url, headers) {
  return url.pathname.startsWith("/cdn-cgi/image/") && !headers.has("x-prerender-revalidate");
}
` + src;
    touched = true;
  }

  // Image optimization is not configured. Never fetch this same URL again.
  const cdnCallRe = /(\s+)return handleCdnCgiImageRequest\(url, env\);/;
  if (cdnCallRe.test(src)) {
    src = src.replace(cdnCallRe, '$1return new Response("Image optimization is not configured", { status: 404 });');
    console.log("[patch] disabled unsupported handleCdnCgiImageRequest");
    touched = true;
  }

  // The Next image fallback is also unsupported, rather than a recursive fetch.
  const imgCallRe = /(\s+)return await handleImageRequest\(url, request\.headers, env\);/;
  if (imgCallRe.test(src)) {
    src = src.replace(imgCallRe, '$1return new Response("Image optimization is not configured", { status: 404 });');
    console.log("[patch] disabled unsupported handleImageRequest");
    touched = true;
  }

  // Fail the build on an adapter layout change instead of shipping another
  // unresolved runtime reference or accidentally enabling an image proxy.
  if (/from ["']\.\/cloudflare\/images\.js["']/.test(src) ||
      /\b(?:handleCdnCgiImageRequest|handleImageRequest)\s*\(/.test(src)) {
    throw new Error("Unsupported OpenNext image routing layout; review patch-og-wasm.mjs");
  }

  if (touched) await writeFile(workerPath, src, "utf8");
}

// ─── 2. unenv stub for missing tty write-stream ──────────────────
const stubDir = join(ROOT, "node_modules", "unenv", "dist", "runtime", "node", "internal", "tty");
const stubPath = join(stubDir, "write-stream.mjs");
if (!(await exists(stubPath))) {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(stubDir, { recursive: true });
  await writeFile(
    stubPath,
    [
      "// Stub for unenv's missing tty.write-stream module.",
      "// Created by patch-og-wasm.mjs when the npm tree ships tty.mjs",
      "// without its internal write-stream.mjs.",
      "export class WriteStream {",
      "  write() { return true; } end() {} on() {} once() {}",
      "  emit() { return true; } destroy() {} cork() {} uncork() {}",
      "}",
      "export default WriteStream;",
      "",
    ].join("\n"),
    "utf8",
  );
  console.log("[patch] created unenv tty/write-stream.mjs stub");
  touched = true;
}

if (!touched) console.log("[patch-og-wasm] nothing to patch (already applied)");
process.exit(0);