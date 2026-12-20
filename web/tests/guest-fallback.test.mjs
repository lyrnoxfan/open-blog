import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/_middleware.js";
// 访客分站绝不回退到总站同路径：隐藏文章的图片/视频不能靠猜网址拿到。
test("guest missing assets never fall back to main-site media", async () => {
  const requests = [];
  const env = {
    SITE_PASSWORD: "synthetic-pass", SESSION_SECRET: "synthetic-test-secret",
    ASSETS: { fetch: async request => {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/__guest/uploads/1791091892136-shared.png" || path === "/uploads/1791091892136-hidden.png")
        return new Response("img", { headers: { "Content-Type": "image/png" } });
      return new Response("missing", { status: 404 });
    } },
  };
  const login = await onRequest({request:new Request("https://test.invalid/__auth", {method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Sec-Fetch-Site":"same-origin"},body:"password=wrong"}),env,data:{},next:async()=>new Response("next")});
  const cookie = login.headers.get("set-cookie").split(";")[0];
  for (const [path, expected] of [["/uploads/1791091892136-shared.png",200],["/uploads/1791091892136-hidden.png",404],["/missing",404],["/_astro/missing.woff2",404],["/posts/hidden/index.png",404]]) {
    requests.length=0;
    const r=await onRequest({request:new Request("https://test.invalid"+path,{headers:{Cookie:cookie}}),env,data:{},next:async()=>new Response("next")});
    assert.equal(r.status,expected,path);
    assert.deepEqual(requests, ["/__guest"+path], path);
    if (expected === 404) assert.match(r.headers.get("Cache-Control"),/no-store/);
  }
});
