import { test } from "node:test";
import assert from "node:assert/strict";
import { stableFontCss } from "../src/utils/fonts/stable-fonts.js";
import { titleFontCss } from "../scripts/gen-hero-subset.mjs";

test("local title subsets skip fixed glyphs and stay independent between builds", async () => {
  const fixed = "unicode-range: U+85e4;";
  assert.equal(await titleFontCss("藤 ABC", fixed), "");
  const main = await titleFontCss("藤诗诗", fixed);
  assert.match(main, /data:font\/woff2;base64,d09GMg/);
  assert.match(main, /unicode-range:U\+8bd7}/);
  const guest = await titleFontCss("藤信", fixed);
  assert.doesNotMatch(guest, /U\+8bd7/);
  assert.match(guest, /U\+4fe1/);
});
test("only our self-hosted decorative fonts use block display", () => {
  const plugin = stableFontCss();
  for (const id of ["/repo/node_modules/@fontsource-variable/noto-serif-sc/wght.css", "/repo/node_modules/.pnpm/@fontsource+caveat@5.3.0/node_modules/@fontsource/caveat/latin-500.css", "/repo/node_modules/@fontsource/oooh-baby/latin-400.css?direct"]) {
    const result=plugin.transform("@font-face {font-display: swap; src:url(font.woff2)}",id);
    assert.match(result.code,/font-display: block/);
    assert.match(result.code,/src:url\(font.woff2\)/);
  }
  assert.equal(plugin.transform("font-display:swap", "/repo/src/private.css"),undefined);
  assert.equal(plugin.transform("font-display:swap", "/repo/node_modules/@fontsource/code/index.css"),undefined);
});
