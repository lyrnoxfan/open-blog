# 安全政策

## 报告漏洞

请不要在公开 Issue 中公开漏洞细节。请通过
[GitHub Security Advisory](https://github.com/lyrnoxfan/open-blog/security/advisories/new)
私下报告，或直接联系仓库维护者。

报告时请尽量包含：受影响的文件/版本、复现步骤、影响范围，以及（如有）修复建议。
我们会在确认后尽快回复。

## 范围

- `web/`：Astro 站点、Cloudflare Pages Functions（口令门、写作台 API、访客分站）
- `twikoo/`：Cloudflare Workers 评论后端
- `android/`：Android 写作 App

自托管的部署里，请确认 `SITE_PASSWORD` 足够强、`SESSION_SECRET` 随机生成，
`GITHUB_TOKEN` 只授予目标仓库的 Contents 权限，不要把真实口令写进代码或安装包。
