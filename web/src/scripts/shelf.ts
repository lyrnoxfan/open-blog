// 浏览器仅记住当前标签页里的篇目标识和进度。标题及目标地址一律取自当前站点的目录。
// 原来只存整篇比例。新版另记正文块序号、块总数和块内比例，不保存正文或小节名。
type Anchor = [index: number, count: number, offset: number];
export type Position = [id: string, fraction: number, anchor?: Anchor];
export type Shelf = {
  marks: string[];
  progress: Position[];
};

const key = "blog-shelf:" + document.documentElement.dataset.edition;

export function readShelf(): Shelf {
  try {
    const { marks, progress } = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    if (Array.isArray(marks) && Array.isArray(progress))
      return {
        marks: [...new Set<string>(marks.filter(id => typeof id === "string"))],
        progress: progress.filter(
          pair =>
            Array.isArray(pair) &&
            typeof pair[0] === "string" &&
            Number.isFinite(pair[1]) &&
            pair[1] > 0 &&
            pair[1] < 1
        ),
      };
  } catch {
    // 私密浏览或损坏的数据不应影响正常阅读。
  }
  return { marks: [], progress: [] };
}

export function writeShelf(shelf: Shelf) {
  try {
    if (shelf.marks.length || shelf.progress.length)
      sessionStorage.setItem(key, JSON.stringify(shelf));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// 只在离开页面时测量一次。段落间隙吸附到下一段开头。
function locate(article: HTMLElement): Anchor | undefined {
  const blocks = article.children;
  for (let i = 0; i < blocks.length; i++) {
    const { top, height, bottom } = blocks[i].getBoundingClientRect();
    if (!height || bottom <= 0) continue;
    if (top <= 32) return [i, blocks.length, Math.max(0, -top / height)];
    break;
  }
}

export function resumeOffset(
  article: HTMLElement,
  [, fraction, anchor]: Position
) {
  if (Array.isArray(anchor)) {
    const [index, count, offset] = anchor;
    if (
      count === article.childElementCount &&
      Number.isInteger(index) &&
      index >= 0 &&
      index < count &&
      Number.isFinite(offset) &&
      offset >= 0 &&
      offset <= 1
    ) {
      const block = article.children[index].getBoundingClientRect();
      if (block.height) return block.top + block.height * offset;
    }
  }
  const { top, height } = article.getBoundingClientRect();
  return top + height * fraction;
}

export function savePosition(
  id: string,
  fraction: number,
  article: HTMLElement
) {
  const shelf = readShelf();
  shelf.progress = shelf.progress.filter(([key]) => key !== id);
  if (fraction > 0 && fraction < 1) {
    const position: Position = [id, fraction];
    const anchor = locate(article);
    if (anchor) position.push(anchor);
    shelf.progress.unshift(position);
  }
  writeShelf(shelf);
}
