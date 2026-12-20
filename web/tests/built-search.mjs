// Receives only the synthetic build directory from build-fixtures.mjs.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const root = path.resolve(process.argv[2]);
assert.ok(path.basename(root).startsWith("astropages-synthetic-build-"));
const dist = path.join(root, "dist");
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = http.createServer((req, res) => {
  let file = path.resolve(
    dist,
    "." + decodeURIComponent(new URL(req.url, "http://local").pathname)
  );
  if (!file.startsWith(dist + path.sep) && file !== dist) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory())
    file = path.join(file, "index.html");
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, {
    "content-type": mime[path.extname(file)] || "application/octet-stream",
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  for (const disabled of [false, true]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route("**/*", route =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort()
    );
    if (disabled)
      await page.addInitScript(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === sessionStorage)
            throw new DOMException("disabled", "SecurityError");
          return set.call(this, key, value);
        };
      });
    const failures = [];
    page.on("pageerror", error => failures.push(error.stack));
    await page.goto(origin + "/search/");
    await page.locator(".pagefind-ui__search-input").fill("fixture");
    await page
      .locator(".pagefind-ui__result")
      .first()
      .waitFor({ timeout: 15000 });
    assert.equal(await page.locator(".pagefind-ui__result").count(), 2);
    assert.deepEqual(failures, []);
    process.stdout.write(
      `PASS real built Pagefind search, sessionStorage ${disabled ? "disabled" : "enabled"}: 2 results\n`
    );
    await context.close();
  }
  for (const [base, hiddenExpected] of [
    ["", true],
    ["__guest", false],
  ]) {
    const posts = path.join(dist, base, "posts");
    assert.ok(fs.existsSync(path.join(posts, "public-fixture", "index.html")));
    assert.equal(
      fs.existsSync(path.join(posts, "private-fixture", "index.html")),
      hiddenExpected
    );
    for (const excluded of ["draft-fixture", "future-fixture"])
      assert.equal(
        fs.existsSync(path.join(posts, excluded, "index.html")),
        false
      );
  }
  process.stdout.write("PASS synthetic main/guest article visibility\n");
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
