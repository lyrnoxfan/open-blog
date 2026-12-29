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

<details>
<summary>手机界面预览（示例文章）</summary>

| 口令页 | 我的书房 | 网页写作台 |
| --- | --- | --- |
| ![日间口令页](docs/preview-login.jpg) | ![夜间书签和续读](docs/preview-shelf.jpg) | ![书稿与访客范围筛选](docs/preview-desk.jpg) |

</details>

## 简介

Open Blog（藤笺）是一个把「写作 → 发布 → 阅读 → 评论」串成闭环的完整博客工程，文章就是仓库里的 Markdown 文件。它由三部分组成：基于 Astro 的静态站点（部署到 Cloudflare Pages，自带口令门、访客分站与网页写作台）、部署在 Cloudflare Workers 上的 Twikoo 评论后端，以及一个原生 Android 离线写作 App。

在电脑上 commit、在网页写作台编辑、或在手机 App 里写，三种方式都能创作；推送到 `main` 即自动重新构建发布。整个项目可以跑在 Cloudflare 免费额度内，适合自托管一个带访问控制的私人中文博客。

## ✨ 功能特性

**阅读体验**

- 四季刊卷首随月份和昼夜切换，支持手动翻季、触屏轻扫与方向键。可在「本季目次」与跨季「最新文章」之间切换。插画暂时无法加载时会显示内嵌山水小景。
- 文集、类目与寻章共用四季圆窗。文集支持信笺和紧凑列表，类目有线装书封，书目可按季节、月份和日期查找。
- 桌面双栏与专注阅读，支持图片画廊、摘录卡片与相关篇章。手机读到正文中段，向上回滚一点就能从底栏打开目次、调整排版、收藏或跳到留言。
- 页顶「我的书房」可按标题或 `#类目` 筛选书单，误删后可撤销最近一次移除。续读优先回到上次阅读的段落，正文结构变化时按比例定位。书签和进度只保存在当前标签页，主站与访客分开记录。
- 「寻章」支持 Pagefind 全文搜索和直达小节，也可单独搜索标题与类目。用空格组合关键词，`#` 或 `＃` 限定类目。方向键切换结果标题，`Esc` 回到输入框。全文索引不可用时保留输入并自动改查当前目录。支持 ⌘K / Ctrl K 快速跳转和 OG 分享图，主站与访客版均不生成 RSS。
- 字体用 Fontsource 自托管，普通页面不请求 Google Fonts

**私密与访问控制**

- 口令页和退出页使用随系统昼夜变化的内嵌插画，无需脚本或登录后资源。
- 全站口令门：HMAC-SHA256 签名的会话 Cookie（HttpOnly、Secure、SameSite=Lax，30 天），所有页面 `noindex`
- 访客分站：口令输错不提示，直接进入独立构建的分站；分站不含写作台与管理接口，也看不到被标记「对访客隐藏」的文章
- 限速：同一 IP 一小时内输错 5 次，之后 24 小时即使口令正确也只能进分站

**写作方式**

- `/desk/` 网页写作台：新建、编辑、删除文章，上传图片（自动转 WebP）与视频，切换「对访客隐藏」
- 写作台跟随前台的季节和纸色。点「目次」可以按标题和行号跳到原稿。新稿默认保存为草稿并对访客隐藏，取消已有文章的隐藏时会先确认。
- `Ctrl S` 或 `⌘ S` 只保存本机草稿。主动提交后通过 GitHub API 写入仓库，带 SHA 并发保护，提交触发重新部署。提交超时不会自动重试，请先同步列表核对结果。
- 同一稿件在多个标签页同时编辑、暂不恢复旧稿或浏览器不支持 Web Locks 时，继续写会另存本机副本。已打开写作台但云端暂时无法读取时，可将本机稿的正文和常用属性复制到默认隐藏的新稿，自定义属性须联网核对。「文章属性」中的「丢弃本机草稿」仅移除当前本机版本。
- Android App：列表、阅读、写作全离线，联网后一键增量同步

**评论系统**

- Twikoo 客户端脚本与样式只从站内加载（`web/public/vendor/twikoo/`），保留 SRI 校验。评论服务地址仍由 `PUBLIC_TWIKOO_URL` 指定。
- 留言区进入视口才加载，失败或超时可原地重试。聚焦留言框时隐去信纸水印，支持 Markdown 格式、预览和回复。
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

**Twikoo**：`twikoo/wrangler.toml` 填入 D1 `database_id` 与 R2 公开访问地址 `R2_PUBLIC_URL`；部署成功后把 `workers.dev` 地址（推荐换成自定义域）填入 Pages 的构建环境变量 `PUBLIC_TWIKOO_URL`，等博客重新部署后评论区即生效。

**Android**：在 `android/app/src/main/java/com/example/blog/net/Auth.java` 填写站点地址与口令后再构建；口令会打进 APK，带真实口令的安装包不要公开发布。

</details>

## 🧪 测试与质量

```bash
cd web
pnpm lint          # ESLint
pnpm run sync && pnpm exec tsc --noEmit
pnpm test          # node:test 单元测试
pnpm exec playwright install chromium firefox webkit
pnpm test:build    # 使用合成文章和图片构建测试站
pnpm test:browser  # 在测试站运行浏览器回归
```

GitHub Actions 在 push 和 PR 时检查代码、类型、单元测试与双站构建。PR 还会运行合成测试站和浏览器回归，使用 Chromium 验证主要流程，并用 Firefox 和 WebKit 补测字体、图库和焦点交互。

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
