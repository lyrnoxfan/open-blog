// 浏览器仅记住当前标签页里的篇目标识和进度。标题及目标地址一律取自当前站点的目录。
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

export type Shelf = {
  marks: string[];
  progress: [string, number][];
};

const key = "blog-shelf:" + document.documentElement.dataset.edition;

export function readShelf(): Shelf {
  try {
    const { marks, progress } = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    if (Array.isArray(marks) && Array.isArray(progress))
      return {
        marks: marks.filter(id => typeof id === "string"),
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

export function savePosition(id: string, fraction: number) {
  const shelf = readShelf();
  shelf.progress = shelf.progress.filter(([key]) => key !== id);
  if (fraction > 0 && fraction < 1) shelf.progress.unshift([id, fraction]);
  writeShelf(shelf);
}
