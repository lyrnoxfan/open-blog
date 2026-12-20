// This runner never builds or renders private posts. It copies code into a
// disposable directory and creates synthetic articles before invoking `build`.
import fs from "node:fs";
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
  "src/data/blog",
]);
fs.cpSync(repo, root, {
  recursive: true,
  filter: source => !excluded.has(path.relative(repo, source)),
});
fs.symlinkSync(
  path.join(repo, "node_modules"),
  path.join(root, "node_modules"),
  "dir"
);
fs.mkdirSync(path.join(root, "src/data/blog"), { recursive: true });
fs.writeFileSync(
  path.join(root, "src/data/guest-hidden.json"),
  JSON.stringify({ hidden: ["private-fixture"] })
);
const post = (title, body, extra = "") =>
  `---\ntitle: ${title}\ndescription: Synthetic validation\npubDatetime: 2020-01-01T00:00:43.123Z\ntags: [fixture]\n${extra}---\n${body}\n`;
for (const [name, content] of Object.entries({
  "public-fixture": post(
    "Public Fixture",
    "Synthetic fixture keyword article.\n\nVisible only in this test.\n\n![first](/vibe-coding-cover.jpg)\n\n![second](/vibe-coding-img03.png)\n\n![tiny](/vibe-coding-img02.png)"
  ),
  "private-fixture": post(
    "Hidden Fixture",
    "Synthetic hidden keyword article.\n\n![hidden media](/1770530621700.jpg)"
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
  execFileSync("pnpm", ["run", "build"], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: "1",
      pnpm_config_verify_deps_before_run: "false",
    },
  });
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
