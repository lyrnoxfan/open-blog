import { loginPage, logoutPage } from "./_gate.js";

const COOKIE_NAME = "__Host-blog_session";
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function secretBytes(secret) {
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Uint8Array.from(secret.match(/.{2}/g).map(v => Number.parseInt(v, 16)));
  }
  return encoder.encode(secret);
}

// 每个 isolate 里 secret 固定，importKey 的产物可以复用，别每个静态资源请求都重新 import。
const hmacKeyCache = new Map();
function hmacKey(secret) {
  let key = hmacKeyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      secretBytes(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
    hmacKeyCache.set(secret, key);
  }
  return key;
}

// 口令指纹：签名内容带上 SITE_PASSWORD 的 SHA-256 前 8 字节，
// 改口令后已签发的总站/访客会话全部自动失效（无需更换 SESSION_SECRET）。
const fingerprintCache = new Map();
async function passwordFingerprint(password) {
  const cached = fingerprintCache.get(password);
  if (cached) return cached;
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(`blog-session-pw:${password}`))
  );
  const fingerprint = toBase64Url(digest.slice(0, 8));
  fingerprintCache.set(password, fingerprint);
  return fingerprint;
}

async function createSession(expires, secret, fp) {
  const payload = `v1:${expires}:${fp}`;
  const key = await hmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(payload))
  );
  return `${expires}.${toBase64Url(sig)}`;
}

async function validSession(token, secret, fp) {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;

  const expires = Number(token.slice(0, dot));
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  try {
    const key = await hmacKey(secret);
    return await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(token.slice(dot + 1)),
      encoder.encode(`v1:${expires}:${fp}`)
    );
  } catch {
    return false;
  }
}

// 访客分站会话：同一个 cookie 名、同一把密钥，但签名内容前缀不同（g1:），
// 以 "g" 开头的令牌 validSession 解析不出数字直接拒绝，访客令牌无法冒充总站会话。
async function createGuestSession(expires, secret, fp) {
  const key = await hmacKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`g1:${expires}:${fp}`))
  );
  return `g${expires}.${toBase64Url(sig)}`;
}

async function validGuestSession(token, secret, fp) {
  if (!token || token[0] !== "g") return false;
  const dot = token.indexOf(".");
  if (dot <= 1) return false;
  const expires = Number(token.slice(1, dot));
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  try {
    const key = await hmacKey(secret);
    return await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(token.slice(dot + 1)),
      encoder.encode(`g1:${expires}:${fp}`)
    );
  } catch {
    return false;
  }
}

async function secureEqual(a, b) {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

function cookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function safeReturnTo(value, origin) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/";
  }
  try {
    // WHATWG URL 解析会把反斜杠当斜杠（如 /\evil.example → https://evil.example），
    // 必须用 new URL() 确认最终 origin 仍是本站。
    const base = new URL(origin);
    const resolved = new URL(value, base);
    if (resolved.origin !== base.origin) return "/";
  } catch {
    return "/";
  }
  return value;
}

// 永封名单（2026-10-15 起的一错永封记录；2026-10-22 起输错改为进访客分站，不再新增封禁）。
// 封禁名单存 KV 命名空间 AUTH_BANS，键为 ban:<ip>；解封 = 删除对应键。
// KV 是最终一致（全球传播最长约 60 秒），且绑定缺失或 KV 异常时一律放行，
// 绝不因封禁系统自身故障把站锁死。
function clientIp(request) {
  return request.headers.get("CF-Connecting-IP");
}

async function isBanned(env, ip) {
  if (!ip || !env.AUTH_BANS) return false;
  try {
    return (await env.AUTH_BANS.get(`ban:${ip}`)) !== null;
  } catch {
    return false;
  }
}

// 口令输错不再封禁，而是悄悄进访客分站（2026-10-22 用户定版，方案 A）。
// 防暴力猜测：同一 IP 一小时内输错满 5 次，之后 24 小时内即使口令正确也只进分站，
// 攻击者无法通过「进了哪个站」判断猜没猜中。计数存同一个 AUTH_BANS 命名空间
//（fail:<ip>:<小时>、lock:<ip>），带 TTL 自动过期；KV 缺失或异常时不限速（与封禁一致，故障放行）。
// 已存在的 ban:<ip> 永封记录仍然生效。
const FAIL_LIMIT = 5;
const LOCK_SECONDS = 24 * 60 * 60;
// KV 的 get→put 无原子性，同一 isolate 的并发计数可能互相覆盖；
// 先用 isolate 内同步计数补一层（跨 isolate 的严格原子性仍需 Durable Object）。
const localFailures = new Map();
const localLocks = new Map();

function localIsLocked(ip) {
  const until = localLocks.get(ip);
  if (!until) return false;
  if (until > Date.now()) return true;
  localLocks.delete(ip);
  return false;
}

async function isLocked(env, ip) {
  if (!ip || !env.AUTH_BANS) return false;
  if (localIsLocked(ip)) return true;
  try {
    return (await env.AUTH_BANS.get(`lock:${ip}`)) !== null;
  } catch {
    return false;
  }
}

async function recordFailure(env, ip) {
  if (!ip || !env.AUTH_BANS) return;
  const hour = Math.floor(Date.now() / 3_600_000);
  const record = localFailures.get(ip);
  const localCount = record && record.hour === hour ? record.count + 1 : 1;
  localFailures.set(ip, { hour, count: localCount });
  if (localCount >= FAIL_LIMIT) localLocks.set(ip, Date.now() + LOCK_SECONDS * 1000);
  try {
    const key = `fail:${ip}:${hour}`;
    const count = Math.max(Number((await env.AUTH_BANS.get(key)) || 0) + 1, localCount);
    await env.AUTH_BANS.put(key, String(count), { expirationTtl: 7200 });
    if (count >= FAIL_LIMIT) {
      await env.AUTH_BANS.put(`lock:${ip}`, new Date().toISOString(), {
        expirationTtl: LOCK_SECONDS,
      });
    }
  } catch {
    // 计数失败不影响本次请求
  }
}

// 访客分站的静态文件全部在 /__guest/ 下。分站构建只保留访客可见页面实际引用到的媒体，
// 中间件绝不回退到总站同路径：否则隐藏文章里的图片/视频，访客知道网址就能拿到。
const GUEST_PREFIX = "/__guest";
async function serveGuest(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const target = new URL(url);
  target.pathname = GUEST_PREFIX + url.pathname;
  const response = await env.ASSETS.fetch(new Request(target, request));
  const headers = new Headers(response.headers);
  // 目录补斜杠等跳转：去掉内部前缀，访客看到的网址与总站一致
  const location = headers.get("Location");
  if (location) {
    const loc = new URL(location, url);
    if (loc.origin === url.origin && loc.pathname.startsWith(GUEST_PREFIX)) {
      loc.pathname = loc.pathname.slice(GUEST_PREFIX.length) || "/";
      headers.set("Location", `${loc.pathname}${loc.search}${loc.hash}`);
    }
  }
  headers.set("Cache-Control", cacheControlFor(url.pathname, response.status, headers.get("Content-Type")));
  headers.set("Strict-Transport-Security", HSTS);
  applyCommonSecurityHeaders(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function bannedResponse() {
  return new Response("该 IP 已被永久封禁。(IP permanently banned.)", {
    status: 403,
    headers: { "Cache-Control": "no-store" },
  });
}

// 仅加 HSTS，不含 includeSubDomains/preload，避免影响 example.com 其他子域
const HSTS = "max-age=31536000";
const COMMON_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};
function applyCommonSecurityHeaders(headers) {
  for (const [name, value] of Object.entries(COMMON_SECURITY_HEADERS))
    headers.set(name, value);
}

// 缓存策略（总站与访客分站共用同一个源、同一个浏览器缓存，必须按「两站是否一致」来分）：
// - HTML、API、/pagefind/ 等：private, no-store（会话相关）。
// - 一年 immutable 只给「两站完全一致、且不含文章内容」的文件：
//   /_astro/ 下带哈希的 JS/CSS/字体，以及 /vendor/twikoo/<版本号>/ 下的文件。
// - 所有媒体（/uploads/*、根目录图片/视频、/_astro/ 与 /_img/ 下的图片变体等）：
//   private, no-cache —— 浏览器可以留副本，但每次使用前必须带 ETag 回源校验。
//   访客会话回源时中间件只查 /__guest/，总站独有的媒体直接 404，
//   因此即使同一浏览器之前以总站身份看过，访客也拿不到（命中缓存也要先过校验）。
// - 仅退出发 Clear-Site-Data: "cache"；登录保留当前 no-cache 媒体的回源鉴权。
//   此策略不会追溯刷新旧版本曾发送的 fresh/immutable 缓存。
const IMMUTABLE_FONT_PATH =
  /^\/_astro\/(?:fonts\/[0-9a-f]{16,}|[^/]+\.[A-Za-z0-9_-]{8,})\.woff2$/;
const HASHED_ASTRO_CODE =
  /^\/_astro\/[^/]+\.[A-Za-z0-9_-]{8,}\.(?:js|mjs|css)$/;
const VERSIONED_VENDOR = /^\/vendor\/twikoo\/\d+\.\d+\.\d+\/[^/]+\.(?:js|css)$/;
const STATIC_MEDIA = /\.(?:avif|gif|jpe?g|png|svg|webp|ico|mp4|webm|mov|mp3|ogg|wav|pdf)$/i;
const IMMUTABLE_CACHE_CONTROL = "private, max-age=31536000, immutable";
const FONT_CACHE_CONTROL = IMMUTABLE_CACHE_CONTROL;
const MEDIA_CACHE_CONTROL = "private, no-cache";
function cacheControlFor(pathname, status, contentType) {
  const type = contentType || "";
  // 只缓存成功响应（304 与 200 同策略，否则校验后会把已存副本改成 no-store）；
  // HTML（含登录页/404 页）一律不缓存
  if ((status !== 200 && status !== 206 && status !== 304) || /^text\/html/i.test(type)) {
    return "private, no-store";
  }
  if (/\.woff2$/i.test(pathname)) {
    return IMMUTABLE_FONT_PATH.test(pathname) &&
      (status === 304 || /^(?:font\/woff2|application\/font-woff2)(?:;|$)/i.test(type))
      ? FONT_CACHE_CONTROL
      : "private, no-store";
  }
  if (HASHED_ASTRO_CODE.test(pathname) || VERSIONED_VENDOR.test(pathname)) {
    return IMMUTABLE_CACHE_CONTROL;
  }
  if (STATIC_MEDIA.test(pathname)) {
    return MEDIA_CACHE_CONTROL;
  }
  return "private, no-store";
}

function html(html, status = 200, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, private",
      // Cloudflare Web Analytics 会自动往页面里注入统计脚本：放行它（script-src）和本域上报端点 /cdn-cgi/rum（connect-src 'self'）
      "Content-Security-Policy": "default-src 'none'; script-src https://static.cloudflareinsights.com; connect-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Strict-Transport-Security": HSTS,
      ...extraHeaders,
    },
  });
}

export async function onRequest({ request, env, next, data }) {
  const url = new URL(request.url);
  const password = env.SITE_PASSWORD;
  const sessionSecret = env.SESSION_SECRET;

  if (!password || !sessionSecret) {
    return new Response("Authentication is not configured.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const ip = clientIp(request);
  const fp = await passwordFingerprint(password);
  const token = cookie(request, COOKIE_NAME);
  const isMain = await validSession(token, sessionSecret, fp);
  const isGuest = !isMain && (await validGuestSession(token, sessionSecret, fp));

  // 封禁名单：登录提交、未登录请求、以及所有 /api/*（含 /api/admin/* 与 /api/twikoo）
  // 一律查 KV，被封 IP 即使持有旧会话也返回 403；已登录会话访问静态资源/页面时跳过，
  // 避免每个字体分片 / 图片都多一次 KV 读取。
  const mustCheckBan =
    url.pathname === "/__auth" ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    (!isMain && !isGuest);
  if (mustCheckBan && (await isBanned(env, ip))) {
    return bannedResponse();
  }

  if (url.pathname === "/__logout") {
    if (request.method === "POST") {
      const origin = request.headers.get("Origin");
      const fetchSite = request.headers.get("Sec-Fetch-Site");
      if (origin !== url.origin || (fetchSite && fetchSite !== "same-origin")) {
        return new Response("Forbidden", {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        });
      }
      return new Response(null, {
        status: 303,
        headers: {
          Location: "/",
          "Set-Cookie": `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
          // Cache only: never clear localStorage/IndexedDB (unsent drafts).
          // Supporting HTTPS browsers evict old pre-fix cached media for this
          // origin. Unsupported browsers require manual site-cache removal.
          "Clear-Site-Data": '"cache"',
          "Cache-Control": "no-store",
        },
      });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD, POST", "Cache-Control": "no-store" } });
    }
    // no-referrer makes a native POST's Origin opaque in Chromium.
    // Keep strict POST origin checks, fix the form's referrer policy instead.
    return html(logoutPage(), 200, { "Referrer-Policy": "same-origin" });
  }

  if (url.pathname === "/__auth") {
    if (request.method !== "POST") {
      return new Response(null, { status: 303, headers: { Location: "/" } });
    }

    // 挡跨站伪造的登录提交：否则外站页面可替访客提交错误口令，污染失败计数。
    // 用 Sec-Fetch-Site 而不是 Origin：登录页是 no-referrer，同源表单提交的 Origin 也是 "null"。
    // 本站提交为 same-origin，原生 App / 老浏览器不带此头，均不受影响；被挡的请求不计入封禁。
    const fetchSite = request.headers.get("Sec-Fetch-Site");
    if (fetchSite === "cross-site" || fetchSite === "same-site") {
      return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!["application/x-www-form-urlencoded", "multipart/form-data"].includes(contentType)) {
      return new Response("Unsupported Media Type", { status: 415, headers: { "Cache-Control": "no-store" } });
    }
    let form;
    try { form = await request.formData(); } catch {
      return new Response("Invalid form", { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    if (typeof form.get("password") !== "string" || (form.has("returnTo") && typeof form.get("returnTo") !== "string")) {
      return new Response("Invalid form fields", { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const submitted = String(form.get("password") || "");
    const returnTo = safeReturnTo(String(form.get("returnTo") || "/"), url.origin);

    const correct =
      submitted.length >= 1 &&
      submitted.length <= 128 &&
      (await secureEqual(submitted, password));
    if (!correct) await recordFailure(env, ip);
    const toMain = correct && !(await isLocked(env, ip));

    // 口令错误（或该 IP 处于限速期）：不提示，发访客会话进分站
    const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
    const sessionToken = toMain
      ? await createSession(expires, sessionSecret, fp)
      : await createGuestSession(expires, sessionSecret, fp);

    return new Response(null, {
      status: 303,
      headers: {
        Location: returnTo,
        "Set-Cookie": `${COOKIE_NAME}=${sessionToken}; Path=/; Max-Age=${SESSION_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
        // 登录响应不带 Clear-Site-Data。曾报告 303/cookie 冲突，但隔离浏览器未复现因果。
        // 媒体已是 private, no-cache（每次带 ETag 回源校验），
        // 访客回源只查 /__guest/；历史 fresh 缓存的迁移边界见上方说明。
        "Cache-Control": "no-store",
      },
    });
  }

  if (isMain) {
    // Pages Functions below the middleware must still explicitly require this
    // marker. This gives sensitive API routes defence in depth instead of
    // relying only on their position in the routing tree.
    data.authenticated = true;
    const response = await next();
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", cacheControlFor(url.pathname, response.status, headers.get("Content-Type")));
    headers.set("Strict-Transport-Security", HSTS);
    applyCommonSecurityHeaders(headers);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  if (isGuest) {
    // 访客唯一能进入的 Function：评论代理（只放行访客可见文章的评论，见 functions/api/twikoo.js）
    if (url.pathname === "/api/twikoo") {
      data.guest = true;
      const response = await next();
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "private, no-store");
      headers.set("Strict-Transport-Security", HSTS);
      applyCommonSecurityHeaders(headers);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    // 其余只能拿到分站静态文件：不进入 next()，写作台与其他 /api/* 均不可达
    return serveGuest(request, env, url);
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return html(loginPage(`${url.pathname}${url.search}`));
}
