# Changelog

## 未发布

- 更新网页口令页、四季卷首、个人书房和手机阅读工具，支持收藏与长文续读。
- 写作台新增原稿目次和本机保存快捷键，新稿默认对访客隐藏。
- 全文搜索不可用时改查标题与类目。Twikoo 客户端只使用站内资源，加载超时可重试。
- PR 增加类型检查、合成站点构建和浏览器回归。

## 2026-12-20

- 同步 AstroPages 最新代码：文章校验与原子写入、隐藏名单、文章大小上限、缓存与安全响应头
- UI：移动端目次抽屉、阅读设置（字号 / 字体）、章节锚点复制、分享、⌘K 快速跳转
- 图片变体（AVIF / WebP）、首屏字体 subset 与 `font-display: block`
- 升级 Twikoo 客户端到 2.0.17；新增 `web/tests/` 与 GitHub Actions CI
- 补充 MIT LICENSE、贡献指南、安全政策、Issue / PR 模板与 `.env.example`
- Android：修正 Gradle 仓库配置，补 Gradle wrapper

## 2026-11-28

- 重写 README 为产品级文档
- 修复 Twikoo 最新评论的 SQL 语法错误与分支逻辑颠倒

## 2026-10-22

- 初始开源：Astro 博客 + Pages Functions（口令门、访客分站、写作台）+ Twikoo 评论后端 + Android 写作 App
