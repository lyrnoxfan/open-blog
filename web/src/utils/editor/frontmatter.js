import { isMap, parseDocument } from "yaml";

function document(header) {
  const doc = parseDocument(header, {
    keepSourceTokens: true,
    uniqueKeys: true,
  });
  if (doc.errors.length || !isMap(doc.contents)) {
    throw new Error("文章 YAML 无法安全编辑，请先修正元数据");
  }
  return doc;
}
export function readFrontmatter(content) {
  const match = content.match(
    /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/
  );
  if (!match) throw new Error("文章 frontmatter 无法识别");
  const doc = document(match[1]);
  return {
    header: match[1],
    data: doc.toJS({ maxAliasCount: 30 }),
    body: match[2],
  };
}
// Only changed fields are replaced. Unknown keys, multiline scalars, comments,
// dates with seconds/timezones, and unchanged aliases keep their YAML nodes.
export function writeFrontmatter(header, changes, body) {
  const doc = document(header || "{}\n");
  if (!header) doc.contents.flow = false;
  for (const [key, value] of Object.entries(changes)) doc.set(key, value);
  return `---\n${doc.toString({ lineWidth: 0 })}---\n${body}`;
}
