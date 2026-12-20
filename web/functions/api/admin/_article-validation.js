import { isMap, parseDocument } from "yaml";
import { articleSchema } from "../../../src/utils/article-schema.js";

export function validateArticle(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error("Article must contain frontmatter");
  const doc = parseDocument(match[1], {
    uniqueKeys: true,
    customTags: ["timestamp"],
  });
  if (doc.errors.length || !isMap(doc.contents))
    throw new Error("文章 YAML 格式无效或有重复字段");
  const result = articleSchema().safeParse(doc.toJS({ maxAliasCount: 30 }));
  if (!result.success)
    throw new Error(
      `文章元数据无效：${result.error.issues.map(i => i.path.join(".")).join(", ")}`
    );
  // Validation only: never serialize/rewrite the user's source or unknown keys.
}
