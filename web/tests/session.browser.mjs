import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { chromium } from "playwright";
import { onRequest } from "../functions/_middleware.js";
const tmp = fs.mkdtempSync(
  path.join(os.tmpdir(), "astropages-session-regression-")
);
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    path.join(tmp, "key.pem"),
    "-out",
    path.join(tmp, "cert.pem"),
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost",
  ],
  { stdio: "ignore" }
);
const key = fs.readFileSync(path.join(tmp, "key.pem")),
  cert = fs.readFileSync(path.join(tmp, "cert.pem"));
const spki = createHash("sha256")
  .update(
    new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" })
  )
  .digest("base64");
const browser = await chromium.launch({
  args: [
    "--no-sandbox",
    "--ignore-certificate-errors-spki-list=" + spki,
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost",
  ],
});
after(async () => {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=",
  "base64"
);
const env = {
  SITE_PASSWORD: "synthetic-test-password",
  SESSION_SECRET: "synthetic-local-session-not-production",
  ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
};
async function fixture(t) {
  let legacy = false;
  const rows = [];
  const server = https.createServer({ key, cert }, async (req, res) => {
    try {
      const origin = `https://localhost:${server.address().port}`;
      const url = new URL(req.url, origin);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      if (url.pathname === "/test-shell") {
        res.writeHead(200, {
          "content-type": "text/html",
          "cache-control": "no-store",
        });
        res.end("<!doctype html><title>Synthetic harness</title>");
        return;
      }
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(["GET", "HEAD"].includes(req.method)
          ? {}
          : { body: Buffer.concat(chunks) }),
      });
      const response = await onRequest({
        request,
        env,
        data: {},
        next: async () =>
          url.pathname.endsWith(".png")
            ? new Response(png, { headers: { "content-type": "image/png" } })
            : new Response(
                "<!doctype html><title>Synthetic private content</title>",
                { headers: { "content-type": "text/html" } }
              ),
      });
      const headers = new Headers(response.headers);
      // Controlled migration fixture: an entry previously cached under the old
      // implementation, not a different authentication or logout code path.
      if (
        legacy &&
        url.pathname.endsWith(".png") &&
        headers.get("content-type") === "image/png"
      )
        headers.set("cache-control", "private, max-age=86400");
      rows.push({
        path: url.pathname,
        method: req.method,
        origin: req.headers.origin,
        status: response.status,
        cache: headers.get("cache-control"),
        eviction: headers.get("clear-site-data"),
      });
      res.writeHead(response.status, Object.fromEntries(headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise(r => server.listen(0, "::", r));

  const origin = `https://localhost:${server.address().port}`;
  const context = await browser.newContext();
  t.after(async () => {
    await context.close();
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  });
  const page = await context.newPage();
  async function auth() {
    await page.goto(origin + "/");
    await page.locator("[name=password]").fill(env.SITE_PASSWORD);
    await Promise.all([
      page.waitForEvent("framenavigated"),
      page.locator("button[type=submit]").click(),
    ]);
  }
  async function image() {
    return page.evaluate(
      () =>
        new Promise(resolve => {
          const i = new Image();
          i.onload = () => resolve(true);
          i.onerror = () => resolve(false);
          i.src = "/uploads/synthetic.png";
          document.body.append(i);
        })
    );
  }
  return {
    page,
    context,
    origin,
    rows,
    auth,
    image,
    setLegacy: v => {
      legacy = v;
    },
  };
}

test("strict native logout clears the session, evicts cached protected media over HTTP, and preserves unsent drafts", async t => {
  const f = await fixture(t);
  await f.auth();
  await f.page.goto(f.origin + "/test-shell");
  await f.page.evaluate(() =>
    localStorage.setItem("blog-draft:unsent", "keep me")
  );
  assert.equal(await f.image(), true);
  // Media is now browser-private cacheable; logout must still evict it.
  assert.equal(
    f.rows.findLast(r => r.path.endsWith(".png")).cache,
    "private, no-cache"
  );
  await f.page.goto(f.origin + "/__logout");
  await Promise.all([
    f.page.waitForEvent("framenavigated"),
    f.page.locator("button[type=submit]").click(),
  ]);
  const post = f.rows.findLast(
    r => r.path === "/__logout" && r.method === "POST"
  );
  assert.equal(post.status, 303);
  assert.equal(post.origin, f.origin);
  assert.equal(post.eviction, '"cache"');
  assert.equal(
    (await f.context.cookies()).filter(c => c.name === "__Host-blog_session")
      .length,
    0
  );
  await f.page.goto(f.origin + "/test-shell");
  // Media is now private-cacheable, so an image already decoded in this
  // renderer may still display (same caveat as the legacy test below). The
  // guarantee is that the HTTP cache entry is evicted: verified by fetch().
  assert.equal(
    await f.page.evaluate(() => localStorage.getItem("blog-draft:unsent")),
    "keep me"
  );
  const fetched = await f.page.evaluate(async () => {
    const r = await fetch("/uploads/synthetic.png");
    return { type: r.headers.get("content-type"), text: await r.text() };
  });
  assert.ok(fetched.type.startsWith("text/html"));
  assert.ok(fetched.text.includes("password"));
});

test("cache-only logout evicts legacy HTTP entry; decoded renderer images are not guaranteed removed", async t => {
  const f = await fixture(t);
  await f.auth();
  await f.page.goto(f.origin + "/test-shell");
  f.setLegacy(true);
  assert.equal(await f.image(), true);
  assert.equal(
    f.rows.findLast(r => r.path.endsWith(".png")).cache,
    "private, max-age=86400"
  );
  // Confirm a legacy cache entry really exists before testing eviction.
  const count = f.rows.filter(r => r.path.endsWith(".png")).length;
  assert.equal(await f.image(), true);
  assert.equal(f.rows.filter(r => r.path.endsWith(".png")).length, count);
  f.setLegacy(false);
  await f.page.evaluate(() =>
    fetch("/__logout", { method: "POST" }).then(r => r.text())
  );
  await f.page.goto(f.origin + "/test-shell");
  // A decoded renderer image may still be reusable in this process. Do not
  // assert or promise retroactive erasure; verify the HTTP entry independently.
  await f.image();
  const after = await f.page.evaluate(async () => {
    const r = await fetch("/uploads/synthetic.png");
    return r.headers.get("content-type");
  });
  assert.ok(after.startsWith("text/html"));
  assert.ok(f.rows.filter(r => r.path.endsWith(".png")).length > count);
});

test("missing, opaque, cross-origin and cross-site logout POSTs are rejected without clearing cookie", async t => {
  const f = await fixture(t);
  await f.auth();
  const jar = await f.context.cookies();
  for (const headers of [
    {},
    { origin: "null" },
    { origin: "https://attacker.invalid" },
    { origin: f.origin, "sec-fetch-site": "cross-site" },
  ]) {
    const response = await onRequest({
      env,
      data: {},
      request: new Request(f.origin + "/__logout", {
        method: "POST",
        headers: {
          ...headers,
          cookie: jar.map(c => `${c.name}=${c.value}`).join("; "),
        },
      }),
      next: async () => new Response("not called"),
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("clear-site-data"), null);
  }
  assert.equal((await f.context.cookies()).length, jar.length);
  const res = await onRequest({
    env,
    data: {},
    request: new Request(f.origin + "/__logout", { method: "DELETE" }),
    next: async () => new Response("not called"),
  });
  assert.equal(res.status, 405);
});
