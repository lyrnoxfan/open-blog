// 访客分站构建：GUEST_BUILD=1 再跑一次 astro build（排除隐藏文章），
// 生成独立的 Pagefind 索引，去掉写作台和访客页面没有引用的公共媒体，最后放进 dist/__guest/。
// 中间件按访客 cookie 把请求改写到 /__guest/*，不再回退到总站：
// 只有访客可见页面实际引用到的媒体才会留在分站里，隐藏文章的图片/视频访客拿不到。
import { execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, renameSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const OUT = "dist-guest";
const TARGET = join("dist", "__guest");
const run = cmd => execSync(cmd, { stdio: "inherit", env: { ...process.env, GUEST_BUILD: "1" } });

rmSync(OUT, { recursive: true, force: true });
run("astro build");

// public/pagefind 可能是总站的索引副本：必须删掉重建，否则会泄露隐藏文章
rmSync(join(OUT, "pagefind"), { recursive: true, force: true });
// 写作台只属于总站
rmSync(join(OUT, "desk"), { recursive: true, force: true });

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
// 访客分站全部文本输出（HTML/CSS/JS/XML/JSON/webmanifest）：判断哪些公共媒体被访客页面引用
const TEXT = /\.(?:html?|css|js|mjs|xml|json|webmanifest|txt)$/i;
let hasArticles = false;
const referenced = walk(OUT)
  .filter(f => TEXT.test(f))
  .map(f => {
    const text = readFileSync(f, "utf8");
    if (/\.html?$/i.test(f) && /<main\b[^>]*\sdata-pagefind-body\b/i.test(text)) {
      hasArticles = true;
    }
    return text;
  })
  .join("\n");
const isReferenced = rel => {
  const url = "/" + rel.split(/[\\/]/).join("/");
  return [url, encodeURI(url), url.replace(/ /g, "%20")].some(u => referenced.includes(u));
};
let kept = 0,
  removed = 0;
for (const file of walk("public")) {
  const rel = relative("public", file);
  if (rel.startsWith("pagefind")) continue;
  if (!/\.(?:png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mov|mp3|m4a|ogg|wav|woff2?|pdf)$/i.test(rel)) continue;
  // 分站页面引用到的保留（不再回退总站），没被引用的（可能属于隐藏文章）删掉
  if (isReferenced(rel)) kept++;
  else {
    rmSync(join(OUT, rel), { force: true });
    removed++;
  }
}
process.stdout.write(`guest media: kept ${kept} referenced, removed ${removed} unreferenced\n`);

// 没有正文标记时 Pagefind 会退回全站索引，把 404、寻章等页面当作文章。
if (hasArticles) run(`pagefind --site ${OUT}`);
else process.stdout.write("guest search: no articles, skipping Pagefind\n");

rmSync(TARGET, { recursive: true, force: true });
renameSync(OUT, TARGET);
if (!existsSync(join(TARGET, "index.html"))) throw new Error("guest build missing index.html");
process.stdout.write(`guest site -> ${TARGET}\n`);
