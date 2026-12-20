import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";

const env = {
  SITE_PASSWORD: "synthetic-font-test-password",
  SESSION_SECRET: "synthetic-font-test-session-secret",
  ASSETS: {
    fetch: async request => {
      const path = new URL(request.url).pathname;
      if (path === "/__guest/_astro/font-file.Abc_1234.woff2")
        return new Response("synthetic font", {
          headers: { "Content-Type": "font/woff2" },
        });
      return new Response("missing", { status: 404 });
    },
  },
};

async function sessionCookie(password) {
  const response = await onRequest({
    request: new Request("https://font.test/__auth", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Sec-Fetch-Site": "same-origin",
      },
      body: new URLSearchParams({ password }),
    }),
    env,
    data: {},
    next: async () => new Response("unexpected"),
  });
  return response.headers.get("Set-Cookie").split(";", 1)[0];
}

async function request(path, cookie, next) {
  return onRequest({
    request: new Request(`https://font.test${path}`, {
      headers: { Cookie: cookie },
    }),
    env,
    data: {},
    next,
  });
}

test("only successful fingerprinted Astro assets (incl. /_astro/fonts/<hash>.woff2) get a private immutable browser cache", async () => {
  const cookie = await sessionCookie(env.SITE_PASSWORD);
  const paths = [
    ["/_astro/font-file.Abc_1234.woff2", 200, "font/woff2", "private, max-age=31536000, immutable"],
    ["/_astro/font-file.woff2", 200, "font/woff2", "private, no-store"],
    ["/_astro/font-file.Abc_1234.woff2", 200, "application/octet-stream", "private, no-store"],
    ["/_astro/app.Abc_1234.css", 200, "text/css", "private, max-age=31536000, immutable"],
    ["/_astro/fonts/408661687ee6f3ed.woff2", 200, "font/woff2", "private, max-age=31536000, immutable"],
    ["/_astro/fonts/408661687ee6f3ed.woff2", 200, "text/html", "private, no-store"],
    ["/_astro/app.css", 200, "text/css", "private, no-store"],
    ["/posts/private/", 200, "text/html", "private, no-store"],
    ["/_astro/missing.Abc_1234.woff2", 404, "font/woff2", "private, no-store"],
  ];
  for (const [path, status, contentType, expected] of paths) {
    const response = await request(path, cookie, async () =>
      new Response("synthetic", { status, headers: { "Content-Type": contentType } })
    );
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get("Cache-Control"), expected, path);
  }
});

test("guest font caching remains behind the guest session and missing fonts stay no-store", async () => {
  const cookie = await sessionCookie("wrong-password");
  const response = await request(
    "/_astro/font-file.Abc_1234.woff2",
    cookie,
    async () => new Response("must not call next")
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, max-age=31536000, immutable");
  assert.equal(await response.text(), "synthetic font");

  const missing = await request(
    "/_astro/missing.Abc_1234.woff2",
    cookie,
    async () => new Response("must not call next")
  );
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("Cache-Control"), "private, no-store");
});
