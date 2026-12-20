// 文章图片响应式变体：构建时为 public/ 下的 JPG/PNG 生成 AVIF + WebP 多尺寸版本。
// - rehype 阶段（rehypeLazyImages）只计算变体网址并输出 <picture>/srcset，不写文件；
// - 构建结束（astro:build:done）扫描输出 HTML 里引用的 /_img/* 网址，按网址本身确定性地生成文件。
//   这样即使内容渲染结果来自 Astro 缓存，文件也不会缺。
// 网址格式：/_img/<public 内相对路径>.<源文件内容哈希 8 位>.<宽度>.<avif|webp>
// 原图不改动、仍可直接访问（不支持 <picture> 的浏览器回退）。
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const VARIANT_WIDTHS = [480, 960, 1600];
export const MIN_BYTES = 40 * 1024; // 太小的图转码收益不大，保持原样
export const OPTIMIZABLE = /\.(?:jpe?g|png)$/i;
const VARIANT_URL = /\/_img\/([^"'\s<>]+?)\.([0-9a-f]{8})\.(\d+)\.(avif|webp)(?=[\s"'<>,]|$)/g;
const CACHE_DIR = path.resolve("node_modules/.cache/astropages-img");

const hashCache = new Map();
export function sourceHash(file) {
  const st = statSync(file);
  const key = `${file}:${st.size}:${st.mtimeMs}`;
  if (!hashCache.has(key))
    hashCache.set(
      key,
      createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 8)
    );
  return hashCache.get(key);
}

export function variantWidths(width) {
  const out = VARIANT_WIDTHS.filter(w => w < width);
  const top = Math.min(width, VARIANT_WIDTHS.at(-1));
  if (!out.includes(top)) out.push(top);
  return out;
}

export function variantUrl(rel, hash, width, format) {
  const encoded = rel.split("/").map(encodeURIComponent).join("/");
  return `/_img/${encoded}.${hash}.${width}.${format}`;
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

async function encode(source, width, format, target) {
  let img = sharp(source, { failOn: "none" }).rotate().resize({ width, withoutEnlargement: true });
  img = format === "avif" ? img.avif({ quality: 55, effort: 3 }) : img.webp({ quality: 78, effort: 4 });
  const buf = await img.toBuffer();
  mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  writeFileSync(tmp, buf);
  renameSync(tmp, target);
}

export async function emitImageVariants(outDir, publicDir = path.resolve("public"), log = console) {
  const wanted = new Map();
  for (const file of walk(outDir)) {
    if (!/\.(?:html|xml)$/i.test(file)) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(VARIANT_URL)) {
      const urlPath = m[0];
      if (wanted.has(urlPath)) continue;
      let rel;
      try {
        rel = decodeURIComponent(m[1]);
      } catch {
        continue;
      }
      const source = path.join(publicDir, rel);
      if (!source.startsWith(publicDir + path.sep) || !OPTIMIZABLE.test(rel)) continue;
      wanted.set(urlPath, { source, width: Number(m[3]), format: m[4] });
    }
  }
  const jobs = [...wanted.entries()];
  let generated = 0;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [urlPath, { source, width, format }] = job;
      const relOut = decodeURIComponent(urlPath.slice(1));
      const cached = path.join(CACHE_DIR, relOut);
      const target = path.join(outDir, relOut);
      if (!existsSync(source)) throw new Error(`image variant source missing: ${source}`);
      if (!existsSync(cached)) {
        await encode(source, width, format, cached);
        generated++;
      }
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(cached, target);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  log.info?.(`image variants: ${wanted.size} referenced, ${generated} newly encoded`);
}

export function imageVariantsIntegration() {
  return {
    name: "astropages-image-variants",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        await emitImageVariants(fileURLToPath(dir), path.resolve("public"), logger);
      },
    },
  };
}
