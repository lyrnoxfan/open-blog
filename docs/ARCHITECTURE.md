# 架构说明

Open Blog 由三个可独立部署、共用一份仓库的部分组成。

```text
open-blog/
├── web/       Astro 静态站 + Cloudflare Pages Functions
├── twikoo/    Twikoo 评论后端（Cloudflare Workers + D1 + R2）
└── android/   Android 离线写作 App
```

## web：一个站，两种读者

```mermaid
flowchart LR
  B["浏览器"] --> M["functions/_middleware.js"]
  M -->|主站会话| S["dist/ 主站构建"]
  M -->|访客会话| G["dist/__guest 访客分站"]
  M -->|未登录| L["/__auth 口令页"]
  W["/desk/ 写作台"] --> A["/api/admin/*"]
  A --> GH["GitHub 仓库"]
  GH --> CF["Cloudflare Pages 自动构建"]
  CF --> S
```

1. `functions/_middleware.js` 读 `__Host-blog_session` Cookie，用 `SESSION_SECRET` 校验 HMAC-SHA256 签名。
2. 无会话 → 由 `functions/_gate.js` 生成带内嵌 SVG 的口令页。`POST /__auth` 验口令后签发主站会话（口令正确）或访客会话（口令错误，静默）。
3. 主站会话 → `next()`，正常进入 Astro 静态页面与写作台 API。
4. 访客会话 → 只允许 `/api/twikoo`，其余改写去 `dist/__guest`；访客构建里没有被标记「对访客隐藏」的文章及其媒体。
5. 写作台保存 → `/api/admin/articles` → GitHub Git Data API 一次 commit → Cloudflare Pages 重新构建。

## 构建

`pnpm build` 依次执行：

- `astro build` → `dist/`（主站）
- `pagefind --site dist` → 主站全文搜索索引
- `node scripts/build-guest.mjs` → `GUEST_BUILD=1 astro build` → `dist-guest/`（访客分站，之后移到 `dist/__guest/`），并删掉没被访客页面引用的媒体
- 访客构建移除整个 `desk/` 目录及主站的索引副本，仅在有可读文章时生成自己的 Pagefind 索引。全文搜索失败时只查询当前页面所带的标题与类目。

构建期还会：为文章图片生成 AVIF / WebP 多尺寸变体（`src/utils/imageVariants.mjs`）、为 `<img>` 补 `<picture>`（`rehypeLazyImages`）、生成首屏字体 subset（`fonts-hero-subset.css`）。

## 数据都存在哪里

| 数据 | 位置 |
| --- | --- |
| 文章 | `web/src/data/blog/*.md`（frontmatter 见 `src/utils/article-schema.js`） |
| 对访客隐藏的 slug | `web/src/data/guest-hidden.json` |
| 上传的图片 / 视频 | `web/public/uploads/` |
| 书签、长文进度和最近搜索 | 当前标签页的 `sessionStorage`，主站与访客分开 |
| 未提交的写作台草稿 | 当前浏览器的 `localStorage`，退出登录后保留 |
| 评论 | Twikoo 后端的 D1 数据库，图片在 R2 |
| 登录失败计数 / 封禁 | Cloudflare KV `AUTH_BANS`（可选，缺失时 fail-open） |

没有数据库、没有自建服务器：站点是纯静态构建，写作台通过 GitHub API 写仓库，提交即触发重建。
