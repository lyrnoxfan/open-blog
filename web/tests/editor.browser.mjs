import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
after(() => browser.close());
const origin = "http://127.0.0.1:48967";
const html = fs.readFileSync(
  new URL("../public/desk/index.html", import.meta.url),
  "utf8"
);
const bundle = fs.readFileSync(
  new URL("../public/vendor/editor/frontmatter.js", import.meta.url),
  "utf8"
);
const A1 = "1".repeat(40),
  A2 = "2".repeat(40),
  B1 = "3".repeat(40);
const content = (title, body) =>
  `---\ntitle: "${title}"\ndescription: >-\n  First line\n  second line\ntags: ["blog"]\npubDatetime: 2020-01-01T00:00:43.123Z\ndraft: false\n---\n\n${body}`;
const articles = [
  { slug: "post-a", title: "Post A", sha: A1, tags: ["blog"] },
  { slug: "post-b", title: "Post B", sha: B1, tags: ["astro"] },
];
const json = (route, obj, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(obj),
  });
async function defaultGet(route, u) {
  if (u.searchParams.has("slug")) {
    const slug = u.searchParams.get("slug");
    return json(route, {
      slug,
      sha: slug === "post-a" ? A1 : B1,
      content: content(
        slug === "post-a" ? "Post A" : "Post B",
        slug === "post-a" ? "A OLD BODY" : "B ORIGINAL BODY"
      ),
    });
  }
  return json(route, { articles, tags: ["blog", "astro"] });
}
async function setup(
  t,
  handler,
  { storage = "normal", acceptDraft = false } = {}
) {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.addInitScript(
    ({ articles, storage }) => {
      localStorage.setItem(
        "blog-articles-cache-v2",
        JSON.stringify({
          articles,
          tags: ["blog", "astro"],
          syncedAt: Date.now(),
        })
      );
      if (storage !== "normal") {
        Storage.prototype.setItem = () => {
          throw new DOMException("unavailable", "QuotaExceededError");
        };
        if (storage === "blocked")
          Storage.prototype.getItem = () => {
            throw new DOMException("unavailable", "SecurityError");
          };
      }
    },
    { articles, storage }
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => (acceptDraft ? d.accept() : d.dismiss()));
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname === "/desk/")
      return route.fulfill({ contentType: "text/html", body: html });
    if (u.pathname === "/vendor/editor/frontmatter.js")
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    const handled = await handler?.(route, u);
    if (handled) return;
    if (u.pathname === "/api/admin/guest-hidden")
      return json(route, { hidden: [] });
    if (u.pathname === "/api/admin/articles") return defaultGet(route, u);
    return route.abort();
  });
  await page.goto(origin + "/desk/");
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("同步")
  );
  if (storage === "blocked") {
    // Cached list cannot be read; explicit sync must still allow editing.
    await page.locator("#sync").click();
    await page.waitForFunction(() =>
      document.querySelector("#syncpill").textContent.includes("全部已同步")
    );
  }
  return { page, context, errors };
}
async function open(page, name, body) {
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForFunction(
    b => document.querySelector("#markdown").value.includes(b),
    body
  );
}

test("sync updates list but cannot silently rebase an old body onto newer SHA", async t => {
  let listRoute, put;
  const { page, errors } = await setup(t, async (route, u) => {
    if (route.request().method() === "PUT") {
      put = JSON.parse(route.request().postData());
      await json(route, { error: "conflict" }, 409);
      return true;
    }
    if (u.pathname === "/api/admin/articles" && !u.searchParams.has("slug")) {
      listRoute = route;
      return true;
    }
  });
  await page.locator("#sync").click();
  await open(page, "Post A", "A OLD BODY");
  await page.locator("#markdown").fill("A LOCAL EDIT");
  await json(listRoute, {
    articles: [{ ...articles[0], sha: A2 }, articles[1]],
    tags: ["blog"],
  });
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("全部已同步")
  );
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("冲突")
  );
  assert.equal(put.sha, A1);
  assert.ok(put.content.includes("A LOCAL EDIT"));
  assert.deepEqual(errors, []);
});

test("A save completion cannot change B fields, baseline, persisted draft or pending controls", async t => {
  let deferred, firstResolve;
  const started = new Promise(r => (firstResolve = r));
  let nextPut;
  const { page, errors } = await setup(t, async route => {
    if (route.request().method() === "PUT") {
      if (!deferred) {
        deferred = route;
        firstResolve();
        return true;
      }
      nextPut = JSON.parse(route.request().postData());
      await json(route, { error: "conflict" }, 409);
      return true;
    }
  });
  await open(page, "Post A", "A OLD BODY");
  await page.locator("#markdown").fill("A SENT");
  await page.locator("#save").click();
  await started;
  await page.locator("#back").click();
  await open(page, "Post B", "B ORIGINAL BODY");
  await page.locator("#markdown").fill("B UNSAVED");
  await page.waitForTimeout(600);
  const before = await page.evaluate(() =>
    localStorage.getItem("blog-draft:post-b")
  );
  await json(deferred, { ok: true, sha: A2, hidden: [] });
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("当前文章未变")
  );
  assert.equal(await page.locator("#markdown").inputValue(), "B UNSAVED");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blog-draft:post-b")),
    before
  );
  assert.equal(await page.locator("#save").isEnabled(), true);
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("冲突")
  );
  assert.equal(nextPut.slug, "post-b");
  assert.equal(nextPut.sha, B1);
  assert.deepEqual(errors, []);
});

test("delayed A open cannot replace already loaded B", async t => {
  let deferred, resolve;
  const started = new Promise(r => (resolve = r));
  const { page } = await setup(t, async (route, u) => {
    if (u.searchParams.get("slug") === "post-a") {
      deferred = route;
      resolve();
      return true;
    }
  });
  await page.getByRole("button", { name: /Post A/ }).click();
  await started;
  await page.locator("#back").click();
  await open(page, "Post B", "B ORIGINAL BODY");
  await json(deferred, {
    slug: "post-a",
    sha: A1,
    content: content("Post A", "A LATE"),
  });
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#slug").inputValue(), "post-b");
  assert.equal(
    await page.locator("#markdown").inputValue(),
    "\nB ORIGINAL BODY"
  );
});

test("late hidden-state failure cannot flip B checkbox or disable B controls", async t => {
  let deferred, resolve;
  const started = new Promise(r => (resolve = r));
  const { page } = await setup(t, async (route, u) => {
    if (
      u.pathname === "/api/admin/guest-hidden" &&
      route.request().method() === "PUT"
    ) {
      deferred = route;
      resolve();
      return true;
    }
  });
  await open(page, "Post A", "A OLD BODY");
  await page.locator("#guesthide").check();
  await started;
  await page.locator("#back").click();
  await open(page, "Post B", "B ORIGINAL BODY");
  await json(deferred, { error: "synthetic failure" }, 502);
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#guesthide").isChecked(), false);
  assert.equal(await page.locator("#guesthide").isEnabled(), true);
  assert.equal(await page.locator("#status").textContent(), "已载入");
});

test("real editor saves multiline YAML and timestamp precision; one PUT includes hidden new/rename state", async t => {
  let put,
    requests = [];
  const { page } = await setup(t, async (route, u) => {
    if (route.request().method() === "PUT") {
      requests.push(u.pathname);
      put = JSON.parse(route.request().postData());
      await json(route, { ok: true, sha: A2, hidden: ["renamed"] });
      return true;
    }
  });
  await open(page, "Post A", "A OLD BODY");
  assert.equal(
    await page.locator("#description").inputValue(),
    "First line second line"
  );
  await page.locator("#slug").fill("renamed");
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("已提交")
  );
  assert.equal(put.from, "post-a");
  assert.equal(put.fromSha, A1);
  assert.equal(put.sha, null);
  assert.match(put.content, /description: >-\n  First line second line/);
  assert.match(put.content, /pubDatetime: 2020-01-01T00:00:43.123Z/);
  assert.deepEqual(requests, ["/api/admin/articles"]);
  await page.locator("#new").click();
  await page.locator("#slug").fill("hidden-new");
  await page.locator("#title").fill("New");
  await page.locator("#draft").uncheck();
  await page.locator("#guesthide").check();
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("已提交")
  );
  assert.equal(put.hidden, true);
  assert.equal(put.slug, "hidden-new");
  assert.equal(put.sha, null);
  assert.deepEqual(requests, ["/api/admin/articles", "/api/admin/articles"]);
});

test("localStorage write failure is visible and does not block editing or a successful remote save", async t => {
  const { page, errors } = await setup(
    t,
    async route => {
      if (route.request().method() === "PUT") {
        await json(route, { ok: true, sha: A2, hidden: [] });
        return true;
      }
    },
    { storage: "quota" }
  );
  await open(page, "Post A", "A OLD BODY");
  await page.locator("#markdown").fill("EDIT");
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("本机草稿保存失败")
  );
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#syncpill").textContent.includes("已提交")
  );
  assert.deepEqual(errors, []);
});
test("blocked localStorage reads degrade without preventing opening or editing an article", async t => {
  const { page, errors } = await setup(t, null, { storage: "blocked" });
  await open(page, "Post A", "A OLD BODY");
  assert.ok(
    (await page.locator("#status").textContent()).includes("本机存储不可读")
  );
  await page.locator("#markdown").fill("CAN EDIT");
  assert.equal(await page.locator("#markdown").inputValue(), "CAN EDIT");
  assert.deepEqual(errors, []);
});


test("restored drafts keep their own baseline; unknown legacy baselines cannot borrow server SHA", async t => {
  for (const sha of [A2, undefined]) {
    let put;
    const { page, errors } = await setup(t, async route => {
      if (route.request().method() === "PUT") {
        put = JSON.parse(route.request().postData());
        await json(route, {error: "conflict"}, 409);
        return true;
      }
    }, {acceptDraft: true});
    await page.evaluate(sha => localStorage.setItem("blog-draft:post-a", JSON.stringify({_sha: sha, markdown: "OLDER LOCAL BODY"})), sha);
    await open(page, "Post A", "OLDER LOCAL BODY");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("核对"));
    assert.equal(put.sha, sha || null);
    assert.ok(put.content.includes("OLDER LOCAL BODY"));
    assert.deepEqual(errors, []);
  }
});

test("failed visibility sync never claims success or sends guessed false on ordinary save", async t => {
  let put;
  const {page, errors} = await setup(t, async (route,u) => {
    if (u.pathname === "/api/admin/guest-hidden") { await json(route,{error:"unavailable"},503); return true; }
    if (route.request().method() === "PUT") { put=JSON.parse(route.request().postData()); await json(route,{ok:true,sha:A2}); return true; }
  });
  await page.locator("#sync").click();
  await page.waitForFunction(() => document.querySelector("#syncpill").textContent.includes("可见性同步失败"));
  await open(page,"Post A","A OLD BODY");
  assert.equal(await page.locator("#guesthide").evaluate(e=>e.indeterminate),true);
  await page.locator("#title").fill("Normal content edit");
  await page.locator("#save").click();
  await page.waitForFunction(() => document.querySelector("#syncpill").textContent.includes("已提交"));
  assert.equal(Object.hasOwn(put,"hidden"),false);
  assert.deepEqual(errors,[]);
});

test("new hidden draft persists visibility through reload, including checkbox-only changes", async t => {
  let put;
  const {page} = await setup(t, async route => {
    if(route.request().method()==="PUT") {put=JSON.parse(route.request().postData()); await json(route,{ok:true,sha:A2,hidden:["new-hidden"]});return true;}
  },{acceptDraft:true});
  await page.locator("#new").click();
  await page.locator("#title").fill("New hidden");
  await page.locator("#slug").fill("new-hidden");
  await page.locator("#draft").uncheck();
  await page.locator("#guesthide").check();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("blog-draft:new")||"{}").guesthide===true);
  await page.reload();
  await page.locator("#new").click();
  assert.equal(await page.locator("#guesthide").isChecked(),true);
  assert.equal(await page.locator("#guesthide").evaluate(e=>e.indeterminate),false);
  await page.locator("#save").click();
  await page.waitForFunction(()=>document.querySelector("#syncpill").textContent.includes("已提交"));
  assert.equal(put.hidden,true);
});

test("legacy new draft requires an explicit visibility choice rather than silently publishing", async t => {
  let puts=0;
  const {page} = await setup(t,async route=>{if(route.request().method()==="PUT"){puts++;await json(route,{ok:true,sha:A2});return true;}},{acceptDraft:true});
  await page.evaluate(()=>localStorage.setItem("blog-draft:new",JSON.stringify({title:"Legacy",slug:"legacy",markdown:"text",draft:false})));
  await page.locator("#new").click();
  assert.equal(await page.locator("#guesthide").evaluate(e=>e.indeterminate),true);
  await page.locator("#save").click();
  assert.match(await page.locator("#status").textContent(),/明确选择/);
  assert.equal(puts,0);
  await page.locator("#guesthide").check();
  await page.locator("#save").click();
  await page.waitForFunction(()=>document.querySelector("#syncpill").textContent.includes("已提交"));
  assert.equal(puts,1);
});

test("HTTP 200 with broken or incomplete JSON keeps the local draft and never claims success", async t => {
  for (const body of ["{broken", JSON.stringify({ ok: true }), JSON.stringify({ sha: A2, hidden: "x" })]) {
    const { page, errors } = await setup(t, async route => {
      if (route.request().method() === "PUT") {
        await route.fulfill({ status: 200, contentType: "application/json", body });
        return true;
      }
    });
    await open(page, "Post A", "A OLD BODY");
    await page.locator("#markdown").fill("A PRECIOUS EDIT");
    await page.waitForTimeout(600);
    await page.locator("#save").click();
    await page.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("提交结果未知")
    );
    const draft = await page.evaluate(() =>
      localStorage.getItem("blog-draft:post-a")
    );
    assert.ok(draft && draft.includes("A PRECIOUS EDIT"), body);
    assert.equal(JSON.parse(draft)._slug, "post-a");
    assert.equal(await page.locator("#view-edit").isVisible(), true);
    assert.equal(await page.locator("#markdown").inputValue(), "A PRECIOUS EDIT");
    assert.equal(await page.locator("#save").isEnabled(), true);
    assert.deepEqual(errors, []);
  }
});

test("typing while another article loads cannot leak into either article's draft", async t => {
  let deferred, resolve;
  const started = new Promise(r => (resolve = r));
  const { page, errors } = await setup(t, async (route, u) => {
    if (u.searchParams.get("slug") === "post-b") {
      deferred = route;
      resolve();
      return true;
    }
  });
  await open(page, "Post A", "A OLD BODY");
  await page.locator("#markdown").fill("A SAVED LOCALLY");
  await page.waitForTimeout(600);
  await page.locator("#back").click();
  await page.getByRole("button", { name: /Post B/ }).click();
  await started;
  // Loading: fields are locked and no longer show A.
  assert.equal(await page.locator("#markdown").evaluate(e => e.readOnly), true);
  assert.equal(await page.locator("#title").evaluate(e => e.readOnly), true);
  assert.equal(await page.locator("#draft").isDisabled(), true);
  assert.equal(await page.locator("#markdown").inputValue(), "");
  await page.locator("#markdown").focus();
  await page.keyboard.type("LEAK");
  // Even a forced value change + input event (IME / extension) must not autosave.
  await page.evaluate(() => {
    const m = document.querySelector("#markdown");
    m.value = "FORCED LEAK";
    m.dispatchEvent(new Event("input", { bubbles: true }));
    window.dispatchEvent(new Event("pagehide"));
  });
  await page.waitForTimeout(700);
  const a = await page.evaluate(() => localStorage.getItem("blog-draft:post-a"));
  assert.ok(a.includes("A SAVED LOCALLY"));
  assert.ok(!a.includes("LEAK"));
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blog-draft:post-b")),
    null
  );
  await defaultGet(deferred, new URL(deferred.request().url()));
  await page.waitForFunction(() =>
    document.querySelector("#markdown").value.includes("B ORIGINAL BODY")
  );
  assert.equal(await page.locator("#markdown").evaluate(e => e.readOnly), false);
  assert.equal(await page.locator("#draft").isDisabled(), false);
  await page.locator("#markdown").fill("B EDIT");
  await page.waitForTimeout(600);
  const b = JSON.parse(
    await page.evaluate(() => localStorage.getItem("blog-draft:post-b"))
  );
  assert.equal(b._slug, "post-b");
  assert.equal(b.markdown, "B EDIT");
  assert.deepEqual(errors, []);
});

test("a draft stored under the wrong slug is discarded instead of restored", async t => {
  const { page, context, errors } = await setup(t, null, { acceptDraft: true });
  await page.evaluate(
    sha =>
      localStorage.setItem(
        "blog-draft:post-b",
        JSON.stringify({ _sha: sha, _slug: "post-a", _schema: 3, markdown: "A CONTENT IN B SLOT", title: "Post A" })
      ),
    B1
  );
  await open(page, "Post B", "B ORIGINAL BODY");
  await page.waitForTimeout(100);
  const md = await page.locator("#markdown").inputValue();
  assert.equal(md.trim(), "B ORIGINAL BODY");
  assert.ok(!md.includes("A CONTENT IN B SLOT"));
  assert.deepEqual(errors, []);
  void context;
});
