import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const origin = "http://reading.test";

async function readingPage(t, viewport = { width: 360, height: 740 }) {
  const root = fs
    .readFileSync(new URL("./.synthetic-build-path", import.meta.url), "utf8")
    .trim();
  const dist = path.join(root, "dist");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport,
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const file = path.join(dist, decodeURIComponent(url.pathname));
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file))
      return route.fulfill({ status: 404 });
    return route.fulfill({
      path: file.endsWith(path.sep) ? path.join(file, "index.html") : file,
    });
  });
  await page.addInitScript(() => {
    window.readingWrites = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "blog-reading") window.readingWrites++;
      return set.call(this, key, value);
    };
  });
  await page.goto(origin + "/posts/public-fixture/");
  return page;
}

test("chromium: reading preferences, keyboard tables, code contrast and TOC tracking", async t => {
  const page = await readingPage(t);
  await page.locator(".post-h1").click();
  assert.equal(await page.evaluate(() => window.readingWrites), 0);
  assert.equal(await page.locator("html").getAttribute("aria-pressed"), null);
  await page.click("#rs-toggle");
  await page.click("button[data-reading-size=large]");
  await page.click("button[data-reading-font=serif]");
  assert.equal(await page.evaluate(() => window.readingWrites), 2);
  const lineHeight = selector =>
    page.locator(selector).evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const initialHeight = await lineHeight("#article");
  await page.click("button[data-reading-spacing=loose]");
  await page.waitForFunction(previous => {
    const height = selector => parseFloat(getComputedStyle(document.querySelector(selector)).lineHeight);
    return height("#article") > previous && height("#article") === height(".rs-preview");
  }, initialHeight);
  assert.equal(await lineHeight(".rs-preview"), await lineHeight("#article"));
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "rs-toggle");
  await page.reload();
  assert.equal(
    await page.locator("html").getAttribute("data-reading-size"),
    "large"
  );
  assert.equal(
    await page.locator("html").getAttribute("data-reading-font"),
    "serif"
  );

  assert.equal(
    await page.locator("html").getAttribute("data-reading-spacing"),
    "loose"
  );
  await page.click("#rs-toggle");
  await page.click("#rs-reset");
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage.getItem("blog-reading"))),
    { size: "normal", font: "sans", spacing: "normal", width: "normal", paper: "normal" }
  );
  await page.keyboard.press("Escape");

  const toc = page.getByRole("button", { name: "打开目次" });
  assert.equal(await page.locator(".letter-stamp .winter").count(), 1);
  for (const width of [320, 390, 799, 800, 1024]) {
    await page.setViewportSize({ width, height: 740 });
    assert.equal(await toc.count(), 1);
    const box = await toc.boundingBox();
    assert.ok(box.x >= 0 && box.width >= 44);
    if (width < 800) {
      assert.ok(await toc.evaluate(el => !!el.closest("#app-dock")));
      const bounds = await page.locator("#app-dock").boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
    } else {
      const body = await page.locator("#article").boundingBox();
      assert.ok(box.x + box.width <= body.x);
    }
    await toc.click();
    assert.ok(await page.locator("#toc-mobile-dialog").isVisible());
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 360, height: 740 });
  const table = page.locator("#article .table-scroll").first();
  await table.locator("table").evaluate(el => (el.style.minWidth = "900px"));
  await page.waitForSelector('.table-scroll[role="region"][tabindex="0"]');
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () => document.querySelector(".table-scroll").scrollLeft > 0
  );

  const minimum = await page
    .locator(".astro-code")
    .first()
    .evaluate(pre => {
      const ctx = document.createElement("canvas").getContext("2d");
      function luminance(color) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, v => {
          const n = v / 255;
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      }
      const bg = luminance(getComputedStyle(pre).backgroundColor);
      const colors = [...pre.querySelectorAll("span[style]")].map(el =>
        luminance(getComputedStyle(el).color)
      );
      return colors.length ? (bg + 0.05) / (Math.max(...colors) + 0.05) : 0;
    });
  assert.ok(minimum >= 4.5, `code contrast ${minimum}`);

  // A tucked-away control must not intercept taps on the text below it.
  await page.locator("#app-dock").evaluate(el => (el.dataset.hidden = "true"));
  assert.equal(
    await toc.evaluate(el => getComputedStyle(el).pointerEvents),
    "none"
  );
  await page.locator("#app-dock").evaluate(el => delete el.dataset.hidden);
  assert.equal(
    await toc.evaluate(el => getComputedStyle(el).pointerEvents),
    "auto"
  );

  await page.setViewportSize({ width: 1440, height: 800 });
  // Force overflow even with a short synthetic article.
  await page.addStyleTag({
    content:
      ".post-toc{max-height:72px!important} #article{padding-bottom:100vh}",
  });
  await page
    .locator(".post-toc a")
    .last()
    .evaluate(a => {
      document
        .getElementById(a.dataset.tocLink)
        .scrollIntoView({ behavior: "instant" });
    });
  await page.waitForFunction(() => {
    const panel = document.querySelector(".post-toc");
    const link = [...panel.querySelectorAll("a")].at(-1);
    return (
      link.hasAttribute("aria-current") &&
      link.getBoundingClientRect().bottom <=
        panel.getBoundingClientRect().bottom + 1
    );
  });

  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(origin + "/");
  await page.addStyleTag({ content: "body{min-height:2200px}" });
  const dock = page.locator("#app-dock");
  await page.evaluate(() => window.scrollTo(0, 100));
  await page.waitForSelector('#app-dock[data-hidden="true"]', { state: "attached" });
  // Slow direction changes must not leave the RAF gate permanently closed.
  for (const y of [99, 98, 97, 96, 95, 94]) {
    await page.evaluate(async y => {
      window.scrollTo(0, y);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, y);
  }
  assert.equal(await dock.getAttribute("data-hidden"), null);
});

test("chromium: reading width, paper, focus and article-only progress", async t => {
  const page = await readingPage(t, { width: 1366, height: 768 });
  const article = page.locator("#article");
  const normal = (await article.boundingBox()).width;
  await page.click("#rs-toggle");
  await page.click("button[data-reading-width=narrow]");
  await page.waitForFunction(w => document.querySelector("#article").offsetWidth < w, normal);
  await page.click("button[data-reading-width=wide]");
  await page.waitForFunction(w => document.querySelector("#article").offsetWidth > w, normal);
  await page.click("#rs-night");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.click("button[data-reading-paper=warm]");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await page.reload();
  assert.equal(await page.locator("html").getAttribute("data-reading-paper"), "warm");
  await page.waitForFunction(w => document.querySelector("#article").offsetWidth > w, normal);
  await page.click("#rs-focus");
  assert.ok(await page.locator(".masthead").isHidden());
  assert.ok(await page.locator(".post-toc").isHidden());
  assert.ok(await page.locator("#exit-reading").isVisible());
  await page.click("#rs-toggle");
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#exit-reading").isVisible());
  await page.keyboard.press("Escape");
  assert.ok(await page.locator(".masthead").isVisible());
  assert.ok(await page.locator("#exit-reading").isHidden());
  await article.evaluate(el => {
    el.style.minHeight = "500vh";
    el.scrollIntoView({ block: "end", behavior: "instant" });
  });
  await page.waitForFunction(() =>
    Number(document.querySelector(".btt-ring-fg").style.strokeDashoffset) < 0.001 &&
    document.querySelector("#reading-progress").style.transform === "scaleX(1)"
  );
  assert.ok(await page.evaluate(() => scrollY + innerHeight < document.body.scrollHeight));
  await article.evaluate(el => window.scrollTo({top: window.scrollY + el.getBoundingClientRect().top + el.offsetHeight * .4, behavior:"instant"}));
  const address = page.url();
  await page.goto(new URL("/", address).href);
  await page.goto(address);
  await article.evaluate(el => { el.style.minHeight = "500vh"; });
  const resume = page.locator("#reading-resume");
  assert.match(await resume.innerText(), /40%/);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await resume.click();
  const box = await article.boundingBox();
  assert.ok(Math.abs(-box.y/box.height - .4) < .01);
});

test("chromium: create a local illustrated excerpt only from article text", async t => {
  const page = await readingPage(t, { width: 320, height: 660 });
  const selectText = selector => page.locator(selector).first().evaluate(el => {
    const range = new Range();
    range.selectNodeContents(el);
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(range);
    return el.textContent.trim();
  });
  const pick = page.locator("#pick-excerpt");
  await selectText(".post-h1");
  assert.equal(await pick.isVisible(), false);
  const first = await selectText("#article p");
  await pick.click();
  const field = page.locator("#excerpt-text");
  assert.equal(await field.inputValue(), first);
  assert.equal(await page.getAttribute("[data-art=winter]", "aria-pressed"), "true");
  await page.click("[data-art=summer]");
  await page.waitForSelector("#save-excerpt:enabled");
  await field.fill("字".repeat(97));
  assert.ok(await page.isDisabled("#save-excerpt"));
  await field.fill("  ");
  assert.ok(await page.isDisabled("#save-excerpt"));
  await field.fill("夏日 🪷 <文字>");
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator("dialog[open]").count(), 1);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#save-excerpt"),
  ]);
  const png = fs.readFileSync(await download.path());
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350]);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement.id === "article");
  assert.equal(await field.inputValue(), "");
  assert.equal(await page.locator("#article p").first().innerText(), first);
  await page.click("#open-excerpt");
  assert.equal(await field.inputValue(), "Synthetic validation");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement.id === "open-excerpt");
  await page.click(".jump-comments");
  assert.equal(new URL(page.url()).hash, "#comments-title");
});

test("bookmarks stay in this tab and edition and only link to the active catalog", async t => {
  const page = await readingPage(t, { width: 320, height: 640 });
  const mark = page.locator("#mark-post");
  const open = page.locator("#shelf-open");
  const shelf = page.locator("#reading-shelf");
  const items = shelf.locator("li a");
  await mark.click();
  assert.equal(await mark.getAttribute("aria-pressed"), "true");
  const stored = await page.evaluate(() => sessionStorage.getItem("blog-shelf:main"));
  assert.ok(stored);
  assert.doesNotMatch(stored, /Fixture|fixture|posts|http/);
  assert.equal(await page.evaluate(() => localStorage.getItem("blog-shelf:main")), null);
  await page.goto(origin + "/");
  await open.click();
  assert.equal(await items.count(), 1);
  assert.equal(await items.first().getAttribute("href"), "/posts/public-fixture/");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "shelf-open");
  await page.evaluate(() => sessionStorage.setItem("blog-shelf:guest",
    JSON.stringify({ marks: ["stale-id"], progress: [["unknown", 0.6]] })));
  await page.goto(origin + "/__guest/");
  await open.click();
  assert.equal(await items.count(), 0);
  assert.ok(await shelf.locator(".empty").isVisible());
  await page.goto(origin + "/posts/public-fixture/");
  assert.equal(await mark.getAttribute("aria-pressed"), "true");
  await open.click();
  await shelf.locator(".remove").click();
  assert.equal(await items.count(), 0);
  await page.keyboard.press("Escape");
  assert.equal(await mark.getAttribute("aria-pressed"), "false");
  assert.equal(await page.innerText("#mark-status"), "");
  assert.equal(await page.evaluate(() => sessionStorage.getItem("blog-shelf:main")), null);
});

test("the reading shelf jumps to a saved position without storing article text and clears finished items", async t => {
  const page = await readingPage(t);
  await page.addInitScript(() => {
    document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive") {
        const article = document.querySelector("#article");
        if (article) article.style.minHeight = "500vh";
      }
    });
  });
  await page.reload();
  const article = page.locator("#article");
  await article.evaluate(el => window.scrollTo({
    top: scrollY + el.getBoundingClientRect().top + el.offsetHeight * 0.42,
    behavior: "instant",
  }));
  await page.goto(origin + "/");
  await page.click("#shelf-open");
  const jump = page.locator("#reading-shelf .item");
  assert.match(await jump.innerText(), /42%/);
  await jump.click();
  await page.waitForURL(origin + "/posts/public-fixture/");
  await page.waitForFunction(() => {
    const rect = document.querySelector("#article").getBoundingClientRect();
    return Math.abs(-rect.y / rect.height - .42) < .02;
  });
  await article.evaluate(el => el.scrollIntoView({ block: "end", behavior: "instant" }));
  await page.goto(origin + "/");
  await page.click("#shelf-open");
  await page.click("#reading-shelf [data-list=progress]");
  assert.equal(await jump.count(), 0);
});

test("blocked tab storage leaves reading available and reports unsaved marks", async t => {
  const page = await readingPage(t);
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() { throw new DOMException("Blocked", "SecurityError"); },
    });
  });
  await page.reload();
  await page.click("#mark-post");
  assert.match(await page.innerText("#mark-status"), /未能保存/);
  assert.equal(await page.getAttribute("#mark-post", "aria-pressed"), "false");
  await page.click("#shelf-open");
  assert.ok(await page.locator("#reading-shelf .empty").isVisible());
});

test("the comment loader retries local assets without contacting a public CDN", async t => {
  const page = await readingPage(t);
  const cdns = [];
  let attempts = 0;
  page.on("request", req => {
    if (/jsdelivr\.net|unpkg\.com/.test(req.url())) cdns.push(req.url());
  });
  await page.route("**/vendor/twikoo/**/twikoo.all.min.js", route =>
    ++attempts === 1 ? route.abort() : route.fallback()
  );
  await page.route("**/api/twikoo", route => route.fulfill({ json: { data: [], count: 0, config: {} } }));
  await page.locator("#comments-box").scrollIntoViewIfNeeded();
  await page.locator(".tk-fallback button").click({ timeout: 5000 });
  await page.locator("#comments-box textarea").first().waitFor({ timeout: 10000 });
  assert.equal(attempts, 2);
  assert.deepEqual(cdns, []);
});

test("short phone viewports keep reading controls accessible and tuck the dock away early", async t => {
  const page = await readingPage(t, { width: 320, height: 568 });
  const cover = await page.locator(".reading-art").boundingBox();
  assert.ok(cover.height <= 85);
  assert.ok((await page.locator("#rs-toggle").boundingBox()).height >= 44);
  await page.evaluate(() => window.scrollTo({top: 50, behavior: "instant"}));
  await page.locator("#app-dock[data-hidden]").waitFor({state:"attached", timeout:3000});
  await page.evaluate(() => window.scrollTo({top: 0, behavior: "instant"}));
  await page.locator("#app-dock:not([data-hidden])").waitFor({state:"attached", timeout:3000});
});

test("swiping back through a long article reveals settings and synchronised bookmarks in reach", async t => {
  const page = await readingPage(t, { width: 320, height: 640 });
  await page.locator("#article").evaluate(el => {
    el.replaceChildren(
      ...Array.from({ length: 80 }, (_, i) => {
        const p = document.createElement("p");
        p.textContent = "第" + i + "段。" + "正文".repeat(30);
        return p;
      })
    );
  });
  const anchor = page.locator("#article p").nth(20);
  await anchor.evaluate(el =>
    el.scrollIntoView({ block: "start", behavior: "instant" })
  );
  await page.waitForSelector("#app-dock[data-hidden][data-reading]", {
    state: "attached",
    timeout: 3000,
  });
  await page.evaluate(() => scrollBy({ top: -80, behavior: "instant" }));
  await page.waitForSelector("#app-dock:not([data-hidden])[data-reading]", {
    timeout: 3000,
  });
  const dock = page.locator("#app-dock");
  const bounds = await dock.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  await page.click("#dock-mark");
  assert.equal(await page.getAttribute("#mark-post", "aria-pressed"), "true");
  await page.click("#dock-settings");
  const rect = await page.locator("#rs-panel").boundingBox();
  assert.ok(rect.y >= 0 && rect.y + rect.height < bounds.y);
  const initial = await anchor.boundingBox();
  await page.click('[data-reading-size="large"]');
  const after = await anchor.boundingBox();
  assert.ok(Math.abs(after.y - initial.y) < 35);
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "dock-settings"
  );
  await page.locator('#app-dock [href="#comments-title"]').click();
  await page.waitForURL("**/#comments-title");
  await page.waitForSelector("#app-dock:not([data-reading])", {
    state: "attached",
    timeout: 3000,
  });
});

test("comment startup has a deadline and an abandoned mount cannot replace the retried form", async t => {
  const page = await readingPage(t);
  await page.clock.install();
  await page.evaluate(() => {
    let first = true;
    window.twikoo = {
      async init({ el }) {
        const target = document.querySelector(el);
        if (first) {
          first = false;
          await new Promise(resolve => {
            window.resumeMount = resolve;
          });
          target.textContent = "late";
        } else
          target.innerHTML =
            '<div class="tk-submit"><textarea></textarea></div>';
      },
    };
  });
  await page.locator("#comments-box").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !!window.resumeMount);
  await page.clock.fastForward(13000);
  await page.click(".tk-fallback button", { timeout: 3000 });
  await page.waitForSelector("#comments-box .twikoo-ready textarea", {
    timeout: 3000,
  });
  await page.evaluate(() => window.resumeMount());
  assert.equal(await page.locator("#comments-box textarea").count(), 1);
  assert.ok(await page.isHidden(".mail-wait"));
});

test("a stalled comment script frees its retry button and keeps the loaded stylesheet", async t => {
  const page = await readingPage(t);
  await page.clock.install();
  let stalled;
  let styles = 0;
  page.on("request", req => {
    if (req.url().endsWith("/twikoo.css")) styles++;
  });
  await page.route("**/vendor/twikoo/**/twikoo.all.min.js", route => {
    if (stalled) return route.fallback();
    stalled = route;
  });
  await page.route("**/api/twikoo", route =>
    route.fulfill({
      json: { data: [], count: 0, config: { DISPLAYED_FIELDS: "nick" } },
    })
  );
  await page.locator("#comments-box").scrollIntoViewIfNeeded();
  await page.waitForFunction(
    () =>
      document.querySelector("#twikoo-style")?.sheet &&
      document.querySelector("#twikoo-script")
  );
  await page.clock.fastForward(11000);
  const retry = page.locator(".tk-fallback button");
  await retry.waitFor({ timeout: 5000 });
  await stalled.abort();
  await retry.click();
  await page
    .locator(".twikoo-ready textarea")
    .first()
    .waitFor({ timeout: 8000 });
  assert.equal(styles, 1);
  assert.equal(await page.locator("#twikoo-script").count(), 1);
});

test("shelf filtering stays private, restores a removal in order and fits a short phone", async t => {
  const page = await readingPage(t, { width: 568, height: 320 });
  const ids = await page.evaluate(() => {
    const entries = JSON.parse(
      document.querySelector("#command-palette").dataset.posts
    );
    const marks = entries.map(e => e.id);
    sessionStorage.setItem(
      "blog-shelf:main",
      JSON.stringify({ marks, progress: [] })
    );
    return marks;
  });
  await page.reload();
  await page.click("#shelf-open");
  const shelf = page.locator("#reading-shelf");
  const input = shelf.locator("input");
  await input.fill("public ＃fixture");
  assert.equal(await shelf.locator("li").count(), 1);
  assert.match(await shelf.locator("h3 mark").first().innerText(), /public/i);
  assert.ok(
    await shelf
      .locator(".scroll")
      .evaluate(el => el.clientHeight >= 80 && el.scrollWidth <= el.clientWidth)
  );
  await shelf.locator(".remove").click();
  assert.equal(await shelf.locator("li").count(), 0);
  await shelf.getByRole("button", { name: "撤销" }).click();
  assert.equal(await shelf.locator("li").count(), 1);
  assert.deepEqual(
    await page.evaluate(
      () => JSON.parse(sessionStorage.getItem("blog-shelf:main")).marks
    ),
    ids
  );
  await input.fill("nothing matches");
  assert.ok(await shelf.locator(".empty").isVisible());
  await input.press("Escape");
  assert.equal(await shelf.locator("li").count(), ids.length);
  assert.equal(await input.inputValue(), "");
  assert.equal(await page.evaluate(() => location.search), "");
  assert.doesNotMatch(
    await page.evaluate(() => sessionStorage.getItem("blog-shelf:main")),
    /public|fixture|nothing/i
  );
});

test("resume finds the same paragraph after reflow and clearing its progress survives leaving the page", async t => {
  const page = await readingPage(t);
  const layout = async height =>
    page.evaluate(height => {
      const article = document.getElementById("article");
      const blocks = [height, 200, 2600].map((h, i) => {
        const block = document.createElement("p");
        block.style.height = h + "px";
        block.textContent = "private paragraph " + i;
        return block;
      });
      article.replaceChildren(...blocks);
    }, height);
  await layout(900);
  await page.evaluate(() => document.fonts.ready);
  const block = page.locator("#article > p").nth(1);
  await block.evaluate(el =>
    scrollTo({
      top: scrollY + el.getBoundingClientRect().top + 80,
      behavior: "instant",
    })
  );
  await page.goto(origin + "/");
  const stored = await page.evaluate(() =>
    sessionStorage.getItem("blog-shelf:main")
  );
  assert.doesNotMatch(stored, /private|paragraph|fixture|posts/i);
  const [index, count, ratio] = JSON.parse(stored).progress[0][2];
  assert.equal(index, 1);
  assert.equal(count, 3);
  assert.ok(Math.abs(ratio - 0.4) < 0.02);
  await page.goto(origin + "/posts/public-fixture/");
  await layout(1700);
  await page.evaluate(() => document.fonts.ready);
  await page.click("#reading-resume");
  assert.ok(
    Math.abs(
      (await block.evaluate(el => el.getBoundingClientRect().top)) + 80
    ) < 4
  );
  // Use the control directly so Playwright doesn't move the page back to the header.
  await page.evaluate(() => document.getElementById("shelf-open").click());
  await page.click("#reading-shelf .remove");
  await page.keyboard.press("Escape");
  await page.goto(origin + "/");
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("blog-shelf:main")),
    null
  );
});
