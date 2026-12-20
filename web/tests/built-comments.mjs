// Exercise the built comments loader with a synthetic article. External APIs
// are blocked; this verifies lazy loading without touching production comments.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const root = path.join(process.argv[2], "dist");
const article = path.join(root, "posts/public-fixture/index.html");
assert.ok(fs.existsSync(article), "synthetic public article must be built");
const types = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const file = path.resolve(root, `.${pathname}${pathname.endsWith("/") ? "index.html" : ""}`);
  if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
    res.writeHead(404).end("not found");
    return;
  }
  res.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store");
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const twikooRequests = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.includes("/vendor/twikoo/")) twikooRequests.push(url.pathname);
    return route.continue();
  });

  await page.goto(`${origin}/posts/public-fixture/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(150);
  const initial = await page.evaluate(() => ({
    viewport: innerHeight,
    top: document.querySelector("#comments-box")?.getBoundingClientRect().top,
    script: !!document.querySelector("#twikoo-script"),
  }));
  assert.ok(initial.top > initial.viewport, "fixture comments must start below the viewport");
  assert.equal(initial.script, false, "Twikoo must not load before the comments enter view");
  assert.deepEqual(twikooRequests, [], "no Twikoo CSS or JS request should start at first paint");

  await page.locator("#comments-box").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.twikoo?.init, null, { timeout: 10000 });
  assert.ok(twikooRequests.includes("/vendor/twikoo/2.0.17/twikoo.all.min.js"));
  assert.ok(twikooRequests.includes("/vendor/twikoo/2.0.17/twikoo.css"));
  process.stdout.write("PASS built comments stay unloaded offscreen and load when scrolled into view\n");

  // Twikoo replaces #tcomment with its own #twikoo node. Readiness and the
  // failure hint must follow the live node instead of the detached original.
  for (const [label, html, expectHint] of [
    ["mounted", '<div class="tk-comments"><input name="nick" placeholder="昵称"><p>synthetic comments</p></div>', false],
    ["empty", "", true],
  ]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      await context.addInitScript(markup => {
        window.twikoo = {
          init({ el }) {
            const old = document.querySelector(el);
            const node = document.createElement("div");
            node.id = "twikoo";
            node.innerHTML = markup;
            old.replaceWith(node);
            return Promise.resolve();
          },
        };
      }, html);
      const p = await context.newPage();
      await p.route("**/*", route =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
      );
      await p.goto(`${origin}/posts/public-fixture/`, { waitUntil: "domcontentloaded" });
      const started = Date.now();
      await p.locator("#comments-box").scrollIntoViewIfNeeded();
      if (expectHint) {
        await p.waitForSelector("#comments-box .tk-fallback", { state: "visible", timeout: 5000 });
      } else {
        await p.waitForSelector("#twikoo.twikoo-ready", { timeout: 5000 });
        assert.equal(await p.locator("#comments-box .tk-fallback").count(), 0);
      }
      const elapsed = Date.now() - started;
      assert.ok(elapsed < 5000, `${label}: readiness must not wait for the 10 s timeout (${elapsed} ms)`);
      process.stdout.write(`PASS twikoo ${label} readiness follows the live node in ${elapsed} ms\n`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
