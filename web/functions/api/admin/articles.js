import { validateArticle } from "./_article-validation.js";
import { parseDocument } from "yaml";
import { deleteArticle, writeArticle } from "./_article-write.js";
import { apiError, apiJson, articlePath, authorize, github, githubTreeTexts, resolveBranch, utf8Base64 } from "./_github.js";

// 读写两侧用同一个字节上限：GitHub contents 接口的 file.size 是字节数，
// 只按 JS 字符数比较会让大量中文的文章「能保存、打不开」。
const MAX_ARTICLE_BYTES = 2_000_000;
const utf8ByteLength = value => new TextEncoder().encode(value).length;

export async function onRequestGet(context) {
  const denied = authorize(context);
  if (denied) return denied;
  const url = new URL(context.request.url);
  const slug = url.searchParams.get("slug");
  try {
    const targetBranch = await resolveBranch(context);
    if (slug) {
      const path = articlePath(slug);
      if (!path) return apiError("Invalid article slug");
      let file = await github(context, `/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(targetBranch)}`);
      if (file.type !== "file" || file.size > MAX_ARTICLE_BYTES) return apiError("Invalid article", 422);
      // 超过 1MB 的文件 contents 接口返回空 content：改从 blob 取，避免编辑器载入空文、保存时覆盖原文
      if (file.encoding !== "base64") {
        const blob = await github(context, `/git/blobs/${file.sha}`);
        if (blob.encoding !== "base64") return apiError("Invalid article", 422);
        file = { ...file, content: blob.content };
      }
      return apiJson({ slug: path.slice("src/data/blog/".length, -3), sha: file.sha, content: utf8Base64(file.content) });
    }
    const branch = targetBranch;
    // 只拉文章目录这一层（不递归整个仓库）：媒体文件也在仓库里，整树递归迟早会被 GitHub 截断。
    // 万一这一层也被截断（目录条目极多），宁可报错也不能返回缺文章的列表。
    const tree = await github(context, `/git/trees/${encodeURIComponent(`${targetBranch}:src/data/blog`)}`);
    if (tree.truncated || !Array.isArray(tree.tree)) {
      return apiError("文章目录过大，GitHub 返回的列表不完整，请稍后重试", 502);
    }
    const items = tree.tree
      .filter(item => item.type === "blob" && item.path.endsWith(".md") && !item.path.includes("/"))
      .map(item => ({ ...item, path: `src/data/blog/${item.path}` }));
    // lite=1：APK 同步专用轻量列表，只返回 slug+sha（一次 GitHub 调用），
    // 不需要标题/标签时别用全量接口（全量要对每篇文章再调一次 GitHub 取 frontmatter）
    if (url.searchParams.get("lite")) {
      const articles = items.map(item => ({
        slug: item.path.slice("src/data/blog/".length, -3),
        sha: item.sha,
      }));
      articles.sort((a, b) => b.slug.localeCompare(a.slug, "zh-CN"));
      return apiJson({ articles });
    }
    // 卡片列表需要标题/草稿/发布时间：逐个取 frontmatter（单人后台，量小可接受）
    // 顺带收集全站标签，供写作台标签自动补全用
    const tagSet = new Set();
    const texts = await githubTreeTexts(context, branch, "src/data/blog");
    // GraphQL 拿不到文本时才逐个 REST 兜底；兜底预算 < Workers 免费版 50 次子请求上限，
    // 否则文章一多，一次列表请求会直接 1015 失败。超预算的文章退回 base（只有 slug）。
    let fallbackBudget = 30;
    const articles = await Promise.all(items.map(async item => {
      const slug = item.path.slice("src/data/blog/".length, -3);
      const base = { slug, sha: item.sha, title: slug, draft: false, pubDatetime: "" };
      try {
        let text = texts?.get(item.sha);
        if (typeof text !== "string") {
          if (fallbackBudget <= 0) return base;
          fallbackBudget -= 1;
          const file = await github(context, `/contents/${encodeURIComponent(item.path)}?ref=${encodeURIComponent(branch)}`);
          if (file.type !== "file" || file.size > MAX_ARTICLE_BYTES || file.encoding !== "base64") return base;
          text = utf8Base64(file.content);
        }
        const fm = (text.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || "";
        const doc = parseDocument(fm, { uniqueKeys: true });
        if (doc.errors.length) return base;
        const metadata = doc.toJS({ maxAliasCount: 30 });
        if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return base;
        return {
          ...base,
          title: typeof metadata.title === "string" ? metadata.title : slug,
          draft: metadata.draft === true,
          pubDatetime: typeof metadata.pubDatetime === "string" ? metadata.pubDatetime : "",
          tags: Array.isArray(metadata.tags) ? metadata.tags.filter(tag => typeof tag === "string") : [],
        };
      } catch {
        return base;
      }
    }));
    articles.sort((a, b) => b.slug.localeCompare(a.slug, "zh-CN"));
    // 把每篇文章的 tags 并入全站标签集合
    for (const a of articles) for (const t of a.tags || []) tagSet.add(t);
    const tags = [...tagSet].sort((a, b) => a.localeCompare(b, "zh-CN"));
    return apiJson({ articles, tags });
  } catch (error) {
    return apiError(error.message, error.status === 404 ? 404 : 502);
  }
}

export async function onRequestPut(context) {
  const denied = authorize(context, true);
  if (denied) return denied;
  try {
    const body = await context.request.json().catch(() => null);
    if (!body || typeof body !== "object") return apiError("Invalid JSON body");
    if (body.sha && !/^[0-9a-f]{40}$/.test(String(body.sha))) return apiError("Invalid article or revision");
    const path = articlePath(body.slug);
    if (!path || typeof body.content !== "string" || utf8ByteLength(body.content) > MAX_ARTICLE_BYTES) return apiError("Invalid article");
    try { validateArticle(body.content); } catch (error) { return apiError(error.message); }
    if (body.hidden !== undefined && typeof body.hidden !== "boolean") return apiError("Invalid visibility");
    if (body.from != null && (!articlePath(body.from) || !/^[0-9a-f]{40}$/.test(body.fromSha || "") || body.sha)) {
      return apiError("Invalid rename revision");
    }
    return apiJson(await writeArticle(context, body));
  } catch (error) {
    return apiError(error.message, error.status === 409 || error.status === 422 ? 409 : 502);
  }
}

export async function onRequestDelete(context) {
  const denied = authorize(context, true);
  if (denied) return denied;
  try {
    const body = await context.request.json().catch(() => null);
    if (!body || typeof body !== "object") return apiError("Invalid JSON body");
    const path = articlePath(body.slug);
    if (!path || !/^[0-9a-f]{40}$/.test(body.sha || "")) return apiError("Invalid article or revision");
    return apiJson(await deleteArticle(context, body));
  } catch (error) {
    return apiError(error.message, error.status === 409 || error.status === 422 ? 409 : 502);
  }
}
