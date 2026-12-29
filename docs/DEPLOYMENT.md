# 部署与配置

## 1. Cloudflare Pages（web/）

- Git 连接仓库；Root directory：`web`
- Build command：`pnpm run build`
- Build output directory：`dist`
- Node 版本由 `web/.node-version`（24）指定

在项目设置的 Environment variables 里配置：

| 变量 | 必需 | 说明 |
| --- | :---: | --- |
| `SITE_PASSWORD` | ✅ | 全站访问口令；口令的 SHA-256 前 8 字节写进会话签名，换口令旧会话全部失效 |
| `SESSION_SECRET` | ✅ | 会话 HMAC 密钥（`openssl rand -hex 32`） |
| `GITHUB_TOKEN` | 写作台 | Contents 读写权限的 GitHub Token |
| `GITHUB_REPO` | 写作台 | `your-username/your-repo` |
| `GITHUB_BRANCH` | — | 目标分支，省略用仓库默认分支 |
| `PUBLIC_TWIKOO_URL` | 评论功能 | 构建时填写 Twikoo Worker 的完整地址，或配置同源代理后填写 `/api/twikoo` |
| `TWIKOO_PROXY_SECRET` | — | 使用 `/api/twikoo` 同源代理时的共享密钥 |
| `TWIKOO_UPSTREAM` | — | 同源代理的上游地址（如你的 Twikoo Worker） |
| `PUBLIC_GOOGLE_SITE_VERIFICATION` | — | Google 站长验证 |

可选：在 Settings → Bindings 添加 KV Namespace，变量名 `AUTH_BANS`。用于登录失败限速与封禁；未绑定或 KV 异常时一律放行。

`.env.example` 有同样的变量清单，可复制为 `.env.local` 在本地开发用（不要提交）。

## 2. Twikoo 评论后端（twikoo/）

见 `twikoo/README.md`：`wrangler d1 create twikoo` → 填 `wrangler.toml` 的 `database_id` → `npm run db:init` → `wrangler r2 bucket create twikoo` → `npm run deploy`。
然后：

- 把 `twikoo/wrangler.toml` 的 `R2_PUBLIC_URL` 改成你的 R2 公开域名
- 在 Pages 的构建环境变量 `PUBLIC_TWIKOO_URL` 中填写 Worker 地址
- 重新部署 web

如需启用同源代理，设置 `TWIKOO_PROXY_SECRET` / `TWIKOO_UPSTREAM`，并将 `PUBLIC_TWIKOO_URL` 设为 `/api/twikoo` 后重新构建。

## 3. Android App（android/）

在 `android/app/src/main/java/com/example/blog/net/Auth.java` 填 `SITE` 和 `SITE_PASSWORD`，然后：

```bash
cd android
./gradlew assembleDebug
```

口令会打进 APK，带真实口令的安装包不要公开发布。

## 4. 站点配置

编辑 `web/src/config.ts`：域名、作者、标题、描述、页面大小等。部署前把示例域名和作者名换掉。
