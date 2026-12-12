# RA博客 Android APP

芮傲（RalpRong / RA）个人博客的 Android 版：原生 WebView 加载线上最新版博客，内容随网页自动更新；无网时用内置副本离线兜底。

- 包名：com.ralprong.rablog
- 应用名：RA博客
- 版本：1.2 (versionCode 3)，minSdk 24（Android 7.0+），targetSdk 34
- 内容更新逻辑：每次启动优先加载线上 https://ralphrong1231-ai.github.io/android-framework-study/ （主文档 no-cache 校验最新，静态资源走 WebView 缓存），博客更新后 APP 自动拿到新内容，无需重新打包；无网络/加载失败/弱网超时回退内置 assets/index.html 离线副本；页面顶部下拉可刷新。进度存 WebView localStorage（线上与离线副本为不同 origin，进度互不共享）
- 特性：JavaScript + DOM storage 开启、返回键 WebView 内后退、外部链接走系统浏览器、深色赛博霓虹主题（#050510 / #22d3ee）、RA 霓虹图标

## 构建

工具链在 ~/workspace/android-tools/（Temurin JDK 17 + Android SDK platform 34 / build-tools 34.0.0）。
注：sdkmanager 因环境代理鉴权无法直连，platform/build-tools 是从 dl.google.com 官方 zip 手动解压安装的。

仅当需要刷新离线兜底副本或改 APP 本身时才重新打包：

```bash
cp ~/workspace/goals/android-framework-study-plan/hidden_files/github-site/index.html assets/index.html
./build.sh
```

build.sh 手动走 aapt2 compile/link → javac → d8 → zipalign → apksigner。
签名 keystore：rablog.keystore（别名 rablog，密码 rablog2026），升级必须用同一 keystore 才能覆盖安装，请勿删除。

## 安装

把 RA-blog.apk 发到手机点击安装，需允许「未知来源/外部来源」安装。自签名包，Play 商店外分发正常现象。
