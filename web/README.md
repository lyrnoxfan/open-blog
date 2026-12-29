# Blog Web

Astro 静态博客网站 + Cloudflare Pages Functions。完整说明见根目录 [README](../README.md) 与 [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md)、[docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)。

文章是 `src/data/blog/` 里的 Markdown，push 后自动构建发布。

```bash
pnpm install
pnpm dev          # 本地预览 http://localhost:4321
pnpm build        # 主站 + 访客分站 + Pagefind 索引
pnpm lint
pnpm test         # node:test 单元测试
```

配置在 `src/config.ts`（站点域名、作者名等），示例值全是占位符，部署前换成你自己的。评论服务地址通过构建变量 `PUBLIC_TWIKOO_URL` 设置。

写文章：在 `src/data/blog/` 下新建 `YYYY-MM-DD-标题.md`，frontmatter 参考 `2026-01-01-hello-world.md`。

MIT License，见根目录 [LICENSE](../LICENSE)。
