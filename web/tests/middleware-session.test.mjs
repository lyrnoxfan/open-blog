import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";

function makeEnv(password = "synthetic-pass-1") {
  const kvReads = [];
  return {
    kvReads,
    SITE_PASSWORD: password,
    SESSION_SECRET: "synthetic-session-secret",
    AUTH_BANS: {
      get: async key => (kvReads.push(key), key === "ban:203.0.113.9" ? "x" : null),
      put: async () => {},
    },
    ASSETS: { fetch: async () => new Response("guest", { headers: { "Content-Type": "text/html" } }) },
  };
}
async function login(env, password, ip = "198.51.100.1") {
  const r = await onRequest({
    request: new Request("https://t.invalid/__auth", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": ip },
      body: new URLSearchParams({ password, returnTo: "/" }),
    }),
    env, data: {}, next: async () => new Response("unexpected"),
  });
  return r;
}
const get = (env, path, cookie, ip = "198.51.100.1", data = {}) =>
  onRequest({
    request: new Request("https://t.invalid" + path, { headers: { Cookie: cookie || "", "CF-Connecting-IP": ip } }),
    env, data,
    next: async () => new Response("main-site", { headers: { "Content-Type": "text/html" } }),
  });

test("login no longer clears the browser cache; logout still does", async () => {
  const env = makeEnv();
  const r = await login(env, env.SITE_PASSWORD);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("Clear-Site-Data"), null);
  const out = await onRequest({
    request: new Request("https://t.invalid/__logout", { method: "POST", headers: { Origin: "https://t.invalid", "Sec-Fetch-Site": "same-origin" } }),
    env, data: {}, next: async () => new Response("x"),
  });
  assert.equal(out.headers.get("Clear-Site-Data"), '"cache"');
});

test("changing SITE_PASSWORD invalidates existing main and guest sessions", async () => {
  const env = makeEnv("old-password");
  const main = (await login(env, "old-password")).headers.get("Set-Cookie").split(";")[0];
  const guest = (await login(env, "wrong")).headers.get("Set-Cookie").split(";")[0];
  const data = {};
  assert.equal(await (await get(env, "/", main, undefined, data)).text(), "main-site");
  assert.equal(data.authenticated, true);
  assert.equal(await (await get(env, "/", guest)).text(), "guest");
  const changed = { ...makeEnv("new-password") };
  for (const c of [main, guest]) {
    const d = {};
    const r = await get(changed, "/", c, undefined, d);
    assert.notEqual(d.authenticated, true);
    assert.match(await r.text(), /凭口令入/);
  }
});

test("authenticated requests skip the KV ban lookup; /__auth and anonymous requests still check it", async () => {
  const env = makeEnv();
  const main = (await login(env, env.SITE_PASSWORD)).headers.get("Set-Cookie").split(";")[0];
  const guest = (await login(env, "wrong")).headers.get("Set-Cookie").split(";")[0];
  env.kvReads.length = 0;
  await get(env, "/_astro/a.Abcdefgh.css", main);
  await get(env, "/_astro/a.Abcdefgh.css", guest);
  assert.deepEqual(env.kvReads.filter(k => k.startsWith("ban:")), []);
  await get(env, "/", "");
  assert.deepEqual(env.kvReads.filter(k => k.startsWith("ban:")), ["ban:198.51.100.1"]);
  const banned = await get(env, "/", "", "203.0.113.9");
  assert.equal(banned.status, 403);
  const bannedLogin = await login(env, env.SITE_PASSWORD, "203.0.113.9");
  assert.equal(bannedLogin.status, 403);
});

test("versioned / hashed assets are cacheable, HTML and unversioned assets are not", async () => {
  const env = makeEnv();
  const main = (await login(env, env.SITE_PASSWORD)).headers.get("Set-Cookie").split(";")[0];
  const cases = [
    ["/vendor/twikoo/2.0.17/twikoo.all.min.js", 200, "text/javascript", "private, max-age=31536000, immutable"],
    ["/vendor/twikoo/twikoo.all.min.js", 200, "text/javascript", "private, no-store"],
    ["/_img/uploads/1791091892136-4596.jpg.0123abcd.960.avif", 200, "image/avif", "private, no-cache"],
    ["/uploads/1791091892136-4596.jpg", 200, "image/jpeg", "private, no-cache"],
    ["/videos/clip.mp4", 206, "video/mp4", "private, no-cache"],
    ["/fixture-cover.jpg", 200, "image/jpeg", "private, no-cache"],
    ["/posts/hidden/index.png", 200, "image/png", "private, no-cache"],
    ["/posts/x/", 200, "text/html; charset=utf-8", "private, no-store"],
    ["/uploads/1791091892136-4596.jpg", 404, "text/html", "private, no-store"],
    ["/api/admin/articles", 200, "application/json", "private, no-store"],
  ];
  for (const [path, status, type, expected] of cases) {
    const r = await onRequest({
      request: new Request("https://t.invalid" + path, { headers: { Cookie: main } }),
      env, data: {},
      next: async () => new Response("x", { status, headers: { "Content-Type": type } }),
    });
    assert.equal(r.headers.get("Cache-Control"), expected, path);
  }
});

test("the illustrated gate and sign-out page need no scripts or protected assets", async () => {
  for (const path of ["/posts/sample/?q=one&day=two", "/__logout"]) {
    const response = await onRequest({
      request: new Request("https://t.invalid" + path),
      env: makeEnv(), data: {},
      next: () => assert.fail("the gate must not request private content"),
    });
    const page = await response.text();
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
    assert.doesNotMatch(page, /<(?:script|img|link)\b/i);
    assert.match(page, /<svg class="lake"/);
    if (path.startsWith("/posts")) {
      assert.match(page, /name="returnTo" value="\/posts\/sample\/\?q=one&amp;day=two"/);
      assert.match(page, /type="password" autocomplete="current-password"/);
    } else {
      assert.match(page, /method="post" action="\/__logout"/);
    }
  }
});
