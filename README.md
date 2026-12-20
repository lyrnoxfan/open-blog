<div align="center">

# Open Blog · 藤笺

一套完整、可自托管的私人中文博客：Astro 静态站 + Cloudflare Pages Functions 访问控制与写作台 + Twikoo 评论后端 + 原生 Android 离线写作 App。

[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
![CI](https://github.com/lyrnoxfan/open-blog/actions/workflows/ci.yml/badge.svg)
![Astro](https://img.shields.io/badge/Astro-7-BC52EE?logo=astro&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.22-339933?logo=nodedotjs&logoColor=white)
![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-F38020?logo=cloudflare&logoColor=white)
![Java](https://img.shields.io/badge/Java-17-007396?logo=openjdk&logoColor=white)
![Android](https://img.shields.io/badge/Android-API_26+-3DDC84?logo=android&logoColor=white)

在线预览：<https://open-blog-demo.pages.dev>（口令 `demo`，故意输错可体验访客分站）

</div>

| 首页 | 文章页 |
| ---- | ------ |
| ![首页](docs/preview-home.webp) | ![文章页](docs/preview-post.webp) |

## 简介

Open Blog（藤笺）是一个把「写作 → 发布 → 阅读 → 评论」串成闭环的完整博客工程，文章就是仓库里的 Markdown 文件。它由三部分组成：基于 Astro 的静态站点（部署到 Cloudflare Pages，自带口令门、访客分站与网页写作台）、部署在 Cloudflare Workers 上的 Twikoo 评论后端，以及一个原生 Android 离线写作 App。

在电脑上 commit、在网页写作台编辑、或在手机 App 里写，三种方式都能创作；推送到 `main` 即自动重新构建发布。整个项目可以跑在 Cloudflare 免费额度内，适合自托管一个带访问控制的私人中文博客。

## ✨ 功能特性

**阅读体验**

- 「藤笺」视觉：暖米色信纸、由 SVG 现场生成的紫藤横幅（地址加 `?seed=数字` 可复现同一架）、朱色印章、手写日期与农历
- 深色模式为暖褐色旧信纸，返回或预渲染页面时主题保持同步
- 目次、阅读进度、字数与阅读时间、相关篇章与前后篇、随机一篇
- 移动端目次抽屉、阅读设置（字号 / 字体）、标题锚点复制、分享、⌘K 快速跳转
- 标签、归档、Pagefind 全文搜索、RSS、OG 分享图
- 字体用 Fontsource 自托管，普通页面不请求 Google Fonts

**私密与访问控制**

- 全站口令门：HMAC-SHA256 签名的会话 Cookie（HttpOnly、Secure、SameSite=Lax，30 天），所有页面 `noindex`
- 访客分站：口令输错不提示，直接进入独立构建的分站；分站不含写作台与管理接口，也看不到被标记「对访客隐藏」的文章
- 限速：同一 IP 一小时内输错 5 次，之后 24 小时即使口令正确也只能进分站

**写作方式**

- `/desk/` 网页写作台：新建、编辑、删除文章，上传图片（自动转 WebP）与视频，切换「对访客隐藏」
- 通过 GitHub Contents API 直接改写仓库，带 SHA 并发保护，保存即触发重新部署
- Android App：列表、阅读、写作全离线，联网后一键增量同步

**评论系统**

- Twikoo 客户端随仓库自带（`web/public/vendor/twikoo/`），同源加载，国内访问不依赖公共 CDN；加载失败才回退 jsDelivr / unpkg，均带 SRI 校验
- 评论区滚动到文末附近才加载，不拖慢首屏
- 后端也在仓库里（`twikoo/`），部署到 Cloudflare Workers，评论存 D1、图片存 R2，与博客共用一个 Cloudflare 账号即可

## 🧱 技术栈 / 架构

| 模块 | 技术栈 | 部署形态 |
| ---- | ------ | -------- |
| `web/` | Astro 7、TypeScript、Tailwind CSS 4、Pagefind、Cloudflare Pages Functions | 静态站 + 边缘函数（Cloudflare Pages） |
| `twikoo/` | Twikoo（`twikoo-func`）、Cloudflare Workers、D1、R2、Wrangler | Serverless 评论后端 |
| `android/` | Java 17、Markwon（原生 Markdown 渲染，无 WebView）、Gradle Kotlin DSL | Android App（minSdk 26 / target 36） |

数据流大致为：浏览器请求先经 Pages Functions 的口令门校验，正确则进入主站、错误则进入访客分站；`/desk/` 写作台经 `/api/admin/*` 调用 GitHub API 提交文章并触发重建；评论走同源 Twikoo 客户端访问 Workers 后端；Android App 通过 `/__auth` 换取会话 Cookie 后增量同步。

## 🚀 快速开始

**环境要求**：Node.js ≥ 22.22（`web/.node-version` 指定 24）与 pnpm；Android 构建另需 JDK 17 与 Android SDK。

```bash
# 1. Web 站点（本地开发）
cd web
pnpm install
pnpm dev          # 本地预览 http://localhost:4321
pnpm build        # 构建主站与访客分站，并生成各自的 Pagefind 搜索索引
pnpm preview      # 预览构建产物（不含 Functions）

# 2. 本地连同 Pages Functions 一起运行
pnpm build
npx wrangler pages dev dist --binding SITE_PASSWORD=demo --binding SESSION_SECRET=dev-secret

# 3. Android 写作 App
cd ../android
./gradlew assembleDebug   # 产物：app/build/outputs/apk/debug/app-debug.apk

# 4. Twikoo 评论后端（Cloudflare Workers + D1 + R2）
cd ../twikoo
npm install
npx wrangler login
npx wrangler d1 create twikoo   # 将输出的 database_id 填入 wrangler.toml
npm run db:init
npx wrangler r2 bucket create twikoo
npm run deploy
```

部署到 Cloudflare Pages 时，构建命令填 `pnpm run build`、输出目录 `dist`、根目录 `web`；需配置 `SITE_PASSWORD` 与 `SESSION_SECRET` 环境变量，写作台另需 `GITHUB_TOKEN`、`GITHUB_REPO`。站点配置在 `web/src/config.ts`，部署前请把其中的占位域名、作者名、评论后端地址等替换为你自己的值。完整部署步骤与各配置项说明见下文「部署要点」。

<details>
<summary>部署要点（Cloudflare Pages / Twikoo）</summary>

**Pages 环境变量**：`SITE_PASSWORD`（访问口令，必填）、`SESSION_SECRET`（会话签名密钥，用 `openssl rand -hex 32` 生成，必填）、`GITHUB_TOKEN`（写作台需要，Contents 读写权限）、`GITHUB_REPO`（`your-username/your-repo`，写作台需要）、`GITHUB_BRANCH`（可选）。

**KV 限速**：可选绑定 KV 命名空间到变量 `AUTH_BANS`，用于记录口令输错次数；未绑定则不限速，KV 异常时一律放行。

**Twikoo**：`twikoo/wrangler.toml` 填入 D1 `database_id` 与 R2 公开访问地址 `R2_PUBLIC_URL`；部署成功后把 `workers.dev` 地址（推荐换成自定义域）写入 `web/src/components/TwikooComments.astro` 的 `ENV_ID`，等博客重新部署后评论区即生效。

**Android**：在 `android/app/src/main/java/com/example/blog/net/Auth.java` 填写站点地址与口令后再构建；口令会打进 APK，带真实口令的安装包不要公开发布。

</details>

## 🧪 测试与质量

```bash
cd web
pnpm lint          # ESLint
pnpm test          # 32 条 node:test 单元测试
pnpm test:browser  # Playwright 浏览器回归（需先 npx playwright install chromium）
pnpm test:build    # 合成文章 → 完整构建 → 产物断言
```

GitHub Actions（`.github/workflows/ci.yml`）在每次 push / PR 时跑 `pnpm lint`、`pnpm test`、`pnpm build`。

## 📂 目录结构

```text
open-blog/
├── web/          Astro 博客 + Pages Functions（口令门、写作台、访客分站）
│   ├── functions/    _middleware.js 与 api/admin/*（GitHub 读写、上传、隐藏开关）
│   ├── public/       desk/ 写作台、vendor/twikoo/ 评论前端
│   └── src/          components/ layouts/ pages/ styles/、data/blog/ 文章、config.ts
├── twikoo/       Twikoo 评论后端（Cloudflare Workers + D1 + R2）
├── android/      Android 离线写作 App（Java）
└── docs/         预览截图与架构 / 部署文档
```

## 🤝 参与 / 文档

- [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## 📄 许可 / 致谢

[MIT](LICENSE)。Twikoo 前端版权归 iMaeGoo（`web/public/vendor/twikoo/2.0.17/LICENSE`），`twikoo/` 后端来自 twikoo-cloudflare（Tao Xin、Mingy），均为 MIT 许可。
