# Blog Android App

原生 Android 离线写作 App（Java 17 / minSdk 26 / target 36）。使用 Markwon 原生渲染 Markdown，无 WebView。

## 构建

```bash
./gradlew assembleDebug
# 产物：app/build/outputs/apk/debug/app-debug.apk
```

首次使用前，在 `app/src/main/java/com/example/blog/net/Auth.java` 里填写：

- `SITE`：你的博客地址（如 `https://your-blog.example.com`）
- `SITE_PASSWORD`：站点口令

> 口令会编译进 APK，带真实口令的安装包请不要公开发布。
