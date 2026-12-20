import { articlePath } from "./_github.js";

// Existing malformed lists must never become empty lists on a write path.
export function parseHiddenList(text) {
  const data = JSON.parse(text);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !Array.isArray(data.hidden) ||
    data.hidden.some(
      slug =>
        typeof slug !== "string" ||
        articlePath(slug) !== `src/data/blog/${slug}.md`
    )
  ) {
    throw new Error("隐藏名单格式异常，未提交");
  }
  return data.hidden;
}
