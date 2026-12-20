// font-display: block：标题/衬线字在字体到之前先不显示，
// 绝不在首访把备用字体（手机上是系统无衬线）顶上去。
// 慢网超过浏览器约 3 秒的 block 期后仍会先显示备用字再换，
// 这是浏览器底线；首屏另有预加载的 subset（见
// src/styles/fonts-hero-subset.css），正常网不会走到那一步。
// Scope this to our decorative Fontsource imports, not code or private assets.
export function stableFontCss() {
  return {
    name: "stable-fontsource-display",
    enforce: "pre",
    transform(code, id) {
      if (
        !/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?@fontsource(?:-variable)?\/(?:noto-serif-sc|caveat|oooh-baby)\//.test(
          id
        ) ||
        !id.split("?")[0].endsWith(".css")
      )
        return;
      return {
        code: code.replace(/font-display:\s*swap/g, "font-display: block"),
        map: null,
      };
    },
  };
}
