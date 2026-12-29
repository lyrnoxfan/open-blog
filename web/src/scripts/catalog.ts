export type Entry = {
  id: string;
  title: string;
  tags: string[];
  date: string;
  path: string;
};

export function catalog(): Entry[] {
  const json = document.getElementById("command-palette")?.dataset.posts;
  return json ? JSON.parse(json) : [];
}

// 所有关键词按字面匹配，保留标题大小写，不将查询写入 HTML。
function highlight(el: HTMLElement, text: string, pattern: RegExp | null) {
  if (!pattern) {
    el.textContent = text;
    return;
  }
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    const mark = document.createElement("mark");
    mark.textContent = match[0];
    el.append(text.slice(start, match.index), mark);
    start = match.index + match[0].length;
  }
  el.append(text.slice(start));
}

// 快速跳转、寻章和书房共用一套按空格分词的规则。带井号的词只查类目。
export function catalogQuery(term: string) {
  const terms = term
    .toLowerCase()
    .replaceAll("＃", "#")
    .split(/\s+/)
    .filter(Boolean);
  const words = terms
    .map(t => t.replace(/^#/, ""))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const pattern =
    words.length && term.length < 1024
      ? new RegExp(
          words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
          "gi"
        )
      : null;

  function matches(item: Entry) {
    const title = item.title.toLowerCase();
    const tags = item.tags.map(t => t.toLowerCase());
    return terms.every(t =>
      t.startsWith("#")
        ? tags.some(tag => tag.includes(t.slice(1)))
        : title.includes(t) || tags.some(tag => tag.includes(t))
    );
  }

  function tags(item: Entry, limit = 3) {
    const rank = (tag: string) =>
      Number(words.some(w => tag.toLowerCase().includes(w)));
    return [...item.tags]
      .sort((a, b) => rank(b) - rank(a))
      .slice(0, limit)
      .map(t => "#" + t)
      .join("   ");
  }

  return {
    active: terms.length > 0,
    matches,
    tags,
    highlight: (el: HTMLElement, text: string) => highlight(el, text, pattern),
  };
}
