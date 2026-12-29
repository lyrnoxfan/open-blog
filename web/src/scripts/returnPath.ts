// 同一标签页可能切换身份。不要把主站的搜索词和类目带进访客分站。
const key =
  document.documentElement.dataset.edition === "guest"
    ? "guestBackUrl"
    : "backUrl";
export function rememberList(path: string) {
  try {
    sessionStorage.setItem(key, path);
  } catch {
    // 禁用存储时不影响导航。
  }
}
export function lastList() {
  try {
    const path = sessionStorage.getItem(key);
    if (path) {
      const target = new URL(path, location.origin);
      if (target.origin === location.origin) return target.href;
    }
  } catch {
    // 无效地址与禁用存储都回到首页。
  }
  return "/";
}
