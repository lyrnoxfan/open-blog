// 保留固定字库，只为本次首页可见的标题补字。两次构建各用自己的标题，
// 不改 public/、不共享产物，也不向第三方发送标题或正文。
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import subsetFont from "subset-font";

const require = createRequire(import.meta.url);
const ranges = require("@fontsource-variable/noto-serif-sc/unicode.json");

function contains(range, cp) {
  for (const m of range.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi)) {
    const start = parseInt(m[1], 16);
    if (cp >= start && cp <= (m[2] ? parseInt(m[2], 16) : start)) return true;
  }
  return false;
}

export async function titleFontCss(text, heroCss) {
  const fixed = heroCss.match(/unicode-range:\s*([^;]+)/i)?.[1] ?? "";
  const needed = [...new Set(text)].filter(ch => {
    const cp = ch.codePointAt(0);
    return cp > 255 && !contains(fixed, cp);
  });
  // 限制内联体积；超长标题、未覆盖的字继续使用正常分片回退。
  let css = "";
  const pending = new Set(needed.slice(0, 96));
  for (const { file, chars } of fontShards(pending)) {
    const font = await subsetFont(await readFile(file), chars.join(""), {
      targetFormat: "woff2",
    });
    const points = chars.map(c => `U+${c.codePointAt(0).toString(16)}`);
    css += `@font-face{font-family:"Noto Serif SC Titles";font-weight:200 900;font-display:block;src:url(data:font/woff2;base64,${font.toString("base64")}) format("woff2");unicode-range:${points.join(",")}}`;
  }
  return css;
}

// 标题和分享图共用 Fontsource 的分片映射。每个字符只从一个分片取字。
function* fontShards(pending) {
  for (const [key, range] of Object.entries(ranges)) {
    if (!pending.size) break;
    const shard = /^\[(\d+)\]$/.exec(key)?.[1];
    if (!shard) continue;
    const chars = [...pending].filter(ch => contains(range, ch.codePointAt(0)));
    if (!chars.length) continue;
    const file = require.resolve(
      `@fontsource-variable/noto-serif-sc/files/noto-serif-sc-${shard}-wght-normal.woff2`
    );
    yield { file, chars, shard };
    for (const ch of chars) pending.delete(ch);
  }
}

// Satori 不支持 WOFF2，按用字生成固定字重的本地字体。各分片使用独立
// family 名，避免同一字重下的分片相互覆盖。
export async function socialFonts(text) {
  const fonts = [];
  for (const { file, chars, shard } of fontShards(new Set(text))) {
    const source = await readFile(file);
    for (const weight of [400, 700]) {
      fonts.push({
        name: `Noto Serif SC ${shard}`,
        weight,
        style: "normal",
        data: await subsetFont(source, chars.join(""), {
          targetFormat: "sfnt",
          variationAxes: { wght: weight },
        }),
      });
    }
  }
  return fonts;
}
