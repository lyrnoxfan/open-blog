// Built image variants and guest media isolation, synthetic content only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dist = path.join(process.argv[2], "dist");
const guest = path.join(dist, "__guest");
for (const [label, root] of [["main", dist], ["guest", guest]]) {
  const html = fs.readFileSync(path.join(root, "posts/public-fixture/index.html"), "utf8");
  const pictures = html.match(/<picture>[\s\S]*?<\/picture>/g) || [];
  assert.equal(pictures.length, 2, `${label}: two large local images become <picture>`);
  for (const pic of pictures) {
    assert.match(pic, /<source[^>]+type="image\/avif"[^>]+srcset="[^"]+ \d+w/);
    assert.match(pic, /<source[^>]+type="image\/webp"/);
    assert.match(pic, /sizes="\(min-width: 768px\) 720px, 100vw"/);
    assert.match(pic, /<img[^>]+src="\/vibe-coding-[^"]+"[^>]+width="\d+"[^>]+height="\d+"/);
    for (const [, url] of pic.matchAll(/(\/_img\/[^\s",]+)/g)) {
      const file = path.join(root, decodeURIComponent(url));
      assert.ok(fs.existsSync(file), `${label}: variant file exists ${url}`);
      assert.ok(fs.statSync(file).size > 0);
    }
  }
  // First image stays eager, later ones lazy.
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map(m => m[0]).filter(t => /vibe-coding/.test(t));
  assert.ok(!/loading="lazy"/.test(imgs[0]), `${label}: first image not lazy`);
  assert.ok(imgs.slice(1).every(t => /loading="lazy"/.test(t)), `${label}: later images lazy`);
  // Tiny image is left alone.
  assert.ok(!/<picture>(?:(?!<\/picture>)[\s\S])*vibe-coding-img02/.test(html));
  const variants = fs.readdirSync(path.join(root, "_img"));
  assert.ok(variants.length > 0);
}
// AVIF variant of the cover is smaller than the original JPEG.
const cover = fs.statSync(path.join(process.argv[2], "public/vibe-coding-cover.jpg")).size;
const avifs = fs.readdirSync(path.join(dist, "_img")).filter(f => f.startsWith("vibe-coding-cover.jpg.") && f.endsWith(".avif"));
assert.ok(avifs.length >= 1);
for (const f of avifs) assert.ok(fs.statSync(path.join(dist, "_img", f)).size < cover, f);
// Guest site keeps only media referenced by guest-visible pages; no main-site fallback exists.
assert.ok(fs.existsSync(path.join(guest, "vibe-coding-cover.jpg")), "guest keeps referenced media");
assert.ok(!fs.existsSync(path.join(guest, "1770530621700.jpg")), "guest drops media only referenced by hidden posts");
assert.ok(!fs.readdirSync(path.join(guest, "_img")).some(f => f.startsWith("1770530621700")), "no hidden-post variants in guest");
assert.ok(fs.readdirSync(path.join(dist, "_img")).some(f => f.startsWith("1770530621700")), "main site still optimizes hidden-post media");
process.stdout.write("PASS built images: picture/srcset variants exist; guest media limited to referenced files\n");
