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
