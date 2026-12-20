import { copyFile } from "node:fs/promises";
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
