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

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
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

// 密码页顶部的一枝紫藤（静态内联 SVG：CSP 为 default-src 'none'，不能引外部图片）
// 由主站 Wisteria 组件同一套生长算法固定种子生成，颜色走下方 --w0…--w4 令牌
const SPRIG_SVG = `<svg class="sprig" viewBox="0 0 160 96" aria-hidden="true"><path class="v" d="M3 12C40 4 64 18 96 10S140 6 157 13"/><path class="v2" d="M3 14C42 8 66 21 98 13S141 10 157 15"/><g transform="translate(8 10.8) rotate(35)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(44 8) rotate(148)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(104 15.2) rotate(32)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(152 13.2) rotate(150)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(30 8.3)"><path class="s" d="M0 0Q-1.3 30 -0.5 60"/><ellipse class="t3 f" cx="-1.1" cy="35.6" rx="2.6" ry="2.1" transform="rotate(-5 -1.1 36)"/><ellipse class="t1 k f" cx="-1.1" cy="37.1" rx="1.3" ry="0.9" transform="rotate(-5 -1.1 36)"/><ellipse class="b f" cx="-0.3" cy="57.3" rx="1.3" ry="1.7" transform="rotate(-3.4 -0.3 57.3)"/><ellipse class="t1 f" cx="-2.6" cy="14.1" rx="3.6" ry="2.9" transform="rotate(1.2 -2.6 14.7)"/><ellipse class="t0 k f" cx="-2.6" cy="16.2" rx="1.8" ry="1.3" transform="rotate(1.2 -2.6 14.7)"/><ellipse class="t2 f" cx="1.4" cy="22.2" rx="3.3" ry="2.6" transform="rotate(14 1.4 22.7)"/><ellipse class="t0 k f" cx="1.4" cy="24.1" rx="1.6" ry="1.2" transform="rotate(14 1.4 22.7)"/><ellipse class="t4 f" cx="-1.9" cy="49" rx="2.4" ry="1.9" transform="rotate(-13.2 -1.9 49.3)"/><ellipse class="t2 k f" cx="-1.9" cy="50.3" rx="1.2" ry="0.9" transform="rotate(-13.2 -1.9 49.3)"/><ellipse class="t3 f" cx="1.1" cy="43.6" rx="2.6" ry="2.1" transform="rotate(22.7 1.1 44)"/><ellipse class="t1 k f" cx="1.1" cy="45.1" rx="1.3" ry="0.9" transform="rotate(22.7 1.1 44)"/><ellipse class="t2 f" cx="-3.9" cy="27.5" rx="3.2" ry="2.6" transform="rotate(-25.1 -3.9 28)"/><ellipse class="t0 k f" cx="-3.9" cy="29.4" rx="1.6" ry="1.2" transform="rotate(-25.1 -3.9 28)"/><ellipse class="t1 f" cx="3.9" cy="8.8" rx="3.6" ry="2.9" transform="rotate(22 3.9 9.3)"/><ellipse class="t0 k f" cx="3.9" cy="10.8" rx="1.8" ry="1.3" transform="rotate(22 3.9 9.3)"/><ellipse class="t1" cx="-4.9" cy="6.1" rx="4.1" ry="3.2" transform="rotate(-40.4 -4.9 6.7)"/><ellipse class="t0 k" cx="-4.9" cy="8.4" rx="2" ry="1.5" transform="rotate(-40.4 -4.9 6.7)"/><ellipse class="t2" cx="3.1" cy="30.2" rx="3.2" ry="2.6" transform="rotate(20.4 3.1 30.7)"/><ellipse class="t0 k" cx="3.1" cy="32" rx="1.6" ry="1.2" transform="rotate(20.4 3.1 30.7)"/><ellipse class="t3" cx="-3.7" cy="40.9" rx="2.7" ry="2.1" transform="rotate(-17.5 -3.7 41.3)"/><ellipse class="t1 k" cx="-3.7" cy="42.5" rx="1.3" ry="1" transform="rotate(-17.5 -3.7 41.3)"/><ellipse class="t4" cx="1.2" cy="51.7" rx="2.1" ry="1.7" transform="rotate(24.4 1.2 52)"/><ellipse class="t2 k" cx="1.2" cy="52.9" rx="1" ry="0.8" transform="rotate(24.4 1.2 52)"/><ellipse class="t2" cx="-4.6" cy="19.4" rx="3.8" ry="3" transform="rotate(-35.1 -4.6 20)"/><ellipse class="t0 k" cx="-4.6" cy="21.6" rx="1.9" ry="1.4" transform="rotate(-35.1 -4.6 20)"/><ellipse class="t1" cx="4.3" cy="16.8" rx="3.4" ry="2.8" transform="rotate(16 4.3 17.3)"/><ellipse class="t0 k" cx="4.3" cy="18.8" rx="1.7" ry="1.2" transform="rotate(16 4.3 17.3)"/><ellipse class="b" cx="-1.9" cy="54.7" rx="1.3" ry="1.7" transform="rotate(-32.8 -1.9 54.7)"/><ellipse class="t3" cx="1.3" cy="38.3" rx="2.7" ry="2.2" transform="rotate(7.9 1.3 38.7)"/><ellipse class="t1 k" cx="1.3" cy="39.8" rx="1.4" ry="1" transform="rotate(7.9 1.3 38.7)"/><ellipse class="t2" cx="-2.8" cy="32.9" rx="3.2" ry="2.6" transform="rotate(-10.4 -2.8 33.3)"/><ellipse class="t0 k" cx="-2.8" cy="34.7" rx="1.6" ry="1.2" transform="rotate(-10.4 -2.8 33.3)"/><ellipse class="t1" cx="3.5" cy="3.4" rx="3.8" ry="3" transform="rotate(17.4 3.5 4)"/><ellipse class="t0 k" cx="3.5" cy="5.6" rx="1.9" ry="1.4" transform="rotate(17.4 3.5 4)"/><ellipse class="b" cx="-0" cy="60" rx="1.3" ry="1.7" transform="rotate(1.4 -0 60)"/><ellipse class="t2" cx="-1.7" cy="11.5" rx="3.6" ry="2.9" transform="rotate(-4.5 -1.7 12)"/><ellipse class="t0 k" cx="-1.7" cy="13.5" rx="1.8" ry="1.3" transform="rotate(-4.5 -1.7 12)"/><ellipse class="t2" cx="0.3" cy="24.9" rx="3.1" ry="2.5" transform="rotate(12.6 0.3 25.3)"/><ellipse class="t0 k" cx="0.3" cy="26.6" rx="1.5" ry="1.1" transform="rotate(12.6 0.3 25.3)"/><ellipse class="t3" cx="-0.9" cy="46.3" rx="2.7" ry="2.1" transform="rotate(-2.9 -0.9 46.7)"/><ellipse class="t1 k" cx="-0.9" cy="47.8" rx="1.3" ry="1" transform="rotate(-2.9 -0.9 46.7)"/></g><g transform="translate(58 9)"><path class="s" d="M0 0Q0.5 40 0.2 80"/><ellipse class="t3 f" cx="0.5" cy="50.7" rx="3.3" ry="2.7" transform="rotate(2.4 0.5 51.2)"/><ellipse class="t1 k f" cx="0.5" cy="52.6" rx="1.7" ry="1.2" transform="rotate(2.4 0.5 51.2)"/><ellipse class="t1 f" cx="1.8" cy="16.4" rx="4.4" ry="3.5" transform="rotate(12.4 1.8 17.1)"/><ellipse class="t0 k f" cx="1.8" cy="19" rx="2.2" ry="1.6" transform="rotate(12.4 1.8 17.1)"/><ellipse class="t2 f" cx="-1.1" cy="29.6" rx="3.7" ry="3" transform="rotate(-21.5 -1.1 30.2)"/><ellipse class="t0 k f" cx="-1.1" cy="31.8" rx="1.9" ry="1.3" transform="rotate(-21.5 -1.1 30.2)"/><ellipse class="b f" cx="1" cy="72.1" rx="1.5" ry="2" transform="rotate(15.2 1 72.1)"/><ellipse class="t4 f" cx="-1" cy="63.9" rx="2.6" ry="2.1" transform="rotate(-1.5 -1 64.3)"/><ellipse class="t2 k f" cx="-1" cy="65.4" rx="1.3" ry="1" transform="rotate(-1.5 -1 64.3)"/><ellipse class="t2 f" cx="2.9" cy="37.5" rx="3.6" ry="2.9" transform="rotate(4.6 2.9 38.1)"/><ellipse class="t0 k f" cx="2.9" cy="39.6" rx="1.8" ry="1.3" transform="rotate(4.6 2.9 38.1)"/><ellipse class="t1 f" cx="-3.6" cy="8.6" rx="4.3" ry="3.4" transform="rotate(-24.4 -3.6 9.2)"/><ellipse class="t0 k f" cx="-3.6" cy="11" rx="2.1" ry="1.5" transform="rotate(-24.4 -3.6 9.2)"/><ellipse class="t1 f" cx="5.7" cy="3.2" rx="5.1" ry="4.1" transform="rotate(14.6 5.7 4)"/><ellipse class="t0 k f" cx="5.7" cy="6.2" rx="2.6" ry="1.8" transform="rotate(14.6 5.7 4)"/><ellipse class="t2 f" cx="-2.5" cy="42.7" rx="3.7" ry="3" transform="rotate(-20.5 -2.5 43.3)"/><ellipse class="t0 k f" cx="-2.5" cy="44.9" rx="1.9" ry="1.3" transform="rotate(-20.5 -2.5 43.3)"/><ellipse class="t3 f" cx="2.6" cy="58.6" rx="2.9" ry="2.3" transform="rotate(19 2.6 59)"/><ellipse class="t1 k f" cx="2.6" cy="60.2" rx="1.4" ry="1" transform="rotate(19 2.6 59)"/><ellipse class="b f" cx="-1" cy="77.4" rx="1.4" ry="1.8" transform="rotate(-33.7 -1 77.4)"/><ellipse class="t2 f" cx="4.8" cy="24.4" rx="3.6" ry="2.9" transform="rotate(17.8 4.8 25)"/><ellipse class="t0 k f" cx="4.8" cy="26.5" rx="1.8" ry="1.3" transform="rotate(17.8 4.8 25)"/><ellipse class="t2 f" cx="-5" cy="21.7" rx="4" ry="3.2" transform="rotate(-37.3 -5 22.3)"/><ellipse class="t0 k f" cx="-5" cy="24" rx="2" ry="1.5" transform="rotate(-37.3 -5 22.3)"/><ellipse class="b" cx="1.2" cy="80" rx="1.4" ry="1.9" transform="rotate(40.3 1.2 80)"/><ellipse class="t3" cx="-3" cy="55.9" rx="3.2" ry="2.5" transform="rotate(-18.8 -3 56.4)"/><ellipse class="t1 k" cx="-3" cy="57.7" rx="1.6" ry="1.1" transform="rotate(-18.8 -3 56.4)"/><ellipse class="t3" cx="4.3" cy="45.5" rx="3" ry="2.4" transform="rotate(28.8 4.3 45.9)"/><ellipse class="t1 k" cx="4.3" cy="47.2" rx="1.5" ry="1.1" transform="rotate(28.8 4.3 45.9)"/><ellipse class="t1" cx="6.6" cy="11.2" rx="4.2" ry="3.4" transform="rotate(13.7 6.6 11.9)"/><ellipse class="t0 k" cx="6.6" cy="13.6" rx="2.1" ry="1.5" transform="rotate(13.7 6.6 11.9)"/><ellipse class="t3" cx="-4.2" cy="34.9" rx="3.4" ry="2.7" transform="rotate(-17.6 -4.2 35.4)"/><ellipse class="t1 k" cx="-4.2" cy="36.9" rx="1.7" ry="1.2" transform="rotate(-17.6 -4.2 35.4)"/><ellipse class="t3" cx="2.6" cy="66.5" rx="2.5" ry="2" transform="rotate(18.8 2.6 66.9)"/><ellipse class="t1 k" cx="2.6" cy="68" rx="1.3" ry="0.9" transform="rotate(18.8 2.6 66.9)"/><ellipse class="b" cx="-1.5" cy="69.5" rx="1.4" ry="1.9" transform="rotate(-22 -1.5 69.5)"/><ellipse class="t2" cx="4.6" cy="32.3" rx="3.5" ry="2.8" transform="rotate(17.2 4.6 32.8)"/><ellipse class="t0 k" cx="4.6" cy="34.3" rx="1.7" ry="1.2" transform="rotate(17.2 4.6 32.8)"/><ellipse class="t1" cx="-5.1" cy="13.8" rx="4.5" ry="3.6" transform="rotate(-11 -5.1 14.5)"/><ellipse class="t0 k" cx="-5.1" cy="16.4" rx="2.2" ry="1.6" transform="rotate(-11 -5.1 14.5)"/><ellipse class="t3" cx="-2.6" cy="48" rx="3.4" ry="2.7" transform="rotate(-26.7 -2.6 48.6)"/><ellipse class="t1 k" cx="-2.6" cy="50" rx="1.7" ry="1.2" transform="rotate(-26.7 -2.6 48.6)"/><ellipse class="t3" cx="2.3" cy="53.4" rx="2.9" ry="2.3" transform="rotate(26.5 2.3 53.8)"/><ellipse class="t1 k" cx="2.3" cy="55" rx="1.4" ry="1" transform="rotate(26.5 2.3 53.8)"/><ellipse class="t2" cx="3.2" cy="19.1" rx="4.5" ry="3.6" transform="rotate(23.2 3.2 19.7)"/><ellipse class="t0 k" cx="3.2" cy="21.6" rx="2.2" ry="1.6" transform="rotate(23.2 3.2 19.7)"/><ellipse class="t2" cx="-2" cy="27.1" rx="3.5" ry="2.8" transform="rotate(-26 -2 27.6)"/><ellipse class="t0 k" cx="-2" cy="29.1" rx="1.8" ry="1.3" transform="rotate(-26 -2 27.6)"/><ellipse class="b" cx="0.7" cy="74.8" rx="1.5" ry="2" transform="rotate(20.8 0.7 74.8)"/><ellipse class="t3" cx="-0.3" cy="61.3" rx="2.6" ry="2.1" transform="rotate(-13.1 -0.3 61.7)"/><ellipse class="t1 k" cx="-0.3" cy="62.8" rx="1.3" ry="0.9" transform="rotate(-13.1 -0.3 61.7)"/><ellipse class="t2" cx="0.8" cy="40.2" rx="3.3" ry="2.6" transform="rotate(12.6 0.8 40.7)"/><ellipse class="t0 k" cx="0.8" cy="42.1" rx="1.7" ry="1.2" transform="rotate(12.6 0.8 40.7)"/><ellipse class="t1" cx="-0.6" cy="5.9" rx="5.1" ry="4" transform="rotate(10.2 -0.6 6.6)"/><ellipse class="t0 k" cx="-0.6" cy="8.7" rx="2.5" ry="1.8" transform="rotate(10.2 -0.6 6.6)"/></g><g transform="translate(88 13.2)"><path class="s" d="M0 0Q-0.8 33 -0.3 66"/><ellipse class="t3 f" cx="-0" cy="30.5" rx="2.9" ry="2.4" transform="rotate(-11.1 -0 31)"/><ellipse class="t1 k f" cx="-0" cy="32.2" rx="1.5" ry="1.1" transform="rotate(-11.1 -0 31)"/><ellipse class="b f" cx="-0.4" cy="66" rx="1.3" ry="1.7" transform="rotate(-6.1 -0.4 66)"/><ellipse class="t1 f" cx="-1.7" cy="8.8" rx="4.1" ry="3.3" transform="rotate(-11.1 -1.7 9.4)"/><ellipse class="t0 k f" cx="-1.7" cy="11.1" rx="2" ry="1.5" transform="rotate(-11.1 -1.7 9.4)"/><ellipse class="t4 f" cx="0.6" cy="52.2" rx="2.2" ry="1.8" transform="rotate(13.9 0.6 52.5)"/><ellipse class="t2 k f" cx="0.6" cy="53.5" rx="1.1" ry="0.8" transform="rotate(13.9 0.6 52.5)"/><ellipse class="t3 f" cx="-1.9" cy="44" rx="2.6" ry="2.1" transform="rotate(-9.4 -1.9 44.4)"/><ellipse class="t1 k f" cx="-1.9" cy="45.5" rx="1.3" ry="0.9" transform="rotate(-9.4 -1.9 44.4)"/><ellipse class="t1 f" cx="3.1" cy="17" rx="3.4" ry="2.7" transform="rotate(10.4 3.1 17.5)"/><ellipse class="t0 k f" cx="3.1" cy="18.9" rx="1.7" ry="1.2" transform="rotate(10.4 3.1 17.5)"/><ellipse class="t2 f" cx="-3.4" cy="22.3" rx="3.8" ry="3" transform="rotate(-24.5 -3.4 22.9)"/><ellipse class="t0 k f" cx="-3.4" cy="24.5" rx="1.9" ry="1.4" transform="rotate(-24.5 -3.4 22.9)"/><ellipse class="t3 f" cx="2.1" cy="38.6" rx="2.9" ry="2.3" transform="rotate(16.8 2.1 39)"/><ellipse class="t1 k f" cx="2.1" cy="40.3" rx="1.5" ry="1" transform="rotate(16.8 2.1 39)"/><ellipse class="b f" cx="-1.9" cy="57.9" rx="1.3" ry="1.7" transform="rotate(-36 -1.9 57.9)"/><ellipse class="t1 f" cx="6" cy="3.4" rx="3.9" ry="3.1" transform="rotate(16 6 4)"/><ellipse class="t0 k f" cx="6" cy="5.6" rx="1.9" ry="1.4" transform="rotate(16 6 4)"/><ellipse class="b" cx="1.2" cy="60.6" rx="1.4" ry="1.8" transform="rotate(17.7 1.2 60.6)"/><ellipse class="t3" cx="-3.9" cy="35.9" rx="3" ry="2.4" transform="rotate(-26 -3.9 36.3)"/><ellipse class="t1 k" cx="-3.9" cy="37.6" rx="1.5" ry="1.1" transform="rotate(-26 -3.9 36.3)"/><ellipse class="t2" cx="4.1" cy="25" rx="3.7" ry="2.9" transform="rotate(25.8 4.1 25.6)"/><ellipse class="t0 k" cx="4.1" cy="27.1" rx="1.8" ry="1.3" transform="rotate(25.8 4.1 25.6)"/><ellipse class="t2" cx="-5.4" cy="14.2" rx="4.1" ry="3.3" transform="rotate(-29.5 -5.4 14.8)"/><ellipse class="t0 k" cx="-5.4" cy="16.5" rx="2.1" ry="1.5" transform="rotate(-29.5 -5.4 14.8)"/><ellipse class="t3" cx="2.1" cy="46.7" rx="2.7" ry="2.1" transform="rotate(24.8 2.1 47.1)"/><ellipse class="t1 k" cx="2.1" cy="48.3" rx="1.3" ry="1" transform="rotate(24.8 2.1 47.1)"/><ellipse class="t4" cx="-2.8" cy="49.4" rx="2.7" ry="2.2" transform="rotate(-20.4 -2.8 49.8)"/><ellipse class="t2 k" cx="-2.8" cy="51" rx="1.4" ry="1" transform="rotate(-20.4 -2.8 49.8)"/><ellipse class="t1" cx="3.9" cy="11.6" rx="3.4" ry="2.8" transform="rotate(36.6 3.9 12.1)"/><ellipse class="t0 k" cx="3.9" cy="13.5" rx="1.7" ry="1.2" transform="rotate(36.6 3.9 12.1)"/><ellipse class="t2" cx="-3.6" cy="27.8" rx="3.3" ry="2.6" transform="rotate(-20.2 -3.6 28.3)"/><ellipse class="t0 k" cx="-3.6" cy="29.6" rx="1.6" ry="1.2" transform="rotate(-20.2 -3.6 28.3)"/><ellipse class="t2" cx="1.6" cy="33.2" rx="3" ry="2.4" transform="rotate(23.1 1.6 33.7)"/><ellipse class="t0 k" cx="1.6" cy="34.9" rx="1.5" ry="1.1" transform="rotate(23.1 1.6 33.7)"/><ellipse class="b" cx="-1.1" cy="63.3" rx="1.1" ry="1.5" transform="rotate(-5.7 -1.1 63.3)"/><ellipse class="t1" cx="-3.1" cy="6" rx="4.3" ry="3.5" transform="rotate(-23.1 -3.1 6.7)"/><ellipse class="t0 k" cx="-3.1" cy="8.5" rx="2.2" ry="1.6" transform="rotate(-23.1 -3.1 6.7)"/><ellipse class="t3" cx="0.2" cy="54.9" rx="2.1" ry="1.7" transform="rotate(-2.6 0.2 55.2)"/><ellipse class="t1 k" cx="0.2" cy="56.1" rx="1" ry="0.8" transform="rotate(-2.6 0.2 55.2)"/><ellipse class="t3" cx="-1.4" cy="41.3" rx="2.8" ry="2.2" transform="rotate(-5.9 -1.4 41.7)"/><ellipse class="t1 k" cx="-1.4" cy="42.9" rx="1.4" ry="1" transform="rotate(-5.9 -1.4 41.7)"/><ellipse class="t2" cx="0" cy="19.6" rx="3.6" ry="2.9" transform="rotate(-4.6 0 20.2)"/><ellipse class="t0 k" cx="0" cy="21.7" rx="1.8" ry="1.3" transform="rotate(-4.6 0 20.2)"/></g><g transform="translate(122 16)"><path class="s" d="M0 0Q3.1 26 1.2 52"/><ellipse class="t1 f" cx="1.1" cy="16.8" rx="3.7" ry="3" transform="rotate(-7.9 1.1 17.3)"/><ellipse class="t0 k f" cx="1.1" cy="18.9" rx="1.9" ry="1.3" transform="rotate(-7.9 1.1 17.3)"/><ellipse class="b f" cx="1" cy="52" rx="1.1" ry="1.5" transform="rotate(-7.5 1 52)"/><ellipse class="t3 f" cx="2.5" cy="38.3" rx="2.3" ry="1.9" transform="rotate(-4.3 2.5 38.7)"/><ellipse class="t1 k f" cx="2.5" cy="39.6" rx="1.2" ry="0.8" transform="rotate(-4.3 2.5 38.7)"/><ellipse class="t1 f" cx="2.6" cy="3.4" rx="4.1" ry="3.3" transform="rotate(14.2 2.6 4)"/><ellipse class="t0 k f" cx="2.6" cy="5.7" rx="2" ry="1.5" transform="rotate(14.2 2.6 4)"/><ellipse class="t3 f" cx="0.2" cy="30.2" rx="3.1" ry="2.5" transform="rotate(-28.4 0.2 30.7)"/><ellipse class="t1 k f" cx="0.2" cy="32" rx="1.6" ry="1.1" transform="rotate(-28.4 0.2 30.7)"/><ellipse class="t2 f" cx="4.4" cy="24.9" rx="2.8" ry="2.3" transform="rotate(26.6 4.4 25.3)"/><ellipse class="t0 k f" cx="4.4" cy="26.5" rx="1.4" ry="1" transform="rotate(26.6 4.4 25.3)"/><ellipse class="t1 f" cx="-3.8" cy="8.8" rx="3.9" ry="3.1" transform="rotate(-36.6 -3.8 9.3)"/><ellipse class="t0 k f" cx="-3.8" cy="11" rx="1.9" ry="1.4" transform="rotate(-36.6 -3.8 9.3)"/><ellipse class="t3 f" cx="-0.1" cy="43.7" rx="2.1" ry="1.7" transform="rotate(-30.2 -0.1 44)"/><ellipse class="t1 k f" cx="-0.1" cy="44.9" rx="1" ry="0.8" transform="rotate(-30.2 -0.1 44)"/><ellipse class="b f" cx="3.1" cy="46.7" rx="1.2" ry="1.6" transform="rotate(32.8 3.1 46.7)"/><ellipse class="t2" cx="6" cy="11.4" rx="3.8" ry="3" transform="rotate(15.5 6 12)"/><ellipse class="t0 k" cx="6" cy="13.6" rx="1.9" ry="1.4" transform="rotate(15.5 6 12)"/><ellipse class="t2" cx="-2.1" cy="22.1" rx="3.6" ry="2.9" transform="rotate(-26 -2.1 22.7)"/><ellipse class="t0 k" cx="-2.1" cy="24.2" rx="1.8" ry="1.3" transform="rotate(-26 -2.1 22.7)"/><ellipse class="t3" cx="4.8" cy="32.9" rx="2.7" ry="2.1" transform="rotate(28.9 4.8 33.3)"/><ellipse class="t1 k" cx="4.8" cy="34.5" rx="1.3" ry="1" transform="rotate(28.9 4.8 33.3)"/><ellipse class="t3" cx="-0.4" cy="35.6" rx="2.4" ry="1.9" transform="rotate(-23.4 -0.4 36)"/><ellipse class="t1 k" cx="-0.4" cy="37" rx="1.2" ry="0.9" transform="rotate(-23.4 -0.4 36)"/><ellipse class="t2" cx="4.5" cy="19.4" rx="3.7" ry="3" transform="rotate(28.9 4.5 20)"/><ellipse class="t0 k" cx="4.5" cy="21.6" rx="1.9" ry="1.3" transform="rotate(28.9 4.5 20)"/><ellipse class="t1" cx="-2.2" cy="14.1" rx="4" ry="3.2" transform="rotate(-28.9 -2.2 14.7)"/><ellipse class="t0 k" cx="-2.2" cy="16.4" rx="2" ry="1.5" transform="rotate(-28.9 -2.2 14.7)"/><ellipse class="b" cx="0.8" cy="49.3" rx="1.2" ry="1.6" transform="rotate(-0.6 0.8 49.3)"/><ellipse class="t3" cx="2.7" cy="41" rx="2.3" ry="1.8" transform="rotate(19.3 2.7 41.3)"/><ellipse class="t1 k" cx="2.7" cy="42.3" rx="1.1" ry="0.8" transform="rotate(19.3 2.7 41.3)"/><ellipse class="t1" cx="1.5" cy="6.1" rx="3.9" ry="3.1" transform="rotate(12.5 1.5 6.7)"/><ellipse class="t0 k" cx="1.5" cy="8.3" rx="1.9" ry="1.4" transform="rotate(12.5 1.5 6.7)"/><ellipse class="t3" cx="1.4" cy="27.5" rx="3.3" ry="2.6" transform="rotate(0.3 1.4 28)"/><ellipse class="t1 k" cx="1.4" cy="29.4" rx="1.7" ry="1.2" transform="rotate(0.3 1.4 28)"/></g></svg>`;

// 口令页和退出页独立于站内资源，用内联线稿呼应卷首山水。
const LAKE_SVG = `<svg aria-hidden="true" viewBox="0 0 1440 340" preserveAspectRatio="none" style="position:fixed;bottom:0;left:0;width:100%;height:min(28vh,340px);pointer-events:none;color:var(--wisteria);z-index:-1">
<defs><linearGradient id="mist" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".17"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
<path fill="url(#mist)" d="M0 48 54 76 102 67 198 124 284 98 416 163 500 156 710 202 881 140 923 151 1060 88 1129 109 1235 38 1310 77 1440 22V274H0Z"/>
<path fill="url(#mist)" d="M0 87 84 133 147 127 284 191 359 165 514 214 925 215 1012 179 1188 146 1260 155 1440 82V297H0Z"/>
<path stroke="currentColor" opacity=".19" d="M0 233h358m-286 20h182m796-22h390m-315 21h132m-317 14h174M261 278h149m-220 14h125"/>
</svg>`;

function loginPage(returnTo, error = "") {
  // 与主站共用藤紫与墨色，装饰仅使用内联 SVG 和 CSS。
  const dateline = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  }).format(new Date());
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
<title>凭口令入 | My Blog · 藤笺</title>
<!-- 不再同步引用 Google Fonts（国内加载不了，会卡住首屏）：登录页只用系统字体 -->
<style>
/* 藤笺令牌副本：与 src/styles/tokens.css 保持一致 */
:root{color-scheme:light;--paper:#faf9fc;--surface:#ffffff;--ink:#282538;--ink-soft:#59576b;--ink-faint:#706d80;--rule:#e6e3ed;--rule-strong:#cbc5d9;--wisteria:#6949a0;--wisteria-deep:#523286;--wisteria-soft:#ede7fa;--seal:#b53746;--tape:rgba(196,176,222,.55);--error:#b3261e;
--w0:#5d4291;--w1:#7b5fb3;--w2:#9a82c9;--w3:#bba9dd;--w4:#dcd0ee;--bud:#bcc8b4;--vine:#667085;--leaf:#6e8f71;--leaf-2:#93ac97;
--serif:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong",Georgia,serif;--sans:system-ui,-apple-system,"PingFang SC","HarmonyOS Sans SC","Noto Sans SC","Microsoft YaHei",sans-serif;
font-family:var(--sans)}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#191822;--paper-deep:#211f2e;--surface:#242331;--ink:#f0edf9;--ink-soft:#c5bfd5;--ink-faint:#aaa5bb;--rule:#393649;--rule-strong:#524d67;--wisteria:#c1a7fa;--wisteria-deep:#d8c6ff;--wisteria-soft:#403556;--wisteria-mist:#302a43;--seal:#f58f9e;--seal-soft:#512737;--tape:rgba(170,150,200,.28);--error:#f2a093;--candle:rgba(255,200,120,.06);--lines:rgba(217,136,74,.07);--w0:#7a6db0;--w1:#8e7cbf;--w2:#8676b3;--w3:#6b5f93;--w4:#4d456b;--bud:#4c523c;--vine:#5a4c3b;--leaf:#576245;--leaf-2:#475033}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;background:radial-gradient(ellipse at top,var(--wisteria-soft),transparent 68%),var(--paper);color:var(--ink);-webkit-font-smoothing:antialiased}
.wrap{width:min(100%,420px);min-width:0;text-align:center}
.dateline{margin:0;font-family:var(--serif);font-size:16px;letter-spacing:.04em;color:var(--ink-soft)}
.card{position:relative;margin-top:24px;padding:36px clamp(20px,7vw,42px);border-radius:24px;text-align:center;background:var(--surface);border:1px solid var(--rule);box-shadow:0 12px 48px -16px rgba(55,32,96,.18)}
.eyebrow{display:inline-flex;align-items:center;gap:8px;margin:0 0 10px;font-size:12px;letter-spacing:.24em;color:var(--ink-soft);font-weight:600;text-transform:uppercase}
.eyebrow::before{content:"爱";display:inline-grid;place-items:center;width:22px;height:22px;border-radius:4px;background:var(--seal);color:var(--paper);font-family:var(--serif);font-size:13px;letter-spacing:0;transform:rotate(-4deg)}
h1{margin:0 0 6px;font-family:var(--serif);font-size:30px;font-weight:700;line-height:1.25;letter-spacing:.02em;color:var(--ink)}
.sub{margin:0 0 24px;text-wrap:pretty;font-family:var(--serif);font-size:15px;line-height:1.7;color:var(--ink-soft)}
form{position:relative;z-index:1;text-align:left}
label{display:block;margin:0 0 8px 4px;font-size:13px;font-weight:600;color:var(--ink-soft);letter-spacing:.08em}
input#password{width:100%;height:48px;padding:0 18px;border:1px solid var(--rule-strong);border-radius:12px;background:var(--paper);font:inherit;font-size:16px;color:var(--ink);outline:none;transition:border-color .18s,box-shadow .18s}
input#password::placeholder{color:var(--ink-faint)}
input#password:focus{border-color:var(--wisteria);box-shadow:0 0 0 4px var(--wisteria-soft)}
.error:empty{display:none}
.error{min-height:20px;margin:10px 4px 0;color:var(--error);font-size:14px;font-weight:600}
button{width:100%;height:48px;margin-top:18px;border:0;border-radius:12px;background:var(--wisteria);color:var(--paper);font:inherit;font-size:16px;font-weight:600;letter-spacing:.1em;cursor:pointer;box-shadow:0 10px 24px -10px rgba(82,54,119,.6);transition:background .18s,transform .18s}
button:hover{background:var(--wisteria-deep)}
button:active{transform:scale(.99)}
button:focus-visible{outline:2px solid var(--wisteria);outline-offset:3px}
.sprig{display:block;width:150px;height:auto;margin:-6px auto 4px;overflow:visible}
.sprig .v{fill:none;stroke:var(--vine);stroke-width:2.6;stroke-linecap:round;opacity:.75}
.sprig .v2{fill:none;stroke:var(--vine);stroke-width:1.2;stroke-linecap:round;opacity:.5}
.sprig .s,.sprig .r{fill:none;stroke:var(--leaf);stroke-width:.8;opacity:.6}
.sprig .t0{fill:var(--w0)}.sprig .t1{fill:var(--w1)}.sprig .t2{fill:var(--w2)}.sprig .t3{fill:var(--w3)}.sprig .t4{fill:var(--w4)}
.sprig .b{fill:color-mix(in srgb,var(--w4) 55%,var(--bud))}.sprig .k{opacity:.85}.sprig .f{opacity:.62}
.sprig .l1{fill:var(--leaf);opacity:.75}.sprig .l2{fill:var(--leaf-2);opacity:.75}
@media (max-height:630px){.sprig{width:98px}.card{margin-top:12px;padding-block:20px}.sub{margin-bottom:12px}.wrap .sig{margin-top:12px}}
.sig{margin:24px 0 0;font-family:"Oooh Baby","Caveat",cursive;font-size:24px;color:var(--wisteria)}
@media (prefers-reduced-motion:no-preference){
.card{animation:unseal .45s ease-out both}
.sprig{transform-origin:50% 14%;animation:branch 3.6s ease-in-out}
@keyframes unseal{from{opacity:.45;transform:translateY(8px)}}
@keyframes branch{30%{transform:rotate(3deg)}70%{transform:rotate(-1.5deg)}}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
</head>
<body>
${LAKE_SVG}
<div class="wrap">
${SPRIG_SVG}
<header class="dateline">${dateline}</header>
<main class="card">
<p class="eyebrow">私笺</p>
<h1>My Blog · 藤笺</h1>
<p class="sub">此笺有锁，凭口令可入。</p>
<form method="post" action="/__auth" autocomplete="off">
<input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}">
<label for="password">口令</label>
<input id="password" name="password" type="password" autocomplete="current-password" autofocus required maxlength="128" placeholder="输入口令…">
<p class="error" role="alert">${escapeHtml(error)}</p>
<button type="submit">启封</button>
</form>
</main>
<footer class="sig">&mdash; your-name</footer>
</div>
</body>
</html>`;
}

function logoutPage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
<title>退出登录 | My Blog · 藤笺</title>
<style>
:root{color-scheme:light;--paper:#faf9fc;--surface:#ffffff;--ink:#282538;--ink-soft:#59576b;--rule:#e6e3ed;--wisteria:#6949a0;--wisteria-soft:#ede7fa;--seal:#b53746;--seal-deep:#962937;
--w0:#5d4291;--w1:#7b5fb3;--w2:#9a82c9;--w3:#bba9dd;--w4:#dcd0ee;--bud:#bcc8b4;--vine:#667085;--leaf:#6e8f71;--leaf-2:#93ac97;
--serif:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong",Georgia,serif;--sans:system-ui,-apple-system,"PingFang SC","HarmonyOS Sans SC","Noto Sans SC","Microsoft YaHei",sans-serif;font-family:var(--sans)}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#191822;--surface:#242331;--ink:#f0edf9;--ink-soft:#c5bfd5;--rule:#393649;--wisteria:#c1a7fa;--wisteria-soft:#403556;--seal:#f58f9e;--seal-deep:#f9aab6;--w0:#7a6db0;--w1:#8e7cbf;--w2:#8676b3;--w3:#6b5f93;--w4:#4d456b;--bud:#4c523c;--vine:#5a4c3b;--leaf:#576245;--leaf-2:#475033}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;background:radial-gradient(ellipse at top,var(--wisteria-soft),transparent 68%),var(--paper);color:var(--ink);-webkit-font-smoothing:antialiased}
.wrap{width:min(100%,380px);text-align:center}
main{margin-top:16px;padding:34px clamp(20px,7vw,36px);background:var(--surface);border:1px solid var(--rule);border-radius:24px;box-shadow:0 12px 48px -16px rgba(55,32,96,.18);text-align:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;margin:0 0 10px;font-size:12px;letter-spacing:.22em;color:var(--ink-soft);font-weight:600}
.eyebrow::before{content:"封";display:inline-grid;place-items:center;width:22px;height:22px;border-radius:4px;background:var(--seal);color:var(--paper);font-family:var(--serif);font-size:13px;letter-spacing:0;transform:rotate(-4deg)}
h1{font-family:var(--serif);font-size:24px;font-weight:700;margin:0 0 10px;letter-spacing:.03em}
p{margin:0 0 24px;font-family:var(--serif);font-size:14.5px;line-height:1.75;color:var(--ink-soft)}
button{width:100%;height:46px;border:0;border-radius:12px;background:var(--seal);color:var(--paper);font:inherit;font-size:15px;font-weight:600;letter-spacing:.08em;cursor:pointer;transition:background .18s,transform .18s}
button:hover{background:var(--seal-deep)}
button:active{transform:scale(.99)}
button:focus-visible,a:focus-visible{outline:2px solid var(--wisteria);outline-offset:3px}
a{display:inline-flex;align-items:center;justify-content:center;min-height:40px;margin-top:12px;padding:0 14px;border-radius:999px;font-size:14px;color:var(--wisteria);text-decoration:none}
a:hover{background:var(--wisteria-soft)}
.sprig{display:block;width:140px;height:auto;margin:-6px auto 0;overflow:visible}
.sprig .v{fill:none;stroke:var(--vine);stroke-width:2.6;stroke-linecap:round;opacity:.75}
.sprig .v2{fill:none;stroke:var(--vine);stroke-width:1.2;stroke-linecap:round;opacity:.5}
.sprig .s,.sprig .r{fill:none;stroke:var(--leaf);stroke-width:.8;opacity:.6}
.sprig .t0{fill:var(--w0)}.sprig .t1{fill:var(--w1)}.sprig .t2{fill:var(--w2)}.sprig .t3{fill:var(--w3)}.sprig .t4{fill:var(--w4)}
.sprig .b{fill:color-mix(in srgb,var(--w4) 55%,var(--bud))}.sprig .k{opacity:.85}.sprig .f{opacity:.62}
.sprig .l1{fill:var(--leaf);opacity:.75}.sprig .l2{fill:var(--leaf-2);opacity:.75}
</style>
</head>
<body>
${LAKE_SVG}
<div class="wrap">
${SPRIG_SVG}
<main>
<p class="eyebrow">收笺</p>
<h1>退出登录</h1>
<p>退出后，本设备将需要重新输入口令才能阅读。</p>
<form method="post" action="/__logout">
<button type="submit">确认退出</button>
</form>
<a href="/">暂不退出，回卷首</a>
</main>
</div>
</body>
</html>`;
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
