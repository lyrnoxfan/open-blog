// 重新生成首屏衬线 subset：node scripts/gen-hero-subset.mjs
// 从 Google Fonts 的 css2?text= 接口取只含下列文字的 woff2，
// 写到 public/fonts/noto-serif-sc-hero-{400,600,700}.woff2，
// 并打印 unicode-range，手动同步到 src/styles/fonts-hero-subset.css。
// 发新文章、改首屏文案后跑一次；改了文字要同步改下面 TEXT 里的标题部分。
import { writeFileSync} from "node:fs";

const TEXT =
"藤花半架，闲笔数行。My Blog藤笺爱置顶新笺卷首新近近作书目览全部文集展卷随手抽一封所寻之页已不在此" +
"你好，世界Markdown 写作速查用手机 App 离线写作" +
"·—0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

const UA =
"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

for (const weight of [400, 600, 700]) {
const css = await (
await fetch(
`https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@${weight}&text=${encodeURIComponent(TEXT)}`,
{ headers: { "User-Agent": UA}}
)
).text();
const url = css.match(/url\((https:\/\/[^)]+)\)/)?.[1];
const range = css.match(/unicode-range: ([^;]+);/)?.[1];
if (!url) throw new Error(`weight ${weight}: no font url in css:\n${css}`);
const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
writeFileSync(
new URL(`../public/fonts/noto-serif-sc-hero-${weight}.woff2`, import.meta.url),
buf
);
process.stdout.write(`${weight} ${buf.length} bytes\n`);
process.stdout.write(`unicode-range: ${range}\n`);
}
