// Real synthetic build over local HTTP. External requests are aborted.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium, firefox, webkit } from "playwright";
const root = fs
  .readFileSync(new URL("./.synthetic-build-path", import.meta.url), "utf8")
  .trim();
const dist = path.join(root, "dist");
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  let p = path.join(dist, decodeURIComponent(url.pathname));
  if (!p.startsWith(dist + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory())
    p = path.join(p, "index.html");
  if (!fs.existsSync(p)) {
    res.writeHead(404).end();
    return;
  }
  const type = path.extname(p);
  res.setHeader(
    "Content-Type",
    {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".avif": "image/avif",
      ".webp": "image/webp",
      ".woff2": "font/woff2",
    }[type] || "application/octet-stream"
  );
  res.end(fs.readFileSync(p));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
for (const [name, type] of Object.entries({ chromium, firefox, webkit }))
  test(`${name}: native image button, responsive picture, modal focus restoration and 320px header`, async () => {
    const browser = await type.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 320, height: 740 },
      });
      await context.route("**/*", route =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort()
      );
      const page = await context.newPage();
      await page.goto(origin + "/posts/public-fixture/");
      const trigger = page.getByRole("button", {
        name: "查看大图：first",
        exact: true,
      });
      await trigger.waitFor();
      assert.equal(
        await trigger.locator("picture > img").count(),
        1,
        "responsive picture img remains direct child"
      );
      const strip = page.locator(".zoom-strip");
      assert.equal(await strip.locator("img").count(), 0);
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.locator("#img-zoom[open]").waitFor();
      await page.waitForFunction(() => {
        const img = document.querySelector("#img-zoom img");
        return img.complete && img.naturalWidth > 0;
      });
      const thumbs = strip.getByRole("button");
      assert.equal(await thumbs.count(), 3);
      await thumbs.last().click();
      assert.equal(await page.getAttribute(".zoom-stage img", "alt"), "tiny");
      await page.keyboard.press("Home");
      assert.equal(await thumbs.first().getAttribute("aria-current"), "true");
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => {
        const img = document.querySelector("#img-zoom img");
        return img.alt === "second" && img.complete && img.naturalWidth > 0;
      });
      await page.click(".zoom-scale");
      assert.equal(await page.getAttribute(".zoom-scale","aria-pressed"),"true");
      await page.click(".zoom-prev");
      assert.equal(await page.getAttribute("#img-zoom img","alt"),"first");
      assert.equal(await page.getAttribute(".zoom-scale","aria-pressed"),"false");
      await page.keyboard.press("Escape");
      await page.locator("#img-zoom[open]").waitFor({ state: "detached" });
      assert.equal(
        await trigger.evaluate(e => document.activeElement === e),
        true
      );
      await page.keyboard.press("Space");
      await page.locator("#img-zoom[open]").waitFor();
      await page.getByRole("button", { name: "关闭大图", exact: true }).click();
      assert.equal(
        await trigger.evaluate(e => document.activeElement === e),
        true
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      );
      assert.equal(
        await page
          .locator(".brand-name")
          .evaluate(e => e.getBoundingClientRect().height < 40),
        true
      );
      await page.goto(origin + "/desk/");
      assert.equal(
        await page.getByLabel("文章正文（Markdown）", { exact: true }).count(),
        1
      );
    } finally {
      await browser.close();
    }
  });
