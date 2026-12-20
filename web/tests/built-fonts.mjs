// Actual built CSS/fonts, synthetic content only; never fetch a production page.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const root = path.join(process.argv[2], "dist");
const cssFiles = fs.readdirSync(path.join(root,"_astro")).filter(p=>p.endsWith(".css"));
const css = cssFiles.map(p=>fs.readFileSync(path.join(root,"_astro",p),"utf8")).join("\n");
const faces = css.match(/@font-face\s*\{[^}]*\}/g).filter(s=>/Noto Serif SC|Caveat|Oooh Baby/.test(s));
assert.ok(faces.length>0);
assert.ok(faces.every(s=>/font-display:\s*block/.test(s)),"built decorative fonts must use block display");
const server = http.createServer((req,res)=>{
  let p = decodeURIComponent(new URL(req.url,"http://localhost").pathname);
  if(p.endsWith("/"))p+="index.html";
  const file=path.join(root,p);
  try {
    let bytes=fs.readFileSync(file);
    if(file.endsWith(".html")) bytes=Buffer.from(bytes.toString().replace(/(<h1\b[^>]*>)[\s\S]*?(<\/h1>)/,"$1字体稳定测试 Typography$2"));
    res.setHeader("Content-Type", ({".html":"text/html",".css":"text/css",".js":"text/javascript",".woff2":"font/woff2",".svg":"image/svg+xml"})[path.extname(file)]||"application/octet-stream");
    res.setHeader("Cache-Control","private, no-store");
    res.end(bytes);
  } catch { res.writeHead(404);res.end("missing"); }
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({args:["--no-sandbox"]});
const results=[];
try {
  for(const delay of [0,700]) {
    const context=await browser.newContext();
    try {
      const page=await context.newPage();
      await page.route("**/*",async route=>{
        if(!route.request().url().startsWith(origin))return route.abort();
        if(delay && route.request().resourceType()==="font")await new Promise(r=>setTimeout(r,delay));
        return route.continue();
      });
      await page.goto(origin+"/posts/public-fixture/",{waitUntil:"domcontentloaded"});
      const cdp=await context.newCDPSession(page);
      await cdp.send("DOM.enable");await cdp.send("CSS.enable");
      const sample=async()=>{
        const doc=await cdp.send("DOM.getDocument");
        const {nodeId}=await cdp.send("DOM.querySelector",{nodeId:doc.root.nodeId,selector:"h1"});
        const {fonts}=await cdp.send("CSS.getPlatformFontsForNode",{nodeId});
        const box=await page.locator("h1").evaluate(e=>({text:e.textContent,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,visibility:getComputedStyle(e).visibility,opacity:getComputedStyle(e).opacity}));
        return {fonts:fonts.map(f=>({family:f.familyName,custom:f.isCustomFont,glyphs:f.glyphCount})).sort((a,b)=>a.family.localeCompare(b.family)),box};
      };
      await page.waitForTimeout(180);
      const early=await sample();
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(80);
      const late=await sample();
      assert.ok(early.box.height>0 && early.box.width>0);
      assert.equal(early.box.visibility,"visible");assert.equal(early.box.opacity,"1");
      // The current block policy may hide glyphs while fonts load and may
      // swap after the browser's block window. Do not assert optional's
      // readable fallback or no-swap behaviour for this policy.
      assert.match(await page.locator("h1").evaluate(e=>getComputedStyle(e).fontFamily), /Noto Serif SC/);
      assert.ok(late.fonts.some(f=>f.custom), "after loading, custom title glyphs must be used");
      results.push({artificialDelayMs:delay,early,late});
    } finally {await context.close();}
  }
  process.stdout.write("Built font stability: "+JSON.stringify(results)+"\n");
} finally {await browser.close();await new Promise(r=>server.close(r));}
