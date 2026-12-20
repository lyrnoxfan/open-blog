import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readFrontmatter,
  writeFrontmatter,
} from "../src/utils/editor/frontmatter.js";

test("YAML multiline, timestamps, unknown metadata and comments survive unchanged round trip", () => {
  const source = `---\n# preserved\ntitle: Test\ndescription: >-\n  First line\n  second line\npubDatetime: 2020-01-01T00:00:43.123+00:00\ndraft: false\ntags:\n  - "a,b"\ncustom: {a: 1}\n---\n\nbody`;
  const parsed = readFrontmatter(source);
  assert.equal(parsed.data.description, "First line second line");
  const round = writeFrontmatter(
    parsed.header,
    { title: "Changed" },
    parsed.body
  );
  const actual = readFrontmatter(round);
  assert.equal(actual.data.description, parsed.data.description);
  assert.equal(actual.data.draft, false);
  assert.equal(actual.data.pubDatetime, parsed.data.pubDatetime);
  assert.deepEqual(actual.data.custom, { a: 1 });
  assert.ok(round.includes("# preserved"));
  assert.ok(round.includes("description: >-"));
  assert.equal(actual.body, parsed.body);
});
test("new YAML emits block mapping and an unquoted date for Astro", () => {
  const content = writeFrontmatter(
    "",
    {
      title: "Title",
      description: "",
      tags: ["a"],
      pubDatetime: "2020-01-01T00:00:43.123Z",
      draft: false,
    },
    "body"
  );
  assert.match(content, /\npubDatetime: 2020-01-01T00:00:43.123Z\n/);
  assert.match(content, /\ntitle: Title\n/);
  assert.equal(readFrontmatter(content).data.draft, false);
});
test("malformed or duplicate YAML is rejected without a lossy fallback", () => {
  assert.throws(() => readFrontmatter("---\ntitle: [\n---\nbody"));
  assert.throws(() => readFrontmatter("---\ntitle: a\ntitle: b\n---\nbody"));
});
