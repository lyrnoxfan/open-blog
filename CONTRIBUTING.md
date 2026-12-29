# 参与贡献

欢迎提 Issue 和 Pull Request。提交前先读一下这份约定：

1. **先搜一下已有 Issue**，避免重复。
2. **Bug 报告**请写明：复现步骤、期望结果、实际结果、环境（Node / pnpm / 浏览器）。
3. **Pull Request**：一个 PR 只做一件事，说明「为什么」和「改了什么」。
4. 不要提交任何真实口令、Token、`.env` 或带真实口令的 Android 安装包。

## 本地验证

```bash
cd web
pnpm install
pnpm lint
pnpm run sync && pnpm exec tsc --noEmit
pnpm test          # node:test 单元测试
pnpm build         # astro build + Pagefind + 访客分站
pnpm exec playwright install chromium firefox webkit
pnpm test:build    # 用合成文章和图片构建隔离测试站
pnpm test:browser  # 在上一步生成的站点上运行 Playwright 回归
```

Android 与 Twikoo 的本地运行方式见根目录 README 的「快速开始」。

## 代码风格

- 提交信息用 `feat:` / `fix:` / `docs:` / `style:` / `chore:` 前缀，中文描述即可。
- 不引入不必要的依赖；改 UI 时请保留 `prefers-reduced-motion` 与键盘可访问性。
- 修改 `web/src/data/blog/` 以外的内容和配置时，请确认没有把私人信息带进来。
