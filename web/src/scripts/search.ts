import { rememberList } from "./returnPath";
import { catalog, catalogQuery, type Entry } from "./catalog";

type Section = { title: string; url: string; excerpt: string };
type Match = { url: string; excerpt: string; sub_results: Section[] };
type Result = { data: () => Promise<Match> };
type Pagefind = { search: (query: string) => Promise<{ results: Result[] }> };

async function timed<T>(task: Promise<T>) {
  let timer: number | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(Error("搜索超时")), 6500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// 只允许 Pagefind 的高亮标记。文章中的 HTML 示例、关键词和标题始终当作文本。
function excerpt(text: string) {
  const p = document.createElement("p");
  p.className = "pagefind-ui__result-excerpt";
  for (const part of text.split(/(<mark>.*?<\/mark>)/gs)) {
    if (part.startsWith("<mark>") && part.endsWith("</mark>")) {
      const mark = document.createElement("mark");
      mark.textContent = part.slice(6, -7);
      p.append(mark);
    } else p.append(part);
  }
  return p;
}

function resultItem(
  post: Entry,
  match?: Match,
  query?: ReturnType<typeof catalogQuery>
) {
  const row = document.createElement("li");
  row.className = "pagefind-ui__result";
  const inner = document.createElement("div");
  inner.className = "pagefind-ui__result-inner";
  const link = document.createElement("a");
  link.className = "pagefind-ui__result-link";
  link.href = post.path;
  if (query) query.highlight(link, post.title);
  else link.textContent = post.title;
  const meta = document.createElement("p");
  meta.className = "match-meta";
  const date = document.createElement("time");
  date.dateTime = post.date;
  date.textContent = post.date.replaceAll("-", ".");
  meta.append(date);
  if (post.tags.length) {
    const tags = document.createElement("span");
    if (query) query.highlight(tags, query.tags(post));
    else
      tags.textContent = post.tags
        .slice(0, 3)
        .map(tag => "#" + tag)
        .join("   ");
    meta.append(tags);
  }
  inner.append(link, meta);
  if (match) {
    const sections = match.sub_results?.filter(s => s.url.includes("#")) ?? [];
    const first = match.sub_results?.find(s => !s.url.includes("#"));
    const intro = first?.excerpt || (!sections.length && match.excerpt);
    if (intro) inner.append(excerpt(intro));
    for (const section of sections) {
      const block = document.createElement("div");
      block.className = "pagefind-ui__result-nested";
      const jump = document.createElement("a");
      jump.href = post.path + new URL(section.url, location.origin).hash;
      jump.textContent = section.title;
      block.append(jump, excerpt(section.excerpt));
      inner.append(block);
    }
  }
  row.append(inner);
  return row;
}

export function initSearch(root: HTMLElement) {
  if (root.dataset.ready) return;
  root.dataset.ready = "true";
  const input = root.querySelector("input")!;
  const clear = root.querySelector<HTMLButtonElement>(
    ".pagefind-ui__search-clear"
  )!;
  const list = root.querySelector("ol")!;
  const message = root.querySelector<HTMLElement>("[role=status]")!;
  const more = root.querySelector<HTMLButtonElement>("#search-more")!;
  const retry = root.querySelector<HTMLButtonElement>("#search-retry")!;
  const filters = root.querySelectorAll<HTMLButtonElement>("[data-scope]");
  const posts = catalog();
  const byPath = new Map(posts.map(post => [decodeURI(post.path), post]));
  const params = new URLSearchParams(location.search);
  let scope = params.get("scope") === "catalog" ? "catalog" : "full";
  let generation = 0;
  let attempt = 0;
  let delay: number | undefined;

  function update(immediate = false) {
    const id = ++generation;
    clearTimeout(delay);
    const term = input.value.trim();
    if (term) params.set("q", term);
    else params.delete("q");
    if (term && scope === "catalog") params.set("scope", scope);
    else params.delete("scope");
    const query = params.size ? "?" + params : "";
    history.replaceState(history.state, "", location.pathname + query);
    rememberList((root.dataset.backurl || location.pathname) + query);
    for (const button of filters)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.scope === scope)
      );
    input.placeholder =
      scope === "catalog" ? "标题关键词或 #类目…" : "输入关键词…";
    clear.hidden = !input.value;
    list.replaceChildren();
    more.hidden = retry.hidden = true;
    more.disabled = false;
    message.textContent = "";
    if (!term) return;

    function report(total: number) {
      message.textContent = total
        ? `寻得 ${total} 篇与「${term}」相关${scope === "catalog" ? "的标题或类目" : "的文章"}`
        : `未寻得与「${term}」相关的篇章`;
    }

    function local(failed = false) {
      const query = catalogQuery(term);
      const matches = posts.filter(query.matches);
      report(matches.length);
      if (failed) {
        message.textContent = `全文索引暂不可用，已改查标题和类目，找到 ${matches.length} 篇。`;
        retry.hidden = false;
      }
      list.replaceChildren(
        ...matches.map(post => resultItem(post, undefined, query))
      );
    }

    if (scope === "catalog") return local();
    message.textContent = "正在寻找「" + term + "」…";
    const search = async () => {
      try {
        // 直接使用构建产物，按需加载。重试时绕过浏览器缓存的失败导入。
        const path =
          "/pagefind/pagefind.js" + (attempt ? "?retry=" + attempt : "");
        const { results } = await timed(
          import(/* @vite-ignore */ path).then((api: Pagefind) =>
            api.search(term)
          )
        );
        if (id !== generation) return;
        let offset = 0;
        async function next() {
          more.disabled = true;
          try {
            const batch = results.slice(offset, offset + 8);
            const matches = await timed(
              Promise.all(batch.map(hit => hit.data()))
            );
            if (id !== generation) return;
            const rows = matches.map(match => {
              const post = byPath.get(
                decodeURI(new URL(match.url, location.origin).pathname)
              );
              if (!post) throw Error("索引与当前目录不符");
              return resultItem(post, match);
            });
            list.append(...rows);
            if (offset) rows[0]?.querySelector("a")?.focus();
            offset += batch.length;
            report(results.length);
            more.hidden = offset >= results.length;
            more.textContent = `再看些（还有 ${results.length - offset} 篇）`;
          } catch {
            if (id !== generation) return;
            if (!offset) local(true);
            else more.textContent = "未能载入下一页，点此重试";
          } finally {
            if (id === generation) more.disabled = false;
          }
        }
        more.onclick = next;
        await next();
      } catch {
        if (id === generation) local(true);
      }
    };
    delay = window.setTimeout(search, immediate ? 0 : 180);
  }

  const select = (value: string) => {
    input.value = value;
    input.focus();
    update(true);
  };
  for (const button of filters)
    button.onclick = () => {
      scope = button.dataset.scope!;
      update(true);
    };
  root.querySelector("form")!.onsubmit = event => {
    event.preventDefault();
    update(true);
  };
  input.oninput = event => {
    if (!(event as InputEvent).isComposing) update();
  };
  input.addEventListener("compositionend", () => update());
  root.addEventListener("keydown", event => {
    if (
      event.isComposing ||
      event.keyCode === 229 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (list.contains(target) && event.key === "Escape") {
      event.preventDefault();
      input.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [
      ...list.querySelectorAll<HTMLAnchorElement>(".pagefind-ui__result-link"),
    ];
    const index = links.findIndex(link => link === target);
    if (target !== input && index < 0) return;
    const next =
      event.key === "ArrowDown"
        ? links[index + 1]
        : index === 0
          ? input
          : links[index - 1];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });
  clear.onclick = () => select("");
  retry.onclick = () => {
    attempt++;
    select(input.value);
  };

  // 仅在点开结果时记住关键词，主站与访客分开。
  const recent = document.querySelector<HTMLElement>("#recent-searches");
  if (recent) {
    const key = "blog-search-" + recent.dataset.mode;
    const past = recent.querySelector("ul")!;
    function load(): string[] {
      try {
        const values = JSON.parse(sessionStorage.getItem(key) ?? "[]");
        if (Array.isArray(values))
          return values
            .filter(t => typeof t === "string" && t.length <= 72)
            .slice(0, 5);
      } catch {}
      return [];
    }
    const draw = () => {
      const terms = load();
      recent.hidden = !terms.length;
      past.replaceChildren();
      for (const term of terms) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "past-term";
        button.textContent = term;
        button.onclick = () => select(term);
        item.append(button);
        past.append(item);
      }
    };
    list.addEventListener("click", event => {
      if (!(event.target instanceof Element) || !event.target.closest("a"))
        return;
      const term = params.get("q");
      if (!term || term.length > 72) return;
      try {
        sessionStorage.setItem(
          key,
          JSON.stringify([term, ...load().filter(t => t !== term)].slice(0, 5))
        );
      } catch {}
      draw();
    });
    recent.querySelector("button")!.onclick = () => {
      try {
        sessionStorage.removeItem(key);
      } catch {}
      draw();
      input.focus();
    };
    draw();
  }
  input.value ||= params.get("q") ?? "";
  update(true);
}
