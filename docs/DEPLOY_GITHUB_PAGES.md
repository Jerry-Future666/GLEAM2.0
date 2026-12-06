# 部署到 GitHub Pages

> ⚠️ **本阶段不执行部署。**
> 只有项目在本地完成并通过用户确认后，才按本文档操作。
> 未经用户明确要求，不修改远程仓库、不进行正式部署。

---

## 1. 部署前检查清单

- [ ] 本地预览已通过用户验收（桌面端 + iPhone Safari 真机）
- [ ] 所有占位内容已替换（隐私政策、免责声明、简介文字）
- [ ] 素材已压缩，仓库总体积远低于 1GB，无单文件超过 100MB
- [ ] 所有引用路径为相对路径，无 `/assets/...` 这类根路径
- [ ] `.nojekyll` 文件存在
- [ ] 404 页面已就位
- [ ] 页面标题与描述（SEO）已填写
- [ ] 无控制台报错，无失效链接

---

## 2. 为什么本项目适合 GitHub Pages

| 判断项 | 结论 |
| --- | --- |
| 是否纯静态（HTML/CSS/JS） | ✅ 是 |
| 是否需要服务端运行时 | ✅ 不需要 |
| 是否需要 npm 构建 | ✅ 不需要，仓库根目录即发布内容 |
| 是否需要数据库或密钥 | ✅ 不需要 |
| 是否依赖服务器端重定向 | ✅ 不依赖，目录 + `index.html` 即可 |
| HTTPS | ✅ GitHub Pages 自动提供 |
| 自定义 404 页 | ✅ `404.html` 原生支持 |
| 自定义域名 | ✅ 可后续配置 |

**结论：本项目可以直接部署到 GitHub Pages。**

---

## 3. GitHub Pages 官方限制（需知悉）

来自 GitHub 官方文档（2026-09 核对）：

| 项目 | 限制 |
| --- | --- |
| 源仓库大小 | 建议 ≤ 1 GB |
| 发布站点大小 | ≤ 1 GB |
| 单次部署构建时长 | 超过 10 分钟会超时 |
| 带宽 | **软**限制 100 GB / 月 |
| 构建次数 | **软**限制 10 次 / 小时（使用自定义 GitHub Actions 工作流时不适用） |
| 账号站点数量 | 每个账号只能有一个用户/组织站点 |

**用途条款**：GitHub Pages 不允许作为「以商业交易为主要目的」的免费托管使用。
若本站未来直接用于售卖作品、音乐或提供付费服务，需要改用其他托管方案。

参考：
- [What is GitHub Pages?](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

---

## 4. 两种站点地址与影响

| 类型 | 地址形式 | 说明 |
| --- | --- | --- |
| 项目站点 | `https://<用户名>.github.io/<仓库名>/` | 默认方案，仓库可任意命名 |
| 用户站点 | `https://<用户名>.github.io/` | 仓库必须命名为 `<用户名>.github.io` |

本项目全部使用相对路径，**两种形式都无需改代码**。

---

## 5. 部署步骤（待阶段 9 执行）

### 5.1 准备 Git 环境

当前开发机**未安装 Git**，需要先解决（三选一）：

1. 安装 Git for Windows：<https://git-scm.com/download/win>
2. 安装 GitHub Desktop：<https://desktop.github.com/>
3. 在 GitHub 网页端直接上传文件（适合一次性操作，不适合长期维护）

### 5.2 首次推送

```bat
git init
git add .
git commit -m "Initial commit: GLEAM official website"
git branch -M main
git remote add origin https://github.com/<用户名>/<仓库名>.git
git push -u origin main
```

### 5.3 开启 Pages

仓库 → **Settings** → **Pages**：

- Source：`Deploy from a branch`
- Branch：`main`，目录选 `/ (root)`
- 保存后等待 1–2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`

### 5.4 后续更新

```bat
git add .
git commit -m "更新说明"
git push
```

推送后 GitHub 会自动重新发布，通常 1 分钟内生效。

> 缓存提示：如果更新后看不到变化，用 `Ctrl + F5` 强制刷新，或等待 CDN 缓存过期。

---

## 6. 部署后验证

- [ ] 首页、作品、GLEAM BOOK、音乐、专栏、关于、隐私、免责声明全部可打开
- [ ] 直接访问 `https://<地址>/works/`（带斜杠）与 `/works`（不带斜杠）都能打开
- [ ] 随机访问一个不存在的地址，显示自定义 404 页
- [ ] 图片、字体、音视频全部加载成功（F12 无 404）
- [ ] iPhone Safari 真机打开，无布局错位、视频可播放拖动
- [ ] 分享链接到社交平台时缩略图与描述正确

---

## 7. 已知风险

| 风险 | 处理 |
| --- | --- |
| 当前开发机 Shell 直连 GitHub 的 TLS 握手失败 | 部署前单独验证网络；必要时改由用户本机执行推送 |
| 素材体积超限 | 部署前做体积审计 |
| 误把私密/大体积素材提交 | 部署前检查 `.gitignore` 与 `git status` |
