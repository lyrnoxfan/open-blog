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
    if (url.pathname === "/api/twikoo") {
      const {event} = route.request().postDataJSON();
      const comment = {
        id:"letter", _id:"letter", nick:"小满", comment:"<p>窗前的花开了。</p>",
        created:Date.now(), avatar:"", likes:[], replies:[]
      };
      return route.fulfill({json:event==="GET_CONFIG"
        ? {config:{DISPLAYED_FIELDS:"nick",REQUIRED_FIELDS:"nick"}}
        : event==="COMMENT_GET" ? {count:1,data:[comment]} : {}});
    }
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

  // Exercise the actual vendored component, including dynamic reply mounts.
  page.setDefaultTimeout(6000);
  await page.locator("#comments-box .twikoo-ready").first().waitFor();
  await page.getByLabel("昵称", {exact:true}).first().fill("清和");
  const field = page.getByLabel("留言内容", {exact:true}).first();
  const markup = page.locator(".ink-tools").first();
  const full = "字".repeat(500);
  await field.fill(full);
  await markup.getByRole("button", { name: "加粗" }).click();
  assert.equal(await field.inputValue(), full);
  assert.match(await markup.innerText(), /超出字数限制/);
  await field.fill("春风");
  await field.press("Control+a");
  await markup.getByRole("button", { name: "加粗" }).click();
  assert.equal(await field.inputValue(), "**春风**");
  assert.equal(await markup.getByRole("button", {name:"加粗"}).getAttribute("aria-pressed"),"true");
  assert.equal(await markup.getByRole("button", {name:"斜体"}).getAttribute("aria-pressed"),"false");
  await field.press("Control+z");
  assert.equal(await field.inputValue(), "春风");
  await field.press("Control+a");
  await field.press("Control+b");
  await field.press("Control+b");
  assert.equal(await field.inputValue(), "春风");
  await field.press("Control+b");
  await page.locator(".tk-preview").first().click();
  await page.getByText("春风", {exact:true}).first().waitFor();
  assert.equal(await page.locator(".tk-comment .tk-avatar-img").first().getAttribute("data-initial"),"小");
  await page.setViewportSize({width:320,height:740});
  await page.locator("#letter").getByRole("button", {name:"回复",exact:true}).click();
  const reply = page.getByLabel("回复内容", { exact: true }).first();
  await reply.fill("很喜欢");
  await reply.press("Control+a");
  await reply.press("Control+k");
  assert.equal(await reply.inputValue(), "[很喜欢](https://)");
  assert.equal(await page.locator("#command-palette[open]").count(), 0);
  assert.equal(await page.locator(".ink-tools").count(), 2);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll(".tk-submit textarea, .tk-submit .tk-send, .ink-tools button")].every(el => {
    const rect=el.getBoundingClientRect();
    return rect.x>=0 && rect.right<=innerWidth+1;
  })));
  await page.getByRole("button",{name:"取消",exact:true}).first().click();
  assert.equal(await page.getByLabel("回复内容", {exact:true}).count(),0);
  assert.equal(await field.inputValue(),"**春风**");
  process.stdout.write("PASS Twikoo 2 mobile form, formatting, preview, reply, cancel and author initials\n");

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
