// Twikoo 评论的同源代理：评论后端（twikoo.example.com，Cloudflare Worker）只接受带
// X-Twikoo-Proxy-Secret 的请求，浏览器不再直连后端，必须先通过本站会话校验。
// - 总站会话（data.authenticated）：所有 Twikoo 事件原样转发（含管理面板登录/管理）。
// - 访客会话（data.guest）：只允许读写评论的少数事件，且 url 必须是访客分站真实存在的页面，
//   隐藏文章的评论、最近评论、管理接口一律拒绝。
// - 未登录：中间件直接给登录页 / 401，到不了这里；这里再兜底检查一次。
// 被封禁的 IP 在中间件里就会拿到 403（所有 /api/* 都查封禁名单）。

const UPSTREAM = "https://twikoo.example.com";
const MAX_BODY = 8 * 1024 * 1024; // 评论贴图（UPLOAD_IMAGE）是 base64，放宽到 8 MB

const GUEST_EVENTS = new Set([
  "GET_FUNC_VERSION",
  "GET_CONFIG",
  "COMMENT_GET",
  "COMMENT_SUBMIT",
  "COMMENT_LIKE",
  "COMMENT_DELETE_FOR_USER",
  "COUNTER_GET",
  "GET_COMMENTS_COUNT",
  "UPLOAD_IMAGE",
  // 2.0 新增：QQ 昵称查询、Cap 验证码挑战/兑换（Cap 未配置时服务端直接放行）
  "GET_QQ_NICK",
  "CAP_CHALLENGE",
  "CAP_REDEEM",
]);
// 访客请求里需要校验 url 的事件
const GUEST_URL_EVENTS = new Set(["COMMENT_GET", "COMMENT_SUBMIT", "COUNTER_GET"]);

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json;charset=UTF-8",
      "Cache-Control": "private, no-store",
    },
  });
}

// 访客能看到某篇文章 ⇔ 访客分站构建里有这个页面（/__guest/<path>/index.html）
async function guestCanSee(env, origin, path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return false;
  if (path.length > 512 || path.includes("\\")) return false;
  let normalized;
  try {
    normalized = new URL(path, origin).pathname;
  } catch {
    return false;
  }
  // 拒绝 ../、查询串等任何会被规范化改写的写法
  if (normalized !== path) return false;
  const clean = path.replace(/\/+$/, "");
  if (!clean.startsWith("/posts/")) return false;
  const res = await env.ASSETS.fetch(new Request(new URL(`/__guest${clean}/`, origin)));
  const ok = res.status === 200 && /^text\/html/i.test(res.headers.get("Content-Type") || "");
  // 释放响应体
  try { await res.body?.cancel(); } catch {}
  return ok;
}

export async function onRequest({ request, env, data }) {
  const isMain = data.authenticated === true;
  const isGuest = !isMain && data.guest === true;
  if (!isMain && !isGuest) return json({ code: 401, message: "Unauthorized" }, 401);

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "POST", "Cache-Control": "no-store" },
    });
  }

  // 只接受本站页面发起的请求
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if ((origin && origin !== url.origin) || (fetchSite && fetchSite !== "same-origin")) {
    return json({ code: 403, message: "Forbidden" }, 403);
  }

  const secret = env.TWIKOO_PROXY_SECRET;
  if (!secret) return json({ code: 503, message: "Comments are not configured." }, 503);

  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY) return json({ code: 413, message: "Payload Too Large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ code: 413, message: "Payload Too Large" }, 413);

  let event;
  try {
    event = JSON.parse(raw || "{}");
  } catch {
    return json({ code: 400, message: "Bad Request" }, 400);
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return json({ code: 400, message: "Bad Request" }, 400);
  }

  let guestArticle;
  if (isGuest) {
    const name = event.event;
    if (!GUEST_EVENTS.has(name)) return json({ code: 403, message: "Forbidden" }, 403);
    if (GUEST_URL_EVENTS.has(name) && !(await guestCanSee(env, url.origin, event.url))) {
      return json({ code: 403, message: "Forbidden" }, 403);
    }
    if (name === "COMMENT_LIKE" || name === "COMMENT_DELETE_FOR_USER") {
      if (typeof event.id !== "string" || !event.id || event.id.length > 128) return json({ code: 403, message: "Forbidden" }, 403);
      try {
        // Internal event is not in the guest whitelist. Never trust event.url.
        const lookup = await forward(env, secret, request, JSON.stringify({ event: "COMMENT_GET_OWNER", id: event.id }));
        if (!lookup.ok) throw new Error("Ownership lookup failed");
        const owner = await lookup.json();
        if (owner.code !== 0 || !(await guestCanSee(env, url.origin, owner.url))) return json({ code: 403, message: "Forbidden" }, 403);
        guestArticle = owner.url;
      } catch {
        // Older Workers without this internal event also fail closed.
        return json({ code: 503, message: "Comment ownership is unavailable." }, 503);
      }
    }
    if (name === "GET_COMMENTS_COUNT") {
      const urls = Array.isArray(event.urls) ? event.urls : [];
      if (urls.length === 0 || urls.length > 50) return json({ code: 403, message: "Forbidden" }, 403);
      for (const u of urls) {
        if (!(await guestCanSee(env, url.origin, u))) return json({ code: 403, message: "Forbidden" }, 403);
      }
    }
  }

  let upstream;
  try {
    upstream = await forward(env, secret, request, raw, guestArticle);
  } catch {
    return json({ code: 502, message: "Bad Gateway" }, 502);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") || "application/json;charset=UTF-8",
      "Cache-Control": "private, no-store",
    },
  });
}

async function forward(env, secret, request, body, guestArticle) {
  // Rebuild headers, never forward browser-supplied internal role/ownership headers.
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Twikoo-Proxy-Secret": secret,
    "X-Twikoo-Client-IP": request.headers.get("CF-Connecting-IP") || "",
  });
  if (guestArticle) headers.set("X-Twikoo-Guest-Article", guestArticle);
  const ua = request.headers.get("User-Agent");
  if (ua) headers.set("User-Agent", ua);
  const upstreamRequest = new Request(env.TWIKOO_UPSTREAM || UPSTREAM, { method: "POST", headers, body });
  return env.TWIKOO && typeof env.TWIKOO.fetch === "function"
    ? env.TWIKOO.fetch(upstreamRequest) : fetch(upstreamRequest);
}
