// 文章图片懒加载：构建时给 Markdown 渲染出的 <img> 补 loading="lazy" decoding="async"。
// 只改输出 HTML，不改文章原文；已写了 loading 的图片保持原样，首图除外以免拖慢首屏。
// 站内 /public 图片顺便补上 width/height（读真实尺寸），避免图片加载后整页下跳（CLS）。
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  MIN_BYTES,
  OPTIMIZABLE,
  sourceHash,
  variantUrl,
  variantWidths,
} from "./imageVariants.mjs";

type Node = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

const PUBLIC_DIR = path.resolve("public");
// 文章列宽约 720px；手机按整屏宽
const SIZES = "(min-width: 768px) 720px, 100vw";
const sizeCache = new Map<string, { width: number; height: number } | null>();

function localFile(src: string) {
  if (!src.startsWith("/") || src.startsWith("//")) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(src.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return null;
  return { file, rel: path.relative(PUBLIC_DIR, file).split(path.sep).join("/") };
}

async function localSize(src: string) {
  const local = localFile(src);
  if (!local) return null;
  const { file } = local;
  if (sizeCache.has(file)) return sizeCache.get(file)!;
  let size: { width: number; height: number } | null = null;
  try {
    if (existsSync(file)) {
      const { width, height, orientation } = await sharp(file).metadata();
      if (width && height) {
        size =
          orientation && orientation >= 5
            ? { width: height, height: width }
            : { width, height };
      }
    }
  } catch {
    /* 读不到尺寸就不补，保持原样 */
  }
  sizeCache.set(file, size);
  return size;
}

// 站内 JPG/PNG 包成 <picture>：AVIF/WebP 多尺寸 srcset，<img> 仍指向原图作回退。
// 变体文件在构建结束时由 imageVariants 生成。任何一步拿不到信息就保持原样。
function pictureFor(node: Node, size: { width: number; height: number }) {
  const props = node.properties ?? {};
  if (typeof props.src !== "string" || props.srcset != null || props.srcSet != null)
    return null;
  const local = localFile(props.src);
  if (!local || !OPTIMIZABLE.test(local.rel) || !existsSync(local.file)) return null;
  try {
    if (statSync(local.file).size < MIN_BYTES) return null;
    const hash = sourceHash(local.file);
    const widths = variantWidths(size.width);
    const source = (format: string) => ({
      type: "element",
      tagName: "source",
      properties: {
        type: `image/${format}`,
        srcSet: widths
          .map(w => `${variantUrl(local.rel, hash, w, format)} ${w}w`)
          .join(", "),
        sizes: SIZES,
      },
      children: [],
    });
    return {
      type: "element",
      tagName: "picture",
      properties: {},
      children: [source("avif"), source("webp"), node],
    } as Node;
  } catch {
    return null;
  }
}

export default function rehypeLazyImages() {
  return async (tree: Node) => {
    const imgs: Node[] = [];
    const parents = new Map<Node, Node>();
    const walk = (node: Node) => {
      if (node.type === "element" && node.tagName === "img") imgs.push(node);
      node.children?.forEach(child => {
        parents.set(child, node);
        walk(child);
      });
    };
    walk(tree);
    await Promise.all(
      imgs.map(async (node, i) => {
        const props = (node.properties ??= {});
        if (i > 0 && props.loading == null) props.loading = "lazy";
        if (props.decoding == null) props.decoding = "async";
        if (
          props.width == null &&
          props.height == null &&
          typeof props.src === "string"
        ) {
          const size = await localSize(props.src);
          if (size) {
            props.width = size.width;
            props.height = size.height;
          }
        }
        const width = Number(props.width),
          height = Number(props.height);
        const parent = parents.get(node);
        if (
          parent &&
          parent.tagName !== "picture" &&
          Number.isFinite(width) &&
          width > 0 &&
          Number.isFinite(height)
        ) {
          const size = await localSize(String(props.src));
          const picture = size && pictureFor(node, size);
          if (picture && parent.children) {
            const idx = parent.children.indexOf(node);
            if (idx >= 0) parent.children[idx] = picture;
          }
        }
      })
    );
  };
}
