// This runner never builds or renders private posts. It copies code into a
// disposable directory and creates synthetic articles before invoking `build`.
import sharp from "sharp";
import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const repo = fileURLToPath(new URL("..", import.meta.url));
const root = fs.mkdtempSync(
  path.join(os.tmpdir(), "astropages-synthetic-build-")
);
const excluded = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-guest",
  ".astro",
  "public/pagefind",
  "public/uploads",
  "public/audio",
  "public/videos",
  "public/images",
  "src/data/blog",
]);
fs.cpSync(repo, root, {
  recursive: true,
  filter: source => {
    const file = path.relative(repo, source);
    return !excluded.has(file) && !/^public[\\/][^/\\]+\.(png|jpe?g|webp|avif|gif)$/i.test(file);
  },
});
fs.symlinkSync(
  path.join(repo, "node_modules"),
  path.join(root, "node_modules"),
  "dir"
);
fs.mkdirSync(path.join(root, "src/data/blog"), { recursive: true });
const setHidden = hidden => fs.writeFileSync(
  path.join(root, "src/data/guest-hidden.json"), JSON.stringify({ hidden })
);
const post = (title, body, extra = "", tags = "fixture") =>
  `---\ntitle: ${title}\ndescription: Synthetic validation\npubDatetime: 2020-01-01T00:00:43.123Z\ntags: [${tags}]\n${extra}---\n${body}\n`;
for (const [name, content] of Object.entries({
  "public-fixture": post(
    "Public Fixture",
    "Synthetic fixture keyword article.\n\nVisible only in this test.\n\n![first](/fixture-cover.jpg)\n\n![second](/fixture-img03.png)\n\n![tiny](/fixture-img02.png)\n\n" +
      "## Table\n\n| Name | Value |\n| --- | --- |\n| Code | 42 |\n\n## Code\n\n```js\nconst msg = 'hello';\n```\n"
  ),
  "private-fixture": post(
    "Hidden Fixture",
    "Synthetic hidden keyword article.\n\n![hidden media](/hidden-media.jpg)",
    "",
    "fixture, notebook, diary, Notebook, writing"
  ),
  "draft-fixture": post("Draft Fixture", "Synthetic draft.", "draft: true\n"),
  "future-fixture": post(
    "Future Fixture",
    "Synthetic future.",
    "pubDatetime: 2099-01-01T00:00:00.000Z\n"
  ),
}))
  fs.writeFileSync(
    path.join(root, "src/data/blog", `${name}.md`),
    content.replace(
      "pubDatetime: 2020-01-01T00:00:43.123Z\ntags: [fixture]\npubDatetime:",
      "tags: [fixture]\npubDatetime:"
    )
  );
try {
  // 仅使用临时生成的测试媒体，不依赖私人文章的图片或文件名。
  for (const [name, width] of [["fixture-cover.jpg", 1280], ["fixture-img03.png", 960],
    ["fixture-img02.png", 32], ["hidden-media.jpg", 960]]) {
    const height = width * 3 / 4;
    const pixels = Buffer.alloc(width * height * 3);
    for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 37 + (i >> 7)) % 256;
    await sharp(pixels, { raw: { width, height, channels: 3 } })
      .toFile(path.join(root, "public", name));
  }
  const buildOptions = {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      PUBLIC_TWIKOO_URL: "/api/twikoo",
      ASTRO_TELEMETRY_DISABLED: "1",
      pnpm_config_verify_deps_before_run: "false",
    },
  };
  // 无可读文章时，功能页不能被 Pagefind 当成文章。
  setHidden(["private-fixture", "public-fixture"]);
  fs.mkdirSync(path.join(root, "dist"), { recursive: true });
  execFileSync("pnpm", ["exec", "node", "scripts/build-guest.mjs"], buildOptions);
  const guest = path.join(root, "dist", "__guest");
  const page = slug => fs.readFileSync(path.join(guest, slug, "index.html"), "utf8");
  assert.equal(fs.existsSync(path.join(guest, "pagefind")), false);
  assert.equal(fs.existsSync(path.join(guest, "desk")), false);
  assert.match(page(""), /还没有公开的信/);
  assert.doesNotMatch(page(""), /href="\/random\/"|id="(?:app-dock|command-open|site-stats)"/);
  assert.match(page("search"), /暂无可搜索的文章/);
  assert.doesNotMatch(page("search"), /id="pagefind-search"/);
  assert.match(page("random"), /暂无可抽取的信/);
  assert.doesNotMatch(page("random"), /正在抽取/);
  process.stdout.write("PASS empty guest search, navigation and random page\n");
  setHidden(["private-fixture"]);
  execFileSync("pnpm", ["run", "build"], buildOptions);
  assert.ok(fs.existsSync(path.join(guest, "pagefind", "pagefind.js")));
  assert.equal(fs.existsSync(path.join(guest, "desk")), false);
  assert.ok(fs.existsSync(path.join(root, "dist/desk/paper.css")));
  assert.match(page("posts/public-fixture"), /data-endpoint="\/api\/twikoo"/);
  for (const site of [path.join(root, "dist"), guest]) {
    assert.equal(fs.existsSync(path.join(site, "rss.xml")), false);
    const about = fs.readFileSync(path.join(site, "about/index.html"), "utf8");
    assert.doesNotMatch(about, /书斋名刺|已收信笺|rss\.xml|application\/rss\+xml/i);
  }
  // A lone visible post should not link through to a hidden neighbor.
  assert.doesNotMatch(page("posts/public-fixture"), /private-fixture|Hidden Fixture|class="pager"/);
  // Recommendations, recent posts and quick search must all respect guest visibility.
  for (const route of ["", "tags", "search", "posts", "tags/fixture"]) {
    assert.doesNotMatch(page(route), /notebook|private-fixture|Hidden Fixture/i);
    assert.match(page(route), /public-fixture/);
  }
  execFileSync(
    process.execPath,
    [path.join(repo, "tests/built-search.mjs"), root],
    { cwd: repo, stdio: "inherit" }
  );
  execFileSync(
    process.execPath,
    [path.join(repo, "tests/built-hero-fonts.mjs"), root],
    { cwd: repo, stdio: "inherit" }
  );
  execFileSync(
    process.execPath,
    [path.join(repo, "tests/built-fonts.mjs"), root],
    { cwd: repo, stdio: "inherit" }
  );
  execFileSync(
    process.execPath,
    [path.join(repo, "tests/built-comments.mjs"), root],
    { cwd: repo, stdio: "inherit" }
  );
  execFileSync(
    process.execPath,
    [path.join(repo, "tests/built-images.mjs"), root],
    { cwd: repo, stdio: "inherit" }
  );
  fs.writeFileSync(new URL("./.synthetic-build-path", import.meta.url), root);
  process.stdout.write(`Synthetic build retained for browser tests: ${root}\n`);
} catch (error) {
  fs.rmSync(root, { recursive: true, force: true });
  throw error;
}
