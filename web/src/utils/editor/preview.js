import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";

// 与 Astro 文章使用同一套 Markdown / GFM 语法。不执行原文里的 HTML。
const options = {
  extensions: [gfm()],
  htmlExtensions: [gfmHtml({ label: "脚注", backLabel: "回到正文" })],
  allowDangerousHtml: false,
  allowDangerousProtocol: false,
};

// 仅在窄屏或内容过宽时为表格和代码块增加键盘滚动入口。
const scrollRegions = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
    else target.removeAttribute("tabindex");
  }
});

export function renderMarkdown(target, source) {
  const template = document.createElement("template");
  template.innerHTML = micromark(source, options);
  const body = template.content;

  // 只识别上传工具输出的独立视频行，按属性重建，代码示例保持原样。
  for (const p of body.querySelectorAll("p")) {
    if (p.childElementCount) continue;
    const video = p.textContent
      .trim()
      .match(
        /^<video\s+[^>]*?\bsrc="((?:https?:\/\/|\/(?!\/))[^"\s]+)"[^>]*>\s*<\/video>$/i
      );
    if (!video) continue;
    const player = document.createElement("video");
    player.src = video[1];
    player.controls = true;
    player.preload = "metadata";
    player.playsInline = true;
    p.replaceWith(player);
  }

  for (const link of body.querySelectorAll("a")) {
    const href = link.getAttribute("href");
    if (!href) link.removeAttribute("href");
    else if (!href.startsWith("#")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  for (const img of body.querySelectorAll("img")) {
    if (!img.getAttribute("src")) img.replaceWith(img.alt);
    else img.loading = "lazy";
  }
  for (const table of body.querySelectorAll("table")) {
    const wrap = document.createElement("div");
    wrap.className = "preview-table";
    table.replaceWith(wrap);
    wrap.append(table);
  }
  for (const task of body.querySelectorAll('input[type="checkbox"]')) {
    task.setAttribute(
      "aria-label",
      task.closest("li")?.textContent.trim() || "待办"
    );
  }
  scrollRegions.disconnect();
  target.replaceChildren(body);
  for (const el of target.querySelectorAll(".preview-table, pre"))
    scrollRegions.observe(el);
}
