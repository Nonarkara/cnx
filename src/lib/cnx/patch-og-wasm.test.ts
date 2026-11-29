import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("patched OpenNext worker preserves request routing and rejects unsupported image optimization without fetching", async () => {
  const scratch = process.platform === "darwin" ? "/Volumes/Data/agent-scratch" : tmpdir();
  const root = mkdtempSync(join(scratch, "cnx-worker-patch-"));
  try {
    mkdirSync(join(root, "scripts"));
    mkdirSync(join(root, ".open-next"));
    copyFileSync(join(process.cwd(), "scripts/patch-og-wasm.mjs"), join(root, "scripts/patch-og-wasm.mjs"));
    const workerPath = join(root, ".open-next/worker.js");
    // OpenNext 1.20.19's import and routing branches. The app uses raw img
    // elements, with no IMAGES binding: image proxy endpoints are unsupported.
    writeFileSync(workerPath, `//@ts-expect-error: Will be resolved by wrangler build
import { handleCdnCgiImageRequest, handleImageRequest, isCdnCgiImageRequest } from "./cloudflare/images.js";
const fetch = () => { throw new Error("image endpoint must never fetch itself or an arbitrary URL"); };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isCdnCgiImageRequest(url, request.headers)) {
      return handleCdnCgiImageRequest(url, env);
    }
    if (url.pathname === "/_next/image") {
      return await handleImageRequest(url, request.headers, env);
    }
    return new Response("application:" + url.pathname);
  }
};
`);
    execFileSync(process.execPath, [join(root, "scripts/patch-og-wasm.mjs")]);
    const patched = readFileSync(workerPath, "utf8");
    expect(patched).not.toContain('from "./cloudflare/images.js"');
    const worker = new Function(patched.replace("export default", "return"))() as {
      fetch(request: Request, env: object): Promise<Response>;
    };
    for (const path of ["/api/cnx/build", "/cnx", "/api/cnx/og.png"]) {
      const response = await worker.fetch(new Request("https://example.test" + path), {});
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("application:" + path);
    }
    for (const path of ["/cdn-cgi/image/width=640/test.png", "/a/../cdn-cgi/image/width=640/test.png", "/_next/image?url=https://example.test/photo.png&w=640&q=75"]) {
      expect((await worker.fetch(new Request("https://example.test" + path), {})).status).toBe(404);
    }
    const revalidation = await worker.fetch(new Request("https://example.test/cdn-cgi/image/width=640/https://internal.test/secret", {
      headers: { "x-prerender-revalidate": "token" },
    }), {});
    expect(revalidation.status).toBe(200);
    expect(await revalidation.text()).toMatch(/^application:/);
    execFileSync(process.execPath, [join(root, "scripts/patch-og-wasm.mjs")]);
    expect(readFileSync(workerPath, "utf8")).toBe(patched);
    writeFileSync(workerPath, patched.replace(
      'return new Response("Image optimization is not configured", { status: 404 });',
      'return handleImageRequest(url, request.headers, env, "changed-adapter-layout");',
    ));
    expect(() => execFileSync(process.execPath, [join(root, "scripts/patch-og-wasm.mjs")], { stdio: "pipe" }))
      .toThrow(/Unsupported OpenNext image routing layout/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
