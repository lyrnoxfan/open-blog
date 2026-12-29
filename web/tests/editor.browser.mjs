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
const preview = fs.readFileSync(
  new URL("../public/vendor/editor/preview.js", import.meta.url),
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
  await page.addInitScript(accept=>{
    new MutationObserver(()=>{
      const choice=document.querySelector('#decision[open]:not([data-danger])');
      if(choice)choice.querySelector(accept?"#approve":"#decline").click();
    }).observe(document,{subtree:true,attributes:true,attributeFilter:["open"]});
  },acceptDraft);
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname === "/desk/")
      return route.fulfill({ contentType: "text/html", body: html });
    if (u.pathname === "/vendor/editor/frontmatter.js")
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    if (u.pathname === "/vendor/editor/preview.js")
      return route.fulfill({ contentType: "text/javascript", body: preview });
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

test("late save caches only the sent draft and retains newer local fields", async t => {
  let release;
  const sent = new Promise(resolve => (release = resolve));
  const { page, errors } = await setup(t, async route => {
    if (route.request().method() !== "PUT") return;
    release(route);
    return true;
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.click("#new");
  assert.equal(await page.isVisible("#delete"), false);
  assert.equal(await page.textContent("#save"), "保存草稿");
  await page.click("#fold-meta");
  await page.fill("#slug", "new-entry");
  await page.fill("#title", "Sent title");
  await page.fill("#tags", "sent");
  await page.click("#save");
  const route = await sent;
  assert.ok(await page.isDisabled("#guesthide"));
  await page.fill("#title", "Unsaved title");
  await page.fill("#tags", "local");
  await page.uncheck("#draft");
  await page.fill("#date", "2033-04-05T06:07");
  await json(route, { sha: A2, hidden: [] });
  await page.waitForSelector("#save:enabled");
  assert.equal(await page.textContent("#save"), "发布文章");
  assert.ok(await page.isEnabled("#guesthide"));
  await page.click("#mode");
  await page.click("#back");
  const [cache, draft] = await page.evaluate(() =>
    ["blog-articles-cache-v2", "blog-draft:new-entry"].map(k => JSON.parse(localStorage.getItem(k)))
  );
  assert.equal(cache.articles[0].title, "Sent title");
  assert.equal(cache.articles[0].draft, true);
  assert.deepEqual(cache.articles[0].tags, ["sent"]);
  assert.ok(!cache.tags.includes("local"));
  assert.ok(route.request().postDataJSON().content.includes(cache.articles[0].pubDatetime));
  assert.equal(draft.title, "Unsaved title");
  assert.equal(draft._sha, A2);
  assert.equal(draft.draft, false);
  assert.match(await page.locator(".post").first().innerText(), /本机草稿/);
  await page.click("#new");
  assert.equal(await page.isVisible("#markdown"), true);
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
  await page.click("#fold-meta");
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
  await page.click("#fold-meta");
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
  await page.click("#fold-meta");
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
  await page.click("#fold-meta");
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

test("mobile writing starts above the fold and validation reveals metadata", async t => {
  const { page, errors } = await setup(t);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.click("#new");
  const body = page.locator("#markdown");
  assert.ok((await body.boundingBox()).y < 310);
  assert.equal(await page.isVisible("#slug"), false);
  await page.fill("#title", "A letter");
  await body.fill("A short note");
  await page.click("#mode");
  assert.ok(await page.isVisible("#preview"));
  await page.click("#zen");
  assert.ok(await body.isVisible());
  assert.equal(await page.isVisible(".toolbar-card"), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.keyboard.press("Escape");
  assert.ok(await page.isVisible(".toolbar-card"));
  await page.click("#zen");
  await page.click("#save");
  assert.ok(await page.isVisible("#slug"));
  assert.equal(await page.evaluate(() => document.activeElement.id), "slug");
  assert.equal(await body.inputValue(), "A short note");
  assert.deepEqual(errors, []);
});

test("slash commands preserve normal prose, sync preview scrolling and escape cleanly", async t => {
  const { page, errors } = await setup(t);
  await page.click("#new");
  const body = page.locator("#markdown");
  await body.press("/");
  assert.ok(await page.isVisible("#commands"));
  await body.press("ArrowDown");
  await body.press("Enter");
  assert.match(await body.inputValue(), /^### /);
  await body.press("/");
  assert.ok(await page.isHidden("#commands"));
  await page.click("#zen");
  await body.fill("");
  await body.press("/");
  await page.keyboard.press("Escape");
  assert.equal(await body.inputValue(), "/");
  assert.ok(await page.isHidden("#commands"));
  assert.equal(await page.getAttribute("#zen", "aria-pressed"), "true");
  await page.keyboard.press("Escape");
  await body.fill("长文正文。\n\n".repeat(100));
  await page.waitForFunction(() => document.querySelector("#preview").scrollHeight > 1500);
  await body.evaluate(el => el.scrollTop = el.scrollHeight);
  await page.waitForFunction(() => document.querySelector("#preview").scrollTop > 500);
  await page.click("#link-scroll");
  const previous = await page.locator("#preview").evaluate(el => el.scrollTop);
  await body.evaluate(el => el.scrollTop = 0);
  await page.waitForFunction(() => document.querySelector("#markdown").scrollTop === 0);
  assert.equal(await page.locator("#preview").evaluate(el => el.scrollTop), previous);
  assert.deepEqual(errors, []);
});

test("an upload reports progress and inserts the URL, and dismissing delete never sends it", async t => {
  let deletes = 0, uploads = 0;
  const { page, errors } = await setup(t, async (route,url) => {
    if (route.request().method() === "DELETE") { deletes++; await route.abort(); return true; }
    if (url.pathname !== "/api/admin/media") return;
    uploads++;
    assert.equal(route.request().headers()["x-blog-request"], "1");
    await json(route, { url: "/uploads/movie.mp4" });
    return true;
  });
  await open(page,"Post A","A OLD BODY");
  await page.setInputFiles("#video", { name: "movie.mp4", mimeType: "video/mp4", buffer: Buffer.from("demo") });
  await page.waitForFunction(() => document.querySelector("#markdown").value.includes("/uploads/movie.mp4"));
  assert.equal(uploads, 1);
  assert.ok(await page.isHidden("#transfer"));
  await page.click("#fold-meta");
  await page.click("#delete");
  assert.ok(await page.isVisible("#decision[data-danger]"));
  await page.keyboard.press("Escape");
  assert.equal(deletes, 0);
  assert.ok(await page.isHidden("#decision"));
  assert.deepEqual(errors, []);
});

test("the writing desk filters, sorts and restores an unsent new manuscript", async t => {
  const { page, errors } = await setup(t, async (route, u) => {
    if (u.pathname !== "/api/admin/articles" || u.searchParams.has("slug")) return;
    await json(route, {articles:[
      {...articles[0], pubDatetime:"2025-01-05T00:00:00Z", draft:true},
      {...articles[1], pubDatetime:"2026-01-05T00:00:00Z"},
    ]});
    return true;
  }, {acceptDraft:true});
  await page.setViewportSize({width:320, height:680});
  await page.click("#sync");
  await page.waitForFunction(() => document.querySelector("#syncpill").textContent.includes("全部已同步"));
  const titles = page.locator(".ptitle");
  assert.deepEqual(await titles.allTextContents(), ["Post B", "Post A"]);
  await page.selectOption("#sort", "oldest");
  assert.deepEqual(await titles.allTextContents(), ["Post A", "Post B"]);
  await page.fill("#search", "  POST  #blog  ");
  assert.deepEqual(await titles.allTextContents(), ["Post A"]);
  await page.click("[data-filter=published]");
  await page.getByRole("button", {name:"清除筛选"}).click();
  assert.equal(await page.getAttribute("[data-filter=all]", "aria-pressed"), "true");
  assert.equal(await page.inputValue("#search"), "");
  await page.click("#new");
  await page.fill("#title","New manuscript");
  await page.fill("#markdown","Body");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+b");
  assert.equal(await page.inputValue("#markdown"), "**Body**");
  await page.click("#back");
  await page.click("[data-filter=local]");
  assert.deepEqual(await titles.allTextContents(), ["New manuscript"]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator(".post").click();
  await page.waitForFunction(() => document.querySelector("#markdown").value === "**Body**");
  assert.deepEqual(errors, []);
});

test("legacy backups can be restored and exported without overwriting an article named new", async t => {
  const { page, errors } = await setup(t, null, { acceptDraft: true });
  // Simulate a pre-existing timestamp backup. The article named 'new' also has
  // a draft in the legacy slot, which must not be mistaken for a new manuscript.
  await page.evaluate(() => {
    localStorage.setItem(
      "blog-draft:new",
      JSON.stringify({ _slug: "new", title: "Cloud draft" })
    );
    localStorage.setItem(
      "blog-draft:new:12345",
      JSON.stringify({
        _slug: null,
        title: "Older",
        markdown: "older body",
        guesthide: true,
      })
    );
  });
  await page.reload();
  await page.click("[data-filter=local]");
  assert.deepEqual(await page.locator(".ptitle").allInnerTexts(), ["Older"]);
  await page.locator(".post").click();
  await page.waitForFunction(
    () => document.querySelector("#markdown").value === "older body"
  );
  await page.fill("#markdown", "Updated body");
  await page.click("#fold-meta");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#export-md"),
  ]);
  assert.equal(download.suggestedFilename(), "Older.md");
  const text = fs.readFileSync(await download.path(), "utf8");
  assert.match(text, /^---\n/);
  assert.match(text, /Updated body$/);
  await page.click("#back");
  const drafts = await page.evaluate(() =>
    ["new", "new:12345"].map(k =>
      JSON.parse(localStorage.getItem("blog-draft:" + k))
    )
  );
  assert.equal(drafts[0].title, "Cloud draft");
  assert.equal(drafts[1].markdown, "Updated body");
  assert.equal(drafts[1].guesthide, true);
  assert.deepEqual(errors, []);
});

test("declining a restore keeps both drafts accessible after a reload", async t => {
  const { page, errors } = await setup(t);
  for (const name of ["Alpha", "Beta"]) {
    await page.click("#new");
    await page.fill("#title", name);
    await page.fill("#markdown", name + " body");
    await page.click("#back");
  }
  await page.reload();
  await page.click("[data-filter=local]");
  assert.deepEqual((await page.locator(".ptitle").allTextContents()).sort(), [
    "Alpha",
    "Beta",
  ]);
  assert.deepEqual(errors, []);
});

test("mobile loads the GFM preview on demand and leaves raw HTML inert", async t => {
  const { page, errors } = await setup(t);
  const loads = [];
  page.on("request", r => {
    if (r.url().endsWith("/vendor/editor/preview.js")) loads.push(r.url());
  });
  await page.setViewportSize({ width: 320, height: 660 });
  await page.click("#new");
  await page.click('[data-md="table"]');
  assert.match(await page.inputValue("#markdown"), /\| --- \| --- \|/);
  await page.fill(
    "#markdown",
    [
      "1. First\n2. Second",
      "- [x] Done\n- [ ] Next",
      "| A | B | C | D | E |\n| --- | --- | --- | --- | --- |\n| 1 | 2 | 3 | 4 | 5 |",
      "`**literal**`",
      '<video controls src="/demo.mp4"></video>',
      "<script>throw Error('unexpected script')</script>",
      "[unsafe](javascript:alert(1))",
    ].join("\n\n")
  );
  await page.waitForFunction(() =>
    document.querySelector("#status").innerText.includes("已保存到本机")
  );
  assert.equal(loads.length, 0);
  await page.click("#mode");
  const preview = page.locator("#preview");
  await preview.locator('.preview-table[tabindex="0"]').waitFor();
  assert.equal(loads.length, 1);
  assert.equal(await preview.locator("th").count(), 5);
  assert.equal(await preview.locator("ol li").count(), 2);
  assert.equal(await preview.locator("input:checked:disabled").count(), 1);
  assert.equal(await preview.locator("code").innerText(), "**literal**");
  assert.equal(
    await preview.locator("video[controls]").getAttribute("src"),
    "/demo.mp4"
  );
  assert.equal(await preview.locator("script, a[href]").count(), 0);
  assert.deepEqual(errors, []);
});

test("a new manuscript starts private, Ctrl+S saves locally and the audience shortcut reveals the choice", async t => {
  const requests = [];
  const { page } = await setup(t, route => {
    if (route.request().method() === "PUT") requests.push(route.request().url());
  });
  await page.click("#new");
  assert.ok(await page.isChecked("#draft"));
  assert.ok(await page.isChecked("#guesthide"));
  assert.match(await page.innerText("#audience"), /仅主站/);
  await page.fill("#markdown", "local only");
  await page.keyboard.press("Control+s");
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("blog-draft:new")));
  assert.equal(draft.markdown, "local only");
  assert.equal(draft.guesthide, true);
  await page.click("#audience");
  assert.ok(await page.isVisible("#guesthide"));
  assert.equal(await page.evaluate(() => document.activeElement.id), "guesthide");
  await page.uncheck("#guesthide");
  assert.match(await page.innerText("#audience"), /访客可见/);
  assert.deepEqual(requests, []);
});

test("changing an existing private article to guest-visible requires explicit confirmation", async t => {
  const writes = [];
  const { page } = await setup(t, async (route, u) => {
    if (u.pathname !== "/api/admin/guest-hidden") return;
    if (route.request().method() === "PUT") writes.push(route.request().postDataJSON());
    await json(route, { hidden: writes.length ? [] : ["post-a"] });
    return true;
  });
  await page.click("#sync");
  await page.waitForFunction(() => document.querySelector("#syncpill").textContent.includes("全部已同步"));
  await open(page, "Post A", "A OLD BODY");
  await page.click("#audience");
  assert.ok(await page.isChecked("#guesthide"));
  await page.click("#guesthide");
  await page.click("#decline");
  assert.ok(await page.isChecked("#guesthide"));
  assert.deepEqual(writes, []);
  await page.click("#guesthide");
  await page.click("#approve");
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("已对访客显示"));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].hidden, false);
});

test("an unwritable draft survives a cancelled return to the manuscript list", async t => {
  const { page } = await setup(t, null, { storage: "quota" });
  await page.click("#new");
  await page.fill("#markdown", "keep these words");
  await page.click("#back");
  await page.click("#decline");
  assert.equal(await page.inputValue("#markdown"), "keep these words");
  assert.ok(await page.isVisible("#view-edit"));
  await page.click("#back");
  await page.click("#approve");
  await page.locator("#view-list").waitFor();
});

test("outline jumps to real headings on mobile without changing the draft or undo history", async t => {
  const { page, errors } = await setup(t);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.click("#new");
  const body = page.locator("#markdown");
  const source =
    "序章\n===\n\n~~~md\n## 示例标题\n~~~\n\n" +
    "一行文字。\n".repeat(90) +
    "## 归舟\n\n### 小记\n\n" +
    "另一行。\n".repeat(45);
  await body.fill(source);
  await body.press("End");
  await page.keyboard.type("!");
  await page.click("#show-outline");
  await page.waitForSelector("#sections button");
  assert.equal(await page.locator("#sections button").count(), 3);
  assert.doesNotMatch(await page.innerText("#sections"), /示例标题/);
  await page.locator("#sections button").filter({ hasText: "归舟" }).click();
  const caret = await body.evaluate(el => [
    el.selectionStart,
    el.selectionEnd,
    el.scrollTop,
    el.scrollHeight,
  ]);
  assert.deepEqual(caret.slice(0, 2), [
    source.indexOf("## 归舟"),
    source.indexOf("## 归舟"),
  ]);
  assert.ok(caret[2] > caret[3] * 0.4 && caret[2] < caret[3] * 0.78);
  assert.equal(await body.inputValue(), source + "!");
  await body.press("Control+z");
  assert.equal(await body.inputValue(), source);
  await page.click("#zen");
  await page.click("#show-outline");
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#outline"));
  assert.equal(await page.getAttribute("#zen", "aria-pressed"), "true");
  assert.deepEqual(errors, []);
});

test("stalled list reads unlock sync and leave cached manuscripts usable", async t => {
  let stalled = false;
  const { page } = await setup(t, (_route, u) => {
    if (u.pathname === "/api/admin/articles" && !u.search && !stalled) {
      stalled = true;
      return true;
    }
  });
  await page.clock.install();
  await page.click("#sync");
  await page.clock.fastForward(16000);
  await page.locator("#syncpill.err").waitFor({ timeout: 3000 });
  assert.ok(await page.isEnabled("#sync"));
  assert.ok(await page.getByRole("button", { name: /Post A/ }).isVisible());
  await page.click("#sync");
  await page
    .locator("#syncpill")
    .filter({ hasText: "全部已同步" })
    .waitFor({ timeout: 3000 });
});

test("declining a saved article draft keeps its contents and lists a separate local version", async t => {
  const { page, errors } = await setup(t);
  await page.evaluate(
    sha =>
      localStorage.setItem(
        "blog-draft:post-a",
        JSON.stringify({ _slug: "post-a", _sha: sha, markdown: "previous" })
      ),
    A1
  );
  await open(page, "Post A", "A OLD BODY");
  await page.fill("#title", "Alternate version");
  await page.fill("#markdown", "first edit");
  await page.keyboard.press("Control+s");
  await page.fill("#markdown", "second edit");
  await page.click("#back");
  await page.reload();
  await page.click("[data-filter=local]");
  assert.equal(await page.locator(".post").count(), 2);
  assert.match(
    await page.getByRole("button", { name: /Alternate version/ }).innerText(),
    /本机副本/
  );
  const { original, copies } = await page.evaluate(() => ({
    original: JSON.parse(localStorage.getItem("blog-draft:post-a")),
    copies: Object.keys(localStorage)
      .filter(k => k.startsWith("blog-draft:new:"))
      .map(k => JSON.parse(localStorage.getItem(k))),
  }));
  assert.equal(original.markdown, "previous");
  assert.equal(copies.length, 1);
  assert.equal(copies[0].markdown, "second edit");
  assert.equal(copies[0]._slug, "post-a");
  assert.equal(copies[0]._sha, A1);
  assert.deepEqual(errors, []);
});

test("a restored draft cannot replay a stale guest setting or erase another tab's work on submit", async t => {
  let release;
  const sent = new Promise(resolve => (release = resolve));
  const { page } = await setup(
    t,
    async (route, u) => {
      if (route.request().method() === "PUT") {
        release(route);
        return true;
      }
      if (u.pathname === "/api/admin/guest-hidden") {
        await json(route, { hidden: ["post-a"] });
        return true;
      }
    },
    { acceptDraft: true }
  );
  await page.click("#sync");
  await page.locator("#syncpill").filter({ hasText: "全部已同步" }).waitFor();
  await page.evaluate(
    sha =>
      localStorage.setItem(
        "blog-draft:post-a",
        JSON.stringify({
          _slug: "post-a",
          _sha: sha,
          guesthide: false,
          markdown: "recover this",
        })
      ),
    A1
  );
  await open(page, "Post A", "recover this");
  assert.equal(await page.isChecked("#guesthide"), true);
  await page.click("#save");
  const route = await sent;
  assert.equal(Object.hasOwn(route.request().postDataJSON(), "hidden"), false);
  const other = JSON.stringify({
    _slug: "post-a",
    _sha: A1,
    markdown: "other tab",
  });
  await page.evaluate(
    raw => localStorage.setItem("blog-draft:post-a", raw),
    other
  );
  await json(route, { ok: true, sha: A2, hidden: ["post-a"] });
  await page.locator("#view-list").waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blog-draft:post-a")),
    other
  );
});

test("offline copies start as private new drafts and discarding one never touches the original", async t => {
  const writes = [];
  const { page } = await setup(
    t,
    async (route, u) => {
      if (route.request().method() !== "GET") writes.push(u.pathname);
      if (u.searchParams.has("slug")) {
        await route.abort("internetdisconnected");
        return true;
      }
    },
    { acceptDraft: true }
  );
  const local = JSON.stringify({
    _slug: "post-a",
    _sha: A1,
    slug: "post-a",
    title: "Original",
    markdown: "rescue me",
    draft: false,
    guesthide: false,
  });
  await page.evaluate(
    raw => localStorage.setItem("blog-draft:post-a", raw),
    local
  );
  await open(page, "Post A", "rescue me");
  assert.equal(await page.inputValue("#slug"), "");
  assert.ok(await page.isChecked("#guesthide"));
  assert.ok(await page.isChecked("#draft"));
  await page.keyboard.press("Control+s");
  await page.click("#fold-meta");
  await page.click("#discard");
  await page.click("#decline");
  assert.equal(await page.inputValue("#markdown"), "rescue me");
  await page.click("#discard");
  await page.click("#approve");
  await page.locator("#view-list").waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blog-draft:new")),
    null
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("blog-draft:post-a")),
    local
  );
  assert.deepEqual(writes, []);
});

test("a pending delete locks editing until a confirmed result, an incomplete response keeps the draft", async t => {
  let release;
  const sent = new Promise(resolve => (release = resolve));
  const { page } = await setup(t, async route => {
    if (route.request().method() === "DELETE") {
      release(route);
      return true;
    }
  });
  await open(page, "Post A", "A OLD BODY");
  await page.fill("#markdown", "do not lose me");
  await page.click("#fold-meta");
  await page.click("#delete");
  await page.click("#approve");
  const route = await sent;
  assert.ok(await page.isDisabled("#save"));
  assert.ok(await page.isDisabled("#back"));
  assert.ok(!(await page.isEditable("#markdown")));
  await json(route, {});
  await page.locator("#status").filter({ hasText: "删除结果未知" }).waitFor();
  assert.ok(await page.isEnabled("#save"));
  assert.ok(await page.isEditable("#markdown"));
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("blog-draft:post-a")).markdown
    ),
    "do not lose me"
  );
});

test("a stalled submit unlocks without retrying and never claims an unwritable draft was kept", async t => {
  let writes = 0;
  const { page } = await setup(
    t,
    async route => {
      if (route.request().method() === "PUT") {
        writes++;
        return true;
      }
    },
    { storage: "quota" }
  );
  await open(page, "Post A", "A OLD BODY");
  await page.clock.install();
  await page.fill("#markdown", "only in memory");
  await page.click("#save");
  await page.clock.fastForward(46000);
  await page
    .locator("#status")
    .filter({ hasText: "提交结果未知，本机草稿保存失败" })
    .waitFor({ timeout: 3000 });
  assert.equal(writes, 1);
  assert.ok(await page.isEnabled("#save"));
  assert.equal(await page.inputValue("#markdown"), "only in memory");
});

test("editor formatting is reversible and slash templates select their placeholder", async t => {
  const { page, errors } = await setup(t);
  await page.click("#new");
  const body = page.locator("#markdown");
  assert.equal(await page.getByRole("button", { name: "1. 有序列表" }).count(), 1);
  await body.fill("两行文字\n第二行");
  await body.press("Control+a");
  await page.click('[data-md="quote"]');
  assert.equal(await body.inputValue(), "> 两行文字\n> 第二行");
  await body.press("Control+z");
  assert.equal(await body.inputValue(), "两行文字\n第二行");
  await body.press("Control+a");
  await body.press("Control+b");
  assert.equal(await body.inputValue(), "**两行文字\n第二行**");
  await body.press("Control+b");
  assert.equal(await body.inputValue(), "两行文字\n第二行");
  await body.fill("");
  await body.press("/");
  await body.press("Enter");
  assert.equal(await body.inputValue(), "## 小节标题");
  await page.keyboard.insertText("开篇");
  assert.equal(await body.inputValue(), "## 开篇");
  assert.deepEqual(errors, []);
});

test("two tabs opening the same article before editing receive separate draft slots", async t => {
  const { page, context } = await setup(t);
  const other = await context.newPage();
  await open(page, "Post A", "A OLD BODY");
  await other.goto(origin + "/desk/");
  await open(other, "Post A", "A OLD BODY");
  // The second tab saves first, before an autosave has populated the shared key.
  for (const [tab, body] of [
    [other, "second version"],
    [page, "first version"],
  ]) {
    await tab.fill("#markdown", body);
    await tab.press("#markdown", "Control+s");
  }
  const versions = await page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter(k => k.startsWith("blog-draft:"))
        .map(k => [k, JSON.parse(localStorage.getItem(k))])
    )
  );
  assert.equal(Object.keys(versions).length, 2);
  assert.equal(versions["blog-draft:post-a"].markdown, "first version");
  const alternate = Object.entries(versions).find(([key]) =>
    key.startsWith("blog-draft:new:")
  )[1];
  assert.equal(alternate.markdown, "second version");
  assert.equal(alternate._sha, A1);
  await other.click("#back");
  await other.click("[data-filter=local]");
  assert.equal(await other.locator(".post").count(), 2);
  await other.locator(".post").filter({ hasText: "本机副本" }).click();
  await other.click("#approve");
  await other.waitForFunction(
    () => document.querySelector("#markdown").value === "second version"
  );
  await other.click("#fold-meta");
  await other.click("#discard");
  await other.click("#approve");
  await other.locator("#view-list").waitFor();
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("blog-draft:post-a")).markdown
    ),
    "first version"
  );
});

test("browsers without Web Locks write an isolated draft and never overwrite an existing version", async t => {
  const { page, errors } = await setup(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "locks", { value: undefined });
    localStorage.setItem(
      "blog-draft:post-a",
      JSON.stringify({ _slug: "post-a", markdown: "already saved" })
    );
  });
  await open(page, "Post A", "A OLD BODY");
  await page.fill("#markdown", "my version");
  await page.press("#markdown", "Control+s");
  await page.fill("#markdown", "my final version");
  await page.click("#back");
  const versions = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter(k => k.startsWith("blog-draft:"))
      .map(k => JSON.parse(localStorage.getItem(k)).markdown)
  );
  assert.deepEqual(versions.sort(), ["already saved", "my final version"]);
  assert.deepEqual(errors, []);
});

test("a stale sync response cannot replace a more recent successful edit", async t => {
  let started;
  const syncing = new Promise(resolve => (started = resolve));
  const { page } = await setup(t, async (route, u) => {
    if (u.pathname !== "/api/admin/articles") return;
    if (route.request().method() === "PUT") {
      await json(route, { ok: true, sha: A2, hidden: ["post-a"] });
      return true;
    }
    if (!u.search) {
      started(route);
      return true;
    }
  });
  await page.click("#sync");
  const old = await syncing;
  await open(page, "Post A", "A OLD BODY");
  await page.fill("#title", "Newest title");
  await page.click("#save");
  await page.locator("#view-list").waitFor();
  await json(old, { articles, tags: ["blog"] });
  await page.locator("#sync:enabled").waitFor();
  const latest = page.locator(".post").filter({ hasText: "Newest title" });
  assert.equal(await latest.count(), 1);
  assert.match(await latest.innerText(), /访客隐藏/);
  assert.equal(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("blog-articles-cache-v2")).articles[0]
          .sha
    ),
    A2
  );
});

test("phone article settings distinguish cloud deletion from discarding the local draft", async t => {
  const { page } = await setup(t);
  await open(page, "Post A", "A OLD BODY");
  await page.fill("#markdown", "local changes");
  await page.press("#markdown", "Control+s");
  await page.click("#fold-meta");
  for (const width of [320, 360, 390, 768, 900, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    const issues = await page.evaluate(() => {
      return ["#export-md", "#discard", "#delete", ".visibility"].filter(
        selector => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          return rect.x < 0 || rect.right > innerWidth + 1 || rect.height < 44;
        }
      );
    });
    assert.deepEqual(issues, []);
    if (width < 560)
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector("#discard").getBoundingClientRect().bottom <
            document.querySelector("#delete").getBoundingClientRect().top
        )
      );
  }
});
