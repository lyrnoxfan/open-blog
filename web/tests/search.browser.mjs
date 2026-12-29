import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const origin = "http://localhost";

async function fixturePage(t, options = {}) {
  const root = fs
    .readFileSync(new URL("./.synthetic-build-path", import.meta.url), "utf8")
    .trim();
  const dist = path.resolve(root, "dist");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    colorScheme: "light",
    reducedMotion: "reduce",
    ...options,
  });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = path.resolve(dist, "." + decodeURIComponent(url.pathname));
    if (
      url.origin !== origin ||
      (file !== dist && !file.startsWith(dist + path.sep))
    )
      return route.abort();
    const asset = url.pathname.endsWith("/")
      ? path.join(file, "index.html")
      : file;
    return fs.existsSync(asset)
      ? route.fulfill({ path: asset })
      : route.fulfill({ status: 404 });
  });

  return page;
}

test("clearing search resets the return URL and IME keys never open a result", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/search/");
  const input = page.locator(".pagefind-ui__search-input");
  for (const clear of ["button", "keyboard"]) {
    await input.fill("fixture");
    await page.waitForURL("**/search/?q=fixture");
    await page.locator(".pagefind-ui__result").first().waitFor();
    if (clear === "button")
      await page.locator(".pagefind-ui__search-clear").click();
    else await input.fill("");
    assert.equal(page.url(), origin + "/search/");
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("backUrl")),
      "/search/"
    );
  }

  await page.click("#command-open");
  const combo = page.getByRole("combobox", { name: "跳转文章或标签" });
  await combo.fill("fixture");
  assert.equal(await page.locator('[role="option"] button').count(), 0);
  assert.match(await page.locator(".command-palette-item mark").first().innerText(), /fixture/i);
  const active = () => combo.getAttribute("aria-activedescendant");
  const first = await active();
  assert.ok(first);
  for (const key of ["ArrowDown", "Enter"])
    await combo.dispatchEvent("keydown", { key, isComposing: true });
  assert.equal(await active(), first);
  assert.ok(await combo.isVisible());
  await combo.press("ArrowDown");
  const second = await active();
  assert.notEqual(second, first);
  await page.locator(`#${first}`).hover();
  assert.equal(await active(), first);
  await combo.press("ArrowDown");
  const selected = page.locator('.command-palette-item[aria-selected="true"]');
  assert.equal(await selected.getAttribute("id"), second);
  assert.equal(await active(), second);
  await combo.press("Enter");
  await page.waitForURL("**/posts/**");
  assert.equal(
    await page.locator("#back-button").getAttribute("href"),
    origin + "/search/"
  );
});

test("responsive navigation, theme and full-text fallback on the journal", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/");
  await page.click("[data-season-value=spring]");
  assert.ok(await page.locator(".site-nav a[href='/archives/']").isVisible());
  assert.ok(await page.locator("#app-dock").isHidden());
  assert.ok(
    await page.locator(".landscape").evaluate(img => img.naturalWidth > 0)
  );
  await page.click("#theme-btn");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.waitForFunction(() => document.querySelector(".landscape").currentSrc.includes("moonlit."));
  assert.ok(await page.locator("#scene-motion").isHidden());
  for (const width of [800, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    assert.equal(await page.locator("#app-dock").isVisible(), width < 800);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    );
    const title = await page.locator(".titleblock:visible").boundingBox();
    const read = await page.locator(".read:visible").boundingBox();
    assert.ok(title.y + title.height < read.y);
    assert.equal(await page.locator(".contents:visible").count(), 1);
    assert.equal(await page.locator("#app-dock [aria-current]").getAttribute("href"), "/");
    assert.equal(await page.locator("#app-dock").evaluate(el => getComputedStyle(el, "::before").content), "none");
  }
  await page.waitForFunction(() => document.querySelector(".landscape").currentSrc.includes("moonlit-mobile."));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.click("#scene-motion");
  await page.reload();
  assert.ok(await page.locator("html[data-still]").count());
  assert.equal(await page.locator(".petal").first().isVisible(), false);
  await page.click("#scene-motion");
  assert.ok(await page.locator(".petal").first().isVisible());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.click("#command-open");
  await page.click("#command-close");
  assert.ok(
    await page
      .locator("#command-open")
      .evaluate(el => document.activeElement === el)
  );
  await page.click("#command-open");
  await page.getByRole("combobox").fill("keyword");
  await page.click("#command-fulltext");
  await page.waitForURL(origin + "/search/?q=keyword");
  await page.locator(".pagefind-ui__result").first().waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
});

test("season album keeps the selected archive when returning from a post", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/");
  await page.click("[data-season-value=winter]");
  await page.locator(".contents:visible a[href*='season=winter']").click();
  const filtered = origin + "/archives/?season=winter";
  await page.waitForURL(filtered);
  await page.waitForSelector('.season.winter[aria-current="true"]');
  assert.equal(await page.locator(".archive-list li:visible").count(), 2);
  assert.ok(await page.locator("#calendar").isHidden());
  await page.locator('.year-strip a[href="#m-2020-01"]').click();
  assert.ok(await page.locator("#m-2020-01:target").isVisible());
  assert.equal(await page.locator(".album a.summer").count(), 0);
  await page.locator(".archive-list li a").first().click();
  await page.waitForURL("**/posts/**");
  assert.equal(await page.locator("#back-button").getAttribute("href"), filtered);
  await page.click("#back-button");
  await page.waitForSelector('.season.winter[aria-current="true"]');
  await page.click(".album .all");
  assert.equal(page.url(), origin + "/archives/");
  assert.equal(await page.locator(".season[aria-current]").count(), 0);
});

test("full-text shortcut preserves a quick search with title matches", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/");
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await input.fill("fixture");
  assert.ok(await page.locator(".command-palette-tags").first().isVisible());
  await input.press("Control+Enter");
  await page.waitForURL(origin + "/search/?q=fixture");
});

test("automatic seasonal scenes and choice of journal layout survive navigation", async t => {
  const page = await fixturePage(t);
  await page.clock.setFixedTime(new Date("2026-12-14T12:00:00Z"));
  await page.goto(origin + "/");
  assert.equal(await page.getAttribute("html","data-season"),"winter");
  for(const id of ["summer","autumn","winter"]){
    await page.click('[data-season-value="'+id+'"]');
    assert.equal(await page.getAttribute(".cover-type:visible", "data-issue"), id);
    assert.equal(await page.getAttribute(".contents:visible", "data-issue"), id);
    await page.waitForFunction(season => document.querySelector(".landscape").currentSrc.includes(season+"-day"),id);
    await page.click("#theme-btn");
    await page.waitForFunction(season => document.querySelector(".landscape").currentSrc.includes(season+"-night"),id);
    await page.click("#theme-btn");
  }
  await page.goto(origin + "/posts/");
  assert.equal(await page.getAttribute("html","data-season-choice"),"winter");
  assert.ok(await page.locator(".journal .postage").first().isVisible());
  await page.click("button[data-layout=list]");
  await page.reload();
  assert.ok(await page.locator(".journal .postage").first().isHidden());
  await page.click("button[data-layout=letters]");
  await page.goto(origin + "/");
  await page.click("[data-season-value=auto]");
  assert.equal(await page.getAttribute("html","data-season-choice"),"auto");
});

test("full-text history records only opened results and can be cleared", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/search/?q=fixture");
  assert.ok(await page.locator("#recent-searches").isHidden());
  await page.locator(".pagefind-ui__result-link").first().click();
  await page.waitForURL("**/posts/**");
  await page.goto(origin + "/search/");
  await page.locator("#recent-searches li button").click();
  await page.waitForURL(origin + "/search/?q=fixture");
  await page.getByRole("button",{name:"清空记录"}).click();
  assert.ok(await page.isHidden("#recent-searches"));
});

test("the calendar lists every visible letter from the same day and excludes drafts", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/");
  await page.click("a[href='/archives/#calendar']");
  const calendar = page.locator(".almanac");
  await calendar.locator(".days button").first().waitFor();
  assert.equal(await calendar.locator(".days button").count(), 1);
  const day = calendar.getByRole("button", {name: /1 月 1 日，2 篇/});
  assert.equal(await day.getAttribute("aria-pressed"), "true");
  assert.equal(await calendar.locator(".turn [aria-disabled=true]").count(), 2);
  assert.deepEqual(
    (await calendar.locator(".letters a").evaluateAll(links => links.map(a => a.pathname))).sort(),
    ["/posts/private-fixture/", "/posts/public-fixture/"]
  );
  await calendar.locator(".letters a[href='/posts/public-fixture/']").click();
  await page.click("#back-button");
  assert.equal(page.url(), origin + "/archives/?day=2020-01-01#calendar");
  assert.equal(await day.getAttribute("aria-pressed"), "true");
  await page.goto(origin + "/?day=2020-01-01#calendar");
  await page.waitForURL(origin + "/archives/?day=2020-01-01#calendar");
  await page.goto(origin + "/__guest/");
  assert.equal(await page.locator(".almanac").count(), 0);
  assert.doesNotMatch(await page.content(), /private-fixture|Hidden Fixture/);
});

test("quick search combines title and tag terms and returns focus on reset", async t => {
  const page = await fixturePage(t);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(origin + "/");
  await page.keyboard.press("Control+k");
  const input = page.locator("#command-palette-input");
  const topic = page.locator('.quick-topics [data-topic="fixture"]');
  const results = page.locator(".command-palette-item");
  await topic.click();
  assert.equal(await input.inputValue(), "#fixture ");
  assert.equal(await results.count(), 2);
  await input.fill("PUBLIC  ＃fixture");
  assert.equal(await results.count(), 1);
  assert.equal(
    await results.locator(".command-palette-item-title").innerText(),
    "Public Fixture"
  );
  assert.equal(
    await results.locator(".command-palette-tags mark").innerText(),
    "fixture"
  );
  await input.fill("#Public");
  assert.equal(await results.count(), 0);
  await page.click("#command-clear");
  assert.equal(await input.inputValue(), "");
  assert.ok(await input.evaluate(el => document.activeElement === el));
  assert.ok(await topic.isVisible());
  await page.setViewportSize({ width: 320, height: 244 });
  await page.waitForSelector("#command-palette.short-view");
  assert.equal(await topic.isVisible(), false);
  assert.ok(
    await page
      .locator("#command-fulltext")
      .evaluate(el => el.getBoundingClientRect().bottom <= innerHeight)
  );
});

test("catalog counts each post once and recovers from an empty filter", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/tags/");
  const items = page.locator(".catalog li:visible");
  const input = page.getByRole("searchbox", { name: "筛选类目" });
  const order = page.getByLabel("类目排序");
  assert.equal(await items.count(), 4);
  assert.equal(await items.first().getAttribute("data-name"), "fixture");
  assert.equal(await page.locator(".catalog .binding:visible").count(), 4);
  await order.selectOption("name");
  assert.equal(await page.locator(".catalog .binding:visible").count(), 0);
  assert.equal(await items.first().getAttribute("data-name"), "diary");
  await input.fill(" ＃NOTE ");
  assert.equal(await items.count(), 1);
  assert.equal(await items.first().getAttribute("data-count"), "1");
  await input.fill("no match");
  assert.equal(await items.count(), 0);
  await page.click("#no-topic button");
  assert.ok(await input.evaluate(el => document.activeElement === el));
  assert.equal(await items.count(), 4);
  await order.selectOption("count");
  assert.equal(await items.first().getAttribute("data-count"), "2");
  await items.first().locator("a").click();
  await page.waitForURL("**/tags/fixture/");
  await page.locator(".page-intro a[href='/tags/']").click();
  await page.waitForURL(origin + "/tags/");
});

test("cover, contents, navigation and full-page reading stay in sync", async t => {
  const page = await fixturePage(t);
  await page.goto(origin + "/");
  await page.click("[data-season-value=autumn]");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getAttribute(".cover-type:visible", "data-issue"), "winter");
  assert.equal(await page.getAttribute(".contents:visible", "data-issue"), "winter");
  const cover = await page.getAttribute(".read:visible", "href");
  assert.notEqual(cover, await page.getAttribute(".entry:visible", "href"));
  await page.click(".read:visible");
  await page.waitForURL(origin + cover);
  assert.ok(await page.isVisible(".reading-art .landscape"));
  await page.click("#rs-focus");
  assert.ok(await page.isHidden(".reading-art"));
  await page.click("#rs-focus");
  await page.click("#back-button");
  assert.equal(await page.getAttribute(".cover-type:visible", "data-issue"), "winter");
  await page.click("[data-step='1']");
  assert.equal(await page.getAttribute(".contents:visible", "data-issue"), "spring");
  await page.click("[data-step='-1']");
  assert.equal(await page.getAttribute(".contents:visible", "data-issue"), "winter");
});

test("horizontal swipes turn the cover in both directions without navigating back", async t => {
  const page = await fixturePage(t, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await page.goto(origin + "/");
  await page.tap("[data-season-value=spring]");
  const session = await page.context().newCDPSession(page);
  const swipe = async (start, end) => {
    const touch = (type, x) => session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x == null ? [] : [{ x, y: 280 }],
    });
    await touch("touchStart", start);
    await touch("touchMove", (start + end) / 2);
    await touch("touchMove", end);
    await touch("touchEnd");
  };
  await swipe(300, 80);
  await page.locator(".cover-type[data-issue=summer]").waitFor();
  await swipe(80, 300);
  await page.locator(".cover-type[data-issue=spring]").waitFor();
  assert.equal(page.url(), origin + "/");
});

test("search discovery shows visible posts and makes room for matches", async t => {
  const page = await fixturePage(t, { viewport: { width: 320, height: 640 } });
  await page.goto(origin + "/search/");
  const links = page.locator("#discovery .recent-link:visible");
  assert.deepEqual(
    (await links.evaluateAll(list => list.map(a => a.pathname))).sort(),
    ["/posts/private-fixture/", "/posts/public-fixture/"]
  );
  const input = page.getByLabel("搜索文章", { exact: true });
  await input.fill("keyword");
  await page.locator(".pagefind-ui__result-link").first().waitFor();
  assert.equal(await links.count(), 0);
  await input.fill("noresults".repeat(8));
  await page.locator(".pagefind-ui__message").filter({ hasText: "未寻得" }).waitFor();
  assert.equal(await links.count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator(".pagefind-ui__search-clear").click();
  await links.first().click();
  await page.waitForURL("**/posts/**");
  await page.click("#back-button");
  await page.waitForURL(origin + "/search/");
});

test("journal titles and postage stay separate on narrow phones", async t => {
  const page = await fixturePage(t, { viewport: { width: 320, height: 640 } });
  await page.goto(origin + "/posts/");
  const row = page.locator(".post-item").first();
  const target = await row.locator(".note a").first().getAttribute("href");
  await row.locator(".note a").first().click();
  await page.waitForURL(origin + target);
  await page.goto(origin + "/posts/");
  const stamp = row.locator(".postage");
  const title = row.locator("h3");
  await row.locator(".summary p").evaluate(el => el.remove());
  const art = await stamp.boundingBox();
  const meta = await row.locator(".note").boundingBox();
  assert.ok(meta.y >= art.y + art.height);
  await title.locator(".read-post span:last-child").evaluate(el => {
    el.textContent = "一封很长的信与一个很长的英文单词" + "journal".repeat(5);
  });
  const bounds = await title.boundingBox();
  assert.ok(bounds.x + bounds.width <= (await stamp.boundingBox()).x);
  await page.click("button[data-layout=list]");
  assert.ok(await stamp.isHidden());
  assert.ok((await title.boundingBox()).width > bounds.width);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("mobile cover switches seasons and the latest directory survives a round trip", async t => {
  const page = await fixturePage(t, { viewport: {width: 320,height: 670} });
  await page.goto(origin + "/");
  await page.click("[data-turn=winter]");
  const latest = page.locator(".contents:visible [data-mode=latest]");
  await latest.click();
  await page.waitForURL(origin + "/?view=latest");
  assert.equal(await latest.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".contents:visible").count(), 1);
  assert.equal(await page.locator(".entry:visible").count(), 2);
  await page.locator(".entry:visible").first().click();
  await page.click("#back-button");
  await page.waitForURL(origin + "/?view=latest");
  await page.locator(".contents[data-issue=latest]").waitFor();
  await page.click("[data-turn=summer]");
  assert.ok(await page.isVisible(".contents[data-issue=summer]"));
  assert.equal(await page.getAttribute("[data-turn=summer]", "aria-pressed"), "true");
  assert.equal(page.url(), origin + "/");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("title and topic search stays within this edition if the index fails, and full text can recover", async t => {
  const page = await fixturePage(t, { viewport: { width: 320, height: 640 } });
  let blocked = true;
  let requests = 0;
  await page.route("**/pagefind/pagefind.js*", route => {
    requests++;
    return blocked ? route.abort() : route.fallback();
  });
  await page.goto(origin + "/search/?q=fixture");
  await page.locator("#search-retry").waitFor({ timeout: 9000 });
  assert.equal(await page.locator(".pagefind-ui__result-link").count(), 2);
  assert.match(
    await page.innerText("[role=search] ~ [role=status]"),
    /标题和类目/
  );
  blocked = false;
  await page.click("#search-retry");
  await page.waitForSelector(".pagefind-ui__result mark", { timeout: 10000 });
  assert.equal(await page.isHidden("#search-retry"), true);
  await page.click('[data-scope="catalog"]');
  assert.equal(await page.locator(".pagefind-ui__result-link").count(), 2);
  const before = requests;
  await page.goto(origin + "/__guest/search/?q=fixture&scope=catalog");
  await page.waitForSelector(".pagefind-ui__result-link");
  assert.equal(await page.locator(".pagefind-ui__result-link").count(), 1);
  assert.equal(
    await page.locator(".pagefind-ui__result-link").getAttribute("href"),
    "/posts/public-fixture/"
  );
  assert.equal(requests, before);
});

test("a slow full text result never replaces a later local search or a cleared input", async t => {
  const page = await fixturePage(t);
  let hold;
  const intercepted = new Promise(resolve => {
    page.route("**/pagefind/pagefind.js*", route => {
      hold = route;
      resolve();
    });
  });
  await page.goto(origin + "/search/?q=fixture");
  await intercepted;
  await page.click('[data-scope="catalog"]');
  const input = page.getByLabel("搜索文章", { exact: true });
  await input.fill("public");
  await hold.fallback();
  await page.waitForTimeout(450);
  assert.equal(await page.locator(".pagefind-ui__result-link").count(), 1);
  await page.click(".pagefind-ui__search-clear");
  assert.equal(page.url(), origin + "/search/");
  assert.equal(await page.locator(".pagefind-ui__result-link").count(), 0);
});

test("a failed cover keeps a painted scene until the connection returns", async t => {
  const page = await fixturePage(t, { viewport: { width: 390, height: 740 } });
  await page.route("**/*.webp", r => r.abort());
  await page.goto(origin + "/");
  const img = page.locator(".landscape").first();
  assert.equal(await img.evaluate(el => el.naturalWidth), 0);
  assert.equal(await img.evaluate(el => getComputedStyle(el).opacity), "0");
  assert.ok(await page.locator(".panorama .lake-sketch").first().isVisible());
  await page.unroute("**/*.webp");
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.waitForFunction(
    () => {
      const image = document.querySelector(".landscape");
      return (
        image.complete &&
        image.naturalWidth > 0 &&
        getComputedStyle(image).opacity === "1"
      );
    },
    null,
    { timeout: 4000 }
  );
  assert.equal(await img.evaluate(el => getComputedStyle(el).opacity), "1");
});

test("catalog search supports tag-only terms, literal highlights and keyboard navigation", async t => {
  const page = await fixturePage(t, { viewport: { width: 320, height: 568 } });
  await page.goto(origin + "/search/");
  await page.click('[data-scope="catalog"]');
  const input = page.locator(".pagefind-ui__search-input");
  const links = page.locator(".pagefind-ui__result-link");
  await input.fill("＃Public");
  assert.equal(await links.count(), 0);
  await input.fill("public ＃FixtURE");
  assert.equal(await links.count(), 1);
  assert.match(await links.locator("mark").first().innerText(), /public/i);
  assert.match(
    await page.locator(".match-meta mark").first().innerText(),
    /fixture/i
  );
  await input.dispatchEvent("keydown", { key: "ArrowDown", isComposing: true });
  assert.ok(await input.evaluate(el => el === document.activeElement));
  await input.press("ArrowDown");
  assert.ok(await links.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await input.evaluate(el => el === document.activeElement));
  await input.fill("[.*+");
  assert.equal(await links.count(), 0);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  );
});
