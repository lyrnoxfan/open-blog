import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequestPut } from "../functions/api/admin/articles.js";

const sha = x => String(x).repeat(40);
const path = slug => `src/data/blog/${slug}.md`;
const listPath = "src/data/guest-hidden.json";
const text =
  "---\ntitle: test\ndescription: test\npubDatetime: 2020-01-01T00:00:00Z\n---\nbody";
function fixture({
  fail,
  advanced = false,
  hidden = [],
  hiddenText,
  tree = [{ path: path("a"), type: "blob", sha: sha(1) }],
} = {}) {
  const calls = [];
  const original = globalThis.fetch;
  let published = null;
  globalThis.fetch = async (url, init = {}) => {
    const endpoint = new URL(url).pathname.replace("/repos/test/repo", "");
    const data = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ endpoint, method: init.method || "GET", data });
    let answer;
    let status = 200;
    if (endpoint.endsWith(fail || "!none!")) {
      status = 500;
      answer = { message: "synthetic failure" };
    } else if (endpoint === "/git/ref/heads/main")
      answer = { object: { sha: sha(4) } };
    else if (endpoint === `/git/commits/${sha(4)}`)
      answer = { tree: { sha: sha(5) } };
    else if (endpoint === `/git/trees/${sha(5)}`)
      answer = {
        tree: [...tree, { path: listPath, type: "blob", sha: sha(3) }],
      };
    else if (endpoint === `/git/blobs/${sha(3)}`)
      answer = {
        content: Buffer.from(hiddenText ?? JSON.stringify({ hidden })).toString(
          "base64"
        ),
      };
    else if (endpoint === "/git/blobs") answer = { sha: sha(6) };
    else if (endpoint === "/git/trees") answer = { sha: sha(7) };
    else if (endpoint === "/git/commits")
      answer = { sha: sha(8), html_url: "https://example.test/commit/mock" };
    else if (endpoint === "/git/refs/heads/main") {
      if (advanced) {
        status = 422;
        answer = { message: "not a fast forward" };
      } else {
        published = data;
        answer = { object: { sha: sha(8) } };
      }
    } else throw new Error(`Unexpected endpoint ${endpoint}`);
    return Response.json(answer, { status });
  };
  const request = async body =>
    onRequestPut({
      env: {
        GITHUB_TOKEN: "synthetic-not-a-secret",
        GITHUB_REPO: "test/repo",
        GITHUB_BRANCH: "main",
      },
      data: { authenticated: true },
      request: new Request("https://example.test/api/admin/articles", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: "https://example.test",
          "X-Blog-Request": "1",
        },
        body: JSON.stringify(body),
      }),
    });
  return {
    calls,
    request,
    published: () => published,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

test("hidden new article is published in one commit and one non-force ref update", async () => {
  const f = fixture();
  try {
    const res = await f.request({
      slug: "new",
      sha: null,
      hidden: true,
      content: text,
    });
    assert.equal(res.status, 200);
    const entries = f.calls.find(c => c.endpoint === "/git/trees").data.tree;
    assert.ok(entries.some(e => e.path === path("new") && e.sha === sha(6)));
    assert.ok(
      JSON.parse(
        entries.find(e => e.path === listPath).content
      ).hidden.includes("new")
    );
    assert.equal(f.calls.filter(c => c.method === "PATCH").length, 1);
    assert.deepEqual(f.published(), { sha: sha(8), force: false });
    assert.ok(!f.calls.some(c => c.endpoint.startsWith("/contents/")));
  } finally {
    f.restore();
  }
});
test("hidden list failure does not publish the article", async () => {
  const f = fixture({ fail: `/git/blobs/${sha(3)}` });
  try {
    assert.equal(
      (await f.request({ slug: "new", sha: null, hidden: true, content: text }))
        .status,
      502
    );
    assert.equal(f.published(), null);
    assert.ok(!f.calls.some(c => c.endpoint === "/git/refs/heads/main"));
  } finally {
    f.restore();
  }
});
test("old body SHA cannot be replaced by a newer list SHA or guessed null", async () => {
  for (const revision of [sha(2), null]) {
    const f = fixture();
    try {
      assert.equal(
        (
          await f.request({
            slug: "a",
            sha: revision,
            hidden: false,
            content: text,
          })
        ).status,
        409
      );
      assert.equal(f.published(), null);
    } finally {
      f.restore();
    }
  }
});
test("atomic rename deletes source and transfers hidden state in the same tree", async () => {
  const f = fixture({ hidden: ["a"] });
  try {
    assert.equal(
      (
        await f.request({
          slug: "b",
          from: "a",
          fromSha: sha(1),
          sha: null,
          hidden: true,
          content: text,
        })
      ).status,
      200
    );
    const entries = f.calls.find(c => c.endpoint === "/git/trees").data.tree;
    assert.ok(entries.some(e => e.path === path("a") && e.sha === null));
    assert.ok(entries.some(e => e.path === path("b") && e.sha === sha(6)));
    assert.deepEqual(
      JSON.parse(entries.find(e => e.path === listPath).content),
      { hidden: ["b"] }
    );
  } finally {
    f.restore();
  }
});
test("concurrent branch advance is surfaced as conflict, never retried or forced", async () => {
  const f = fixture({ advanced: true });
  try {
    assert.equal(
      (
        await f.request({
          slug: "a",
          sha: sha(1),
          hidden: false,
          content: text,
        })
      ).status,
      409
    );
    assert.equal(f.published(), null);
    assert.equal(f.calls.filter(c => c.method === "PATCH").length, 1);
    assert.equal(f.calls.find(c => c.method === "PATCH").data.force, false);
  } finally {
    f.restore();
  }
});
test("invalid rename/visibility rejected before GitHub access", async () => {
  const f = fixture();
  try {
    assert.equal(
      (await f.request({ slug: "../x", sha: null, content: text })).status,
      400
    );
    assert.equal(
      (await f.request({ slug: "b", from: "a", fromSha: null, content: text }))
        .status,
      400
    );
    assert.equal(
      (
        await f.request({
          slug: "a",
          sha: sha(1),
          hidden: "false",
          content: text,
        })
      ).status,
      400
    );
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("article list understands editor-generated block tags and folded YAML titles", async () => {
  const { onRequestGet } = await import("../functions/api/admin/articles.js");
  const original = globalThis.fetch;
  const source =
    '---\ntitle: >-\n  A folded\n  title\ndescription: multi\npubDatetime: 2020-01-01T00:00:43.123Z\ndraft: true\ntags:\n  - alpha\n  - "tag, with comma"\n---\nbody';
  globalThis.fetch = async url => {
    const endpoint = new URL(url).pathname;
    if (endpoint === "/graphql")
      return Response.json({
        data: {
          repository: {
            object: { entries: [{ oid: sha(1), object: { text: source } }] },
          },
        },
      });
    // Only the article directory, never a recursive whole-repo tree.
    assert.equal(
      decodeURIComponent(endpoint),
      "/repos/test/repo/git/trees/main:src/data/blog"
    );
    assert.equal(new URL(url).search, "");
    return Response.json({
      tree: [{ type: "blob", path: "a.md", sha: sha(1) }],
    });
  };
  try {
    const res = await onRequestGet({
      env: {
        GITHUB_TOKEN: "synthetic",
        GITHUB_REPO: "test/repo",
        GITHUB_BRANCH: "main",
      },
      data: { authenticated: true },
      request: new Request("https://example.test/api/admin/articles"),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.articles[0].title, "A folded title");
    assert.equal(data.articles[0].draft, true);
    assert.equal(data.articles[0].pubDatetime, "2020-01-01T00:00:43.123Z");
    assert.deepEqual(data.articles[0].tags, ["alpha", "tag, with comma"]);
  } finally {
    globalThis.fetch = original;
  }
});

test("ordinary content saves omit visibility and cannot remove an authoritative hidden entry", async () => {
  const f = fixture({ hidden: ["a"] });
  try {
    assert.equal(
      (await f.request({ slug: "a", sha: sha(1), content: text })).status,
      200
    );
    const entries = f.calls.find(c => c.endpoint === "/git/trees").data.tree;
    assert.ok(
      entries.every(e => e.path !== listPath),
      "existing hidden-list blob remains in base tree unchanged"
    );
    assert.equal(
      f.calls.some(c => c.endpoint === `/git/blobs/${sha(3)}`),
      false
    );
  } finally {
    f.restore();
  }
});

test("atomic save refuses a malformed existing hidden schema before any Git write", async () => {
  for (const hiddenText of ["{}", '{"hidden":"bad"}', '{"hidden":[7]}']) {
    const f = fixture({ hiddenText });
    try {
      assert.equal(
        (
          await f.request({
            slug: "new",
            sha: null,
            content: text,
            hidden: true,
          })
        ).status,
        502
      );
      assert.ok(f.calls.every(call => call.method === "GET"));
    } finally {
      f.restore();
    }
  }
});
test("valid unknown metadata and YAML source formatting reach the blob unchanged", async () => {
  const f = fixture();
  const original = text.replace(
    "title: test",
    "title: >-\n  test\ncustom: [one, two] # preserve me"
  );
  try {
    assert.equal(
      (await f.request({ slug: "new", sha: null, content: original })).status,
      200
    );
    assert.equal(
      f.calls.find(call => call.endpoint === "/git/blobs").data.content,
      original
    );
  } finally {
    f.restore();
  }
});
