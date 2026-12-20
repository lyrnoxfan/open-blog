// Exercise the built stylesheet with synthetic headings and no external network.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, firefox, webkit } from "playwright";

const root = path.resolve(process.argv[2], "dist");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const stylesheet = html.match(/href="([^\"]*Header[^\"]*\.css)"/)?.[1];
assert.ok(stylesheet, "homepage stylesheet is present");
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/font-test") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    const text = url.searchParams.get("fallback") === "1" ? "藤诗" : "藤花半架闲笔数行";
    const weight = ["400", "600", "700"].includes(url.searchParams.get("weight")) ? url.searchParams.get("weight") : "600";
    res.end(`<!doctype html><link rel="stylesheet" href="${stylesheet}"><style>h1{font-family:var(--ff-serif);font-weight:${weight}}</style><h1>${text}</h1>`);
    return;
  }
  const file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
  if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  if (file.endsWith(".css")) res.setHeader("Content-Type", "text/css");
  if (file.endsWith(".woff2")) res.setHeader("Content-Type", "font/woff2");
  res.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
try {
  for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const weight of [400, 600, 700]) {
        for (const fallback of [false, true]) {
          const page = await browser.newPage();
          const fonts = [];
          page.on("response", response => {
            if (response.url().endsWith(".woff2") && response.ok()) fonts.push(new URL(response.url()).pathname);
          });
          await page.route("**/*", route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
          await page.goto(`${origin}/font-test?weight=${weight}&fallback=${fallback ? 1 : 0}`);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(150);
          assert.ok(fonts.some(file => file.endsWith(`noto-serif-sc-hero-${weight}.woff2`)), `${name} ${weight}: missing subset ${fonts}`);
          const chineseShards = fonts.filter(file => /noto-serif-sc-\d+-wght-normal/.test(file));
          if (fallback) assert.ok(chineseShards.length, `${name} ${weight}: missing fallback for 诗`);
          else assert.equal(chineseShards.length, 0, `${name} ${weight}: unnecessary Chinese full shards ${chineseShards}`);
          process.stdout.write(`${name} ${weight} ${fallback ? "mixed" : "subset"}: ${fonts.map(file => path.basename(file)).join(", ")}\n`);
          await page.close();
        }
      }
    } finally { await browser.close(); }
  }
} finally { await new Promise(resolve => server.close(resolve)); }
