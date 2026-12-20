import { test } from "node:test";
import assert from "node:assert/strict";
import { stableFontCss } from "../src/utils/fonts/stable-fonts.js";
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
