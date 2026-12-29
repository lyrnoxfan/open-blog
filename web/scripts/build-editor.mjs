import { copyFile, readFile, readdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";
await build({
  entryPoints: ["src/utils/editor/frontmatter.js"],
  outfile: "public/vendor/editor/frontmatter.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  legalComments: "eof",
});

await copyFile(
  "node_modules/yaml/LICENSE",
  "public/vendor/editor/YAML-LICENSE"
);

const { metafile } = await build({
  entryPoints: ["src/utils/editor/preview.js"],
  outfile: "public/vendor/editor/preview.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  legalComments: "eof",
  metafile: true,
});

// 只收录实际打包进预览脚本的依赖，合并相同的许可声明。
const packages = new Set(
  Object.keys(metafile.inputs)
    .map(
      file => file.match(/^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
    )
    .filter(Boolean)
);
const licenses = new Map();
for (const dir of [...packages].sort()) {
  const file = (await readdir(dir)).find(entry =>
    /^license(\.md|\.txt)?$/i.test(entry)
  );
  if (!file) throw new Error("Missing license for " + dir);
  const license = (await readFile(dir + "/" + file, "utf8"))
    .trim()
    .replaceAll("\r\n", "\n");
  if (!licenses.has(license)) licenses.set(license, []);
  licenses.get(license).push(dir.split("node_modules/").at(-1));
}
await writeFile(
  "public/vendor/editor/PREVIEW-LICENSES",
  [...licenses]
    .map(
      ([license, names]) => names.sort().join(", ") + "\n\n" + license + "\n"
    )
    .join("\n")
);
