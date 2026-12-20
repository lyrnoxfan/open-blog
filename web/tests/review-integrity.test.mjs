import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequestPut as saveArticle } from "../functions/api/admin/articles.js";
import { onRequestPut as saveHidden } from "../functions/api/admin/guest-hidden.js";
import { parseHiddenList } from "../functions/api/admin/_hidden-list.js";
import { validateArticle } from "../functions/api/admin/_article-validation.js";
import { onRequest as middleware } from "../functions/_middleware.js";
import { onRequest as proxy } from "../functions/api/twikoo.js";
const article =
  "---\ntitle: Test\ndescription: Test\npubDatetime: 2020-01-01T00:00:00Z\n---\nBody";
const ctx = (route, body) => ({
  request: new Request(`https://example.test/api/admin/${route}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.test",
      "X-Blog-Request": "1",
    },
    body: JSON.stringify(body),
  }),
  env: {
    GITHUB_TOKEN: "synthetic",
    GITHUB_REPO: "test/repo",
    GITHUB_BRANCH: "main",
  },
  data: { authenticated: true },
});
test("malformed YAML, duplicate keys and content-schema types cause zero GitHub calls", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error("unexpected");
  };
  try {
    for (const text of [
      article.replace("title: Test", "title: [broken"),
      article.replace("title: Test", "title: true"),
      article.replace(
        "pubDatetime: 2020-01-01T00:00:00Z",
        "pubDatetime: bad-date"
      ),
      article.replace("title: Test", "title: Test\ntitle: Other"),
      article.replace("description: Test", "tags: nope"),
      article.replace(
        "description: Test",
        "description: Test\ndraft: not-bool"
      ),
    ]) {
      assert.equal(
        (
          await saveArticle(
            ctx("articles", { slug: "new", content: text, sha: null })
          )
        ).status,
        400
      );
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});
test("validator accepts unknown fields, comments, folded YAML and CRLF without rewriting input", () => {
  const text = article
    .replace(
      "title: Test",
      "title: >-\n  Folded title\ncustom: {future: [1, 2]} # retained"
    )
    .replaceAll("\n", "\r\n");
  const before = text;
  validateArticle(text);
  assert.equal(text, before);
});
test("hidden schema is strict and a malformed existing file never causes any write", async () => {
  for (const invalid of [
    "{}",
    "null",
    "[]",
    '{"hidden":"x"}',
    '{"hidden":[7]}',
    '{"hidden":["../x"]}',
  ])
    assert.throws(() => parseHiddenList(invalid));
  const original = globalThis.fetch;
  try {
    for (const value of ["{}", '{"hidden":"bad"}', "bad json"]) {
      const methods = [];
      globalThis.fetch = async (_url, init = {}) => {
        methods.push(init.method || "GET");
        return Response.json({
          type: "file",
          sha: "a".repeat(40),
          encoding: "base64",
          content: Buffer.from(value).toString("base64"),
        });
      };
      assert.equal(
        (await saveHidden(ctx("guest-hidden", { slug: "a", hidden: true })))
          .status,
        502
      );
      assert.deepEqual(methods, ["GET"]);
    }
  } finally {
    globalThis.fetch = original;
  }
});
test("only 404 allows independent hidden-list initialization", async () => {
  const original = globalThis.fetch;
  let writes = 0;
  try {
    for (const status of [404, 403, 500]) {
      writes = 0;
      globalThis.fetch = async (_url, init = {}) => {
        if (init.method === "PUT") {
          writes++;
          return Response.json({});
        }
        return Response.json({ message: "fixture" }, { status });
      };
      assert.equal(
        (await saveHidden(ctx("guest-hidden", { slug: "a", hidden: true })))
          .status,
        status === 404 ? 200 : 502
      );
      assert.equal(writes, status === 404 ? 1 : 0);
    }
  } finally {
    globalThis.fetch = original;
  }
});
test("invalid login content type or multipart body is 415/400 without password failure writes", async () => {
  let writes = 0;
  const env = {
    SITE_PASSWORD: "synthetic",
    SESSION_SECRET: "synthetic-secret",
    AUTH_BANS: { get: async () => null, put: async () => writes++ },
  };
  for (const [type, body, status] of [
    ["text/plain", "password=bad", 415],
    ["application/json", "{}", 415],
    ["multipart/form-data", "broken", 400],
    ["application/x-www-form-urlencoded", "returnTo=/", 400],
  ]) {
    const res = await middleware({
      env,
      data: {},
      next: async () => new Response("unexpected"),
      request: new Request("https://example.test/__auth", {
        method: "POST",
        headers: { "Content-Type": type, "CF-Connecting-IP": "192.0.2.1" },
        body,
      }),
    });
    assert.equal(res.status, status, type);
  }
  assert.equal(writes, 0);
});
test("guest like ownership comes from Worker, never client URL; main unchanged and internal headers rebuilt", async () => {
  for (const owner of [
    "/posts/public/",
    "/posts/hidden/",
    null,
    "https://elsewhere.test/posts/public/",
  ]) {
    const calls = [];
    const env = {
      TWIKOO_PROXY_SECRET: "synthetic",
      ASSETS: {
        fetch: async req =>
          new Response("fixture", {
            status:
              new URL(req.url).pathname === "/__guest/posts/public/"
                ? 200
                : 404,
            headers: { "Content-Type": "text/html" },
          }),
      },
      TWIKOO: {
        fetch: async req => {
          const e = await req.json();
          calls.push({ e, headers: req.headers });
          return Response.json(
            e.event === "COMMENT_GET_OWNER"
              ? { code: 0, url: owner }
              : { code: 0 }
          );
        },
      },
    };
    const request = () =>
      new Request("https://example.test/api/twikoo", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Twikoo-Guest-Article": "/posts/public/",
        },
        body: JSON.stringify({
          event: "COMMENT_LIKE",
          id: "fixture",
          url: "/posts/public/",
        }),
      });
    const res = await proxy({ request: request(), env, data: { guest: true } });
    assert.equal(res.status, owner === "/posts/public/" ? 200 : 403);
    assert.equal(calls.length, owner === "/posts/public/" ? 2 : 1);
    assert.equal(calls[0].headers.get("X-Twikoo-Guest-Article"), null);
    if (calls.length === 2)
      assert.equal(calls[1].headers.get("X-Twikoo-Guest-Article"), owner);
    calls.length = 0;
    assert.equal(
      (await proxy({ request: request(), env, data: { authenticated: true } }))
        .status,
      200
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers.get("X-Twikoo-Guest-Article"), null);
  }
});
test("old/unavailable Worker lookup fails closed; guest cannot invoke internal owner event", async () => {
  for (const response of [
    { code: 100, url: "/posts/public/" },
    { code: 0 },
    "not json",
  ]) {
    const env = {
      TWIKOO_PROXY_SECRET: "synthetic",
      TWIKOO: {
        fetch: async () =>
          typeof response === "string"
            ? new Response(response)
            : Response.json(response),
      },
      ASSETS: { fetch: async () => new Response("no", { status: 404 }) },
    };
    for (const event of ["COMMENT_LIKE", "COMMENT_GET_OWNER"]) {
      const res = await proxy({
        env,
        data: { guest: true },
        request: new Request("https://example.test/api/twikoo", {
          method: "POST",
          body: JSON.stringify({ event, id: "x" }),
        }),
      });
      assert.ok([403, 503].includes(res.status));
    }
  }
});

test("guest ownership and forwarded like work over isolated real HTTP", async () => {
  const { createServer } = await import("node:http");
  const calls = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const event = JSON.parse(text);
    calls.push({ event, headers: req.headers });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(event.event === "COMMENT_GET_OWNER" ? { code: 0, url: "/posts/public/" } : { code: 0 }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await proxy({
      request: new Request("https://example.test/api/twikoo", { method: "POST", body: JSON.stringify({ event: "COMMENT_LIKE", id: "fixture" }) }),
      data: { guest: true },
      env: { TWIKOO_PROXY_SECRET: "synthetic-local-only", TWIKOO_UPSTREAM: `http://127.0.0.1:${server.address().port}/`, ASSETS: { fetch: async () => new Response("Synthetic", { headers: { "Content-Type": "text/html" } }) } }
    });
    assert.equal(response.status, 200);
    assert.deepEqual(calls.map(c => c.event.event), ["COMMENT_GET_OWNER", "COMMENT_LIKE"]);
    assert.equal(calls[0].headers["x-twikoo-proxy-secret"], "synthetic-local-only");
    assert.equal(calls[1].headers["x-twikoo-guest-article"], "/posts/public/");
  } finally { await new Promise(resolve => server.close(resolve)); }
});
