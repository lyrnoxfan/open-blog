import tokens from "@/styles/tokens.css?raw";
import { sceneThumbnail } from "@/utils/landscapes";
import { seasons } from "@/utils/seasons";

// 写作台是独立的静态 HTML，共用前台的纸色和缩略图。访客构建移除整个目录。
export async function GET() {
  const art = await Promise.all(
    seasons.map(async ({ id }) => {
      const { day, night } = await sceneThumbnail(id);
      return `html[data-season="${id}"] { --scene: ${day} }
html[data-season="${id}"][data-theme="dark"] { --scene: ${night} }`;
    })
  );
  const editor = `html[data-season] {
    --text: var(--ink);
    --card: var(--surface);
    --muted2: var(--ink-soft);
    --muted: var(--ink-faint);
    --line: var(--rule);
    --line-strong: var(--rule-strong);
    --blue: var(--wisteria);
    --blue-deep: var(--wisteria-deep);
    --highlight: var(--wisteria-soft);
    --mist: var(--wisteria-mist);
    --pink: var(--seal);
    --glass: var(--paper-deep);
  }`;
  return new Response([tokens, editor, ...art].join("\n"), {
    headers: { "Content-Type": "text/css; charset=utf-8" },
  });
}
