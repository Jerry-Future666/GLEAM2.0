# 恒熠聚声 GLEAM — 官方网站

纯静态前端站点，零依赖、零构建步骤，可直接部署到 GitHub Pages。

- 项目状态与决策记录：[PROJECT_STATE.md](PROJECT_STATE.md) ← **开发前先读这个**
- 技术方案：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 素材与内容维护指南：[docs/CONTENT_GUIDE.md](docs/CONTENT_GUIDE.md)
- 部署说明（阶段 9 才执行）：[docs/DEPLOY_GITHUB_PAGES.md](docs/DEPLOY_GITHUB_PAGES.md)

---

## 本地预览

### 方式一：一键启动（推荐）

双击项目根目录的 **`preview.cmd`**，或在终端里运行：

```bat
preview.cmd
```

它会自动查找可用的 Node 运行时（系统 Node 或 DSH 自带 Node），然后启动本地服务器：

| 访问方式 | 地址 |
| --- | --- |
| 电脑浏览器 | <http://localhost:4173/> 或 <http://127.0.0.1:4173/>（两条都可用，见下） |
| iPhone / iPad（同一 Wi-Fi） | `http://<电脑局域网IP>:4173/`（启动时会打印） |

> **`localhost` 打不开时，改用 `127.0.0.1`**
> Windows 上 `localhost` 会**先解析到 IPv6 的 `::1`**。服务器若只监听 IPv4，部分浏览器
> 在 `http://localhost:4173/` 上就会连不上（而 `127.0.0.1:4173` 正常）。
> `tools/serve.mjs` 现在默认绑**双栈地址 `::`**，IPv4 与 IPv6 一起听，两条都能通，
> 启动信息里也把两条地址都打印出来。若本机没有 IPv6，服务器会自动退回只监听 IPv4
> （此时仍建议用 `127.0.0.1`）。

常用参数：

```bat
preview.cmd -Port 5000      :: 换端口
preview.cmd -LocalOnly      :: 只允许本机访问，不暴露到局域网
```

> **双击没反应 / 黑窗口报 `No Node.js runtime found`？**
> 说明启动脚本没找到 Node 运行时。脚本会自动按以下顺序查找：
> ① PATH 上的 `node`；② `%DSH_HOME%\dsh-runtimes\...`；③ `%USERPROFILE%\.dsh\dsh-runtimes\...`；
> ④ 常见独立安装位置（`Program Files\nodejs`、`LOCALAPPDATA\Programs\nodejs`、nvm、Volta、fnm）。
> 都不存在时才需要安装 Node.js（<https://nodejs.org/>）。
>
> 那个**黑色窗口是 Windows 命令提示符**，不是网页 —— 里面显示的是启动程序的文字输出，属正常现象。

### 让手机能访问（首次需要做一次）

电脑端服务器默认监听**双栈地址 `::`**（IPv4 + IPv6 一起听，因此 `localhost` 与 `127.0.0.1` 都能打开），但 **Windows 防火墙默认会拦下手机发来的入站连接**。
用**管理员** PowerShell 执行一次即可（只需一次，规则持久）：

```powershell
New-NetFirewallRule -DisplayName "GLEAM dev preview (node 4173)" `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4173 `
  -Profile Private -RemoteAddress LocalSubnet
```

撤销：

```powershell
Remove-NetFirewallRule -DisplayName "GLEAM dev preview (node 4173)"
```

> 规则限定为**专用网络 + 本地同网段**，公共 Wi-Fi 下不生效。

### 局域网下看不到工程文档（这是有意设计）

服务器以**项目根目录**为根，根目录里有 `PROJECT_STATE.md`、`docs/`、`tools/` 和各类草稿。
一旦为手机测试开放端口，同网段任何设备都能读到这些内容。

因此服务器内置了 **LAN guard**：对**非本机来源**的请求，以下内容一律返回 404 ——

| 拦截对象 | 例子 |
| --- | --- |
| 点开头的文件与目录 | `.gitignore`、`.nojekyll`、`.git/`、`.agents/` |
| 项目文档 Markdown | `PROJECT_STATE.md`、`docs/*.md`、`content/legal/*.md`、`content/columns/_TEMPLATE.md` |
| 启动与工具脚本 | `preview.cmd`、`tools/serve.mjs`、`tools/preview.ps1` |
| 指定目录 | `/docs/`、`/tools/`、`/content/legal/` |

> **专栏正文是例外**：`content/columns/<slug>.md` 是**网站内容**，不是项目文档。
> 手机通过局域网阅读正文时必须能取到它，因此服务器单独放行这一种路径；
> 专栏模板 `_TEMPLATE.md` 仍然被拦截。

**网站本体不受影响**：`.html` / `.css` / `.js` / `content/*.json`（搜索索引）/ 图片 / 字体 / 音视频全部正常提供。

需要从手机查看文档时，可临时关闭：`preview.cmd -Port 4173 --allow-docs`（`preview.cmd` 会把参数透传给服务器）。

### 方式二：直接调用 Node

```bat
node tools\serve.mjs
node tools\serve.mjs --port 5000
node tools\serve.mjs --host 127.0.0.1
node tools\serve.mjs --allow-docs        :: 关闭 LAN guard（不推荐）
```

### 方式三：使用 Python（备用）

```bat
python -m http.server 4173 --directory .
```

> ⚠️ 备用方式基于 `http.server`，**不支持 HTTP Range 请求**，因此网页内视频的播放与拖动进度可能失效。
> 需要测试视频、尤其是 iPhone Safari 上的表现时，请使用方式一或方式二。

### 为什么需要本地服务器，不能直接双击 HTML？

- 页面通过 `fetch()` 读取 `content/*.json` 内容文件，`file://` 协议下会被浏览器拦截
- 原生 ES Module 在 `file://` 下同样无法加载
- 本地服务器更接近 GitHub Pages 的真实环境

---

## 目录结构概览

```
GLEAM项目/
├─ PROJECT_STATE.md        项目状态与决策记录（唯一状态来源）
├─ preview.cmd             一键本地预览
├─ index.html              首页
├─ .nojekyll               告知 GitHub Pages 跳过 Jekyll 处理
├─ news/ columns/ works/ book/ music/ about/ help/ privacy/ disclaimer/ terms/
│                          各内容页（news→columns→works→book→music→about→help
│                          即菜单顺序；privacy 等为页脚法务页）
├─ assets/
│  ├─ css/                 设计系统样式（tokens / base / layout / components / pages）
│  ├─ js/                  站点脚本（modules/ 为功能模块）
│  ├─ fonts/               自托管字体
│  ├─ images/              分类图片素材
│  └─ video/               视频素材
├─ content/                内容数据（与程序逻辑分离，日常维护主要改这里）
│  ├─ site.json            站点信息、导航、外链
│  ├─ works.json           作品集
│  ├─ columns.json         专栏索引 + content/columns/*.md 正文
│  ├─ music.json           《盛世》及创作信息
│  ├─ team.json            团队介绍
│  └─ legal/               隐私政策、免责声明正文
├─ tools/                  本地开发工具（不参与线上站点）
│  └─ region-art.py        首页七个版块的图案生成器（改图案改这里，别手改 HTML）
└─ docs/                   项目文档
```

---

## 开发约定（简版）

1. 所有路径使用**相对路径**，确保站点放在 `https://<用户>.github.io/<仓库名>/` 子目录下也能正常工作。
2. 素材文件名使用小写英文 + 连字符，例如 `gleam-book-keyvisual-01.jpg`。
3. 新增作品 / 文章 / 素材只改 `content/` 下的数据文件与对应素材目录，不必改动页面结构。
4. 未经用户确认，不替换核心视觉素材、不新增产品功能。

详见 [docs/CONTENT_GUIDE.md](docs/CONTENT_GUIDE.md)。
