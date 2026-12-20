import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequestDelete, onRequestGet } from "../functions/api/admin/articles.js";

const sha = x => String(x).repeat(40);
const env = { GITHUB_TOKEN: "synthetic-not-a-secret", GITHUB_REPO: "test/repo", GITHUB_BRANCH: "main" };
function mockFetch(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const endpoint = decodeURIComponent(u.pathname.replace("/repos/test/repo", "")) + u.search;
    const data = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ endpoint, method: init.method || "GET", data });
    if (u.pathname === "/graphql") return Response.json({}, { status: 500 });
    const hit = routes(endpoint, init.method || "GET", data);
    if (!hit) throw new Error(`Unexpected endpoint ${endpoint}`);
    return Response.json(hit.body, { status: hit.status ?? 200 });
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}
const del = body =>
  onRequestDelete({
    env,
    data: { authenticated: true },
    request: new Request("https://example.test/api/admin/articles", {
      method: "DELETE",
      headers: { "content-type": "application/json", origin: "https://example.test", "X-Blog-Request": "1" },
      body: JSON.stringify(body),
    }),
  });

function deleteRoutes({ hidden }) {
  let published = null;
  const routes = (endpoint, method, data) => {
    if (endpoint === "/git/ref/heads/main") return { body: { object: { sha: sha(4) } } };
    if (endpoint === `/git/commits/${sha(4)}`) return { body: { tree: { sha: sha(5) } } };
    if (endpoint === `/git/trees/${sha(5)}?recursive=1`)
      return {
        body: {
          tree: [
            { path: "src/data/blog/gone.md", type: "blob", sha: sha(1) },
            { path: "src/data/guest-hidden.json", type: "blob", sha: sha(3) },
          ],
        },
      };
    if (endpoint === `/git/blobs/${sha(3)}`)
      return { body: { content: Buffer.from(JSON.stringify({ hidden })).toString("base64") } };
    if (endpoint === "/git/trees" && method === "POST") return { body: { sha: sha(7) } };
    if (endpoint === "/git/commits" && method === "POST") return { body: { sha: sha(8), html_url: "https://example.test/c" } };
    if (endpoint === "/git/refs/heads/main" && method === "PATCH") {
      published = data;
      return { body: { object: { sha: sha(8) } } };
    }
  };
  routes.published = () => published;
  return routes;
}

test("deleting a hidden article removes it from guest-hidden.json in the same commit", async () => {
  const routes = deleteRoutes({ hidden: ["gone", "other"] });
  const f = mockFetch(routes);
  try {
    const res = await del({ slug: "gone", sha: sha(1) });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.deepEqual(json.hidden, ["other"]);
    const entries = f.calls.find(c => c.endpoint === "/git/trees" && c.method === "POST").data.tree;
    assert.deepEqual(entries.find(e => e.path === "src/data/blog/gone.md"), { path: "src/data/blog/gone.md", mode: "100644", type: "blob", sha: null });
    assert.deepEqual(JSON.parse(entries.find(e => e.path === "src/data/guest-hidden.json").content).hidden, ["other"]);
    assert.equal(f.calls.filter(c => c.method === "PATCH").length, 1);
    assert.deepEqual(routes.published(), { sha: sha(8), force: false });
    assert.ok(!f.calls.some(c => c.endpoint.startsWith("/contents/")));
  } finally {
    f.restore();
  }
});

test("deleting a visible article does not rewrite the hidden list; stale SHA is a 409", async () => {
  const routes = deleteRoutes({ hidden: ["other"] });
  const f = mockFetch(routes);
  try {
    assert.equal((await del({ slug: "gone", sha: sha(1) })).status, 200);
    const entries = f.calls.find(c => c.endpoint === "/git/trees" && c.method === "POST").data.tree;
    assert.equal(entries.length, 1);
    f.calls.length = 0;
    assert.equal((await del({ slug: "gone", sha: sha(2) })).status, 409);
    assert.ok(!f.calls.some(c => c.method === "PATCH"));
  } finally {
    f.restore();
  }
});

test("article list reads only the blog directory and refuses a truncated tree", async () => {
  for (const truncated of [false, true]) {
    const f = mockFetch(endpoint => {
      if (endpoint === "/git/trees/main:src/data/blog")
        return { body: { truncated, tree: [{ path: "a.md", type: "blob", sha: sha(1) }, { path: "sub", type: "tree", sha: sha(2) }] } };
    });
    try {
      const res = await onRequestGet({
        env,
        data: { authenticated: true },
        request: new Request("https://example.test/api/admin/articles?lite=1"),
      });
      if (truncated) {
        assert.equal(res.status, 502);
        assert.match((await res.json()).error, /不完整/);
      } else {
        assert.equal(res.status, 200);
        assert.deepEqual((await res.json()).articles, [{ slug: "a", sha: sha(1) }]);
      }
      assert.ok(!f.calls.some(c => c.endpoint.includes("recursive")));
    } finally {
      f.restore();
    }
  }
});
