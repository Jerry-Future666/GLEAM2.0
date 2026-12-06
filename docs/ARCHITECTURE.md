# 技术方案 — 恒熠聚声 GLEAM 官方网站

> 本文档说明技术架构与选型理由。状态与决策进度见 [../PROJECT_STATE.md](../PROJECT_STATE.md)。
> 任何架构调整都应先更新本文档，再动手改代码。

---

## 1. 方案对比

| 方案 | 说明 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- | --- |
| **A. 无构建步骤的多页面静态站**<br>HTML + 原生 CSS + 原生 ES Module | 手写页面，内容抽到 `content/*.json` 与 Markdown | 零依赖、零构建、改完刷新即生效；GitHub Pages 直接托管；十年后仍能打开维护；不担心依赖升级与安全漏洞 | 页头页脚需要在各页面复用同一份代码（靠 JS 注入或模板约定）；没有自动压缩 | ✅ **推荐** |
| B. 静态站点生成器（Astro / Eleventy） | 用 Node 构建，输出静态 HTML | 模板复用、自动优化、生态完善 | 需要在本机安装 Node 与 npm 依赖；多一层构建与版本维护；构建产物与源码两套结构，维护门槛更高 | ⏸ 备选，见 §9 |
| C. 单页应用（SPA + 前端路由） | 一个 HTML + 前端路由 | 页面切换无跳转 | 首屏慢、SEO 差、GitHub Pages 需要 404 回退技巧；对内容型官网是过度设计 | ❌ 不采用 |

**选型理由**：本项目是内容型品牌官网（图文 + 少量音视频），页面数量可控（约 8 个页面 + 若干内容详情），
没有登录、没有数据交互、没有复杂状态。方案 A 在「简单、稳定、易维护、适合 GitHub Pages」四项上全面占优，
并且**不要求用户本机安装任何开发环境**。

---

## 2. 技术栈明细

| 层 | 选择 | 说明 |
| --- | --- | --- |
| 结构 | HTML5 语义标签 | `header / nav / main / section / article / figure / footer`，利于 SEO 与无障碍 |
| 样式 | 原生 CSS，分层组织 | 不使用 Tailwind / Bootstrap 等框架，避免体积与风格约束 |
| 样式特性 | CSS 自定义属性、`clamp()` 流体排版、Grid / Flexbox、`@supports` 渐进增强、`prefers-reduced-motion` | 全部为现代浏览器原生支持 |
| 脚本 | 原生 ES Module（`<script type="module">`） | 无打包器、无转译；按页面按需引入小模块 |
| 内容 | `content/*.json`（结构化数据）+ `content/**/*.md`（长文正文） | 内容与程序逻辑分离，日常维护只改这两处 |
| 依赖 | **无第三方运行时依赖** | 不引入 CDN 上的 JS 库；确有必要时把库文件放到 `assets/js/vendor/` 本地自带 |
| 构建 | **无** | 没有 `npm install`、没有打包、没有产物目录 |
| 部署 | GitHub Pages 静态托管 | 分支根目录直接发布 |

### 为什么不用 CDN 引入第三方库？

CDN 会带来三个风险：网络不可达时功能失效、版本被上游改动、隐私与合规问题。
本项目规模很小，确有需要时把文件下载到 `assets/js/vendor/` 即可。

---

## 3. 目录结构

```
GLEAM项目/
├─ PROJECT_STATE.md              项目状态与决策记录（唯一状态来源）
├─ README.md                     项目说明与本地运行方法
├─ preview.cmd                   一键本地预览（Windows）
├─ .nojekyll                     让 GitHub Pages 跳过 Jekyll 处理
├─ .gitignore
│
├─ index.html                    首页（进入区域 + 七个大版块）
├─ news/index.html               资讯（最新动态 / 公告 / 更新）
├─ columns/index.html            专栏列表（幕后 / 故事 / 弃置稿件）
├─ columns/article.html          专栏正文阅读页（按 ?slug= 加载对应 Markdown）
├─ works/index.html              作品集
├─ book/index.html               GLEAM BOOK 介绍 + 独立跳转入口
├─ music/index.html              原创纯音乐《盛世》
├─ about/index.html              团队介绍
├─ help/index.html               帮助（常见问题与声明）
├─ help/declarations.html        声明查询（按文章标题下的编号组合展示声明）
├─ privacy/index.html            隐私政策
├─ disclaimer/index.html         免责声明
├─ terms/index.html              服务条款
├─ secret/index.html             隐藏页面（Logo 五次点击彩蛋落点）
├─ 404.html                      自定义 404 页｜尚未实现
│
├─ assets/
│  ├─ css/
│  │  ├─ tokens.css              设计变量：颜色、字号、间距、圆角、缓动、层级
│  │  ├─ base.css                reset、排版基础、主题区块、减少动效、可访问性基础
│  │  ├─ layout.css              容器、页面骨架、固定导航条
│  │  ├─ components.css          菜单图标、全屏覆盖层、菜单、搜索、站点页脚
│  │  └─ pages/                  页面级样式（home / inner / secret）
│  ├─ js/
│  │  ├─ chrome.js               ★ 经典脚本：注入导航 / 覆盖层 / 页脚（阻塞执行，首帧不闪空）
│  │  ├─ site.js                 module 入口，装配各交互模块
│  │  ├─ modules/                nav-theme / nav-reveal / overlay / search / reveal / easter-egg / hero-video / markdown / columns-list / columns-article / declarations
│  │  └─ vendor/                 第三方库（本地自带，非 CDN）
│  ├─ fonts/                     自托管字体（woff2）
│  ├─ images/
│  │  ├─ brand/                  品牌标识、Logo、图标（线稿版 + 墨迹版，见 CONTENT_GUIDE）
│  │  ├─ hero/                   首页主视觉
│  │  ├─ works/                  作品素材（每个作品一个子目录）
│  │  ├─ book/                   GLEAM BOOK 相关
│  │  ├─ music/                  《盛世》相关
│  │  ├─ columns/                专栏配图
│  │  ├─ team/                   团队与成员
│  │  └─ og/                     社交分享缩略图（1200×630）
│  ├─ audio/                     音频素材
│  └─ video/                     视频素材（首屏背景：hero-day / hero-day-to-dusk / hero-dusk）
│
├─ content/                      ★ 日常内容维护只改这里
│  ├─ site.json                  站点信息、导航、外链、页脚、SEO 默认值（说明性镜像，见下）
│  ├─ works.json                 作品集数据
│  ├─ columns.json               专栏索引与分类
│  ├─ declarations.json          文章声明登记表（编号 → 声明条目）
│  ├─ columns/*.md               专栏正文（一篇一个文件）
│  ├─ music.json                 《盛世》曲目与创作信息
│  ├─ team.json                  团队介绍与成员
│  └─ legal/
│     ├─ privacy.md              隐私政策正文
│     └─ disclaimer.md           免责声明正文
│
├─ tools/                        本地开发工具（不会影响线上站点）
│  ├─ serve.mjs                  零依赖本地静态服务器
│  ├─ preview.ps1                预览启动脚本（自动查找 Node 运行时）
│  ├─ prepare-logo.py            Logo 素材预处理（线稿版 / 墨迹版）
│  ├─ trace-intro.py             开场动画的勾勒线生成器
│  └─ region-art.py              ★ 首页七个版块的图案生成器（写回 index.html，幂等）
│
└─ docs/
   ├─ ARCHITECTURE.md            本文档
   ├─ CONTENT_GUIDE.md           内容与素材维护指南
   └─ DEPLOY_GITHUB_PAGES.md     部署说明（阶段 9 执行）
```

**素材与内容的分离原则**：`assets/` 只放二进制素材与样式脚本，`content/` 只放文字与结构化数据。
两者通过 JSON 里的路径字段关联。

---

## 4. 路径策略（重要）

站点最终可能部署在两种地址之一：

- 项目站点：`https://<用户名>.github.io/<仓库名>/` ← **当前默认假设**
- 用户站点 / 自定义域名：`https://<域名>/`

因此：

1. **HTML 内的资源引用全部使用相对路径**（`assets/css/...`、`../assets/...`），不使用 `/assets/...` 这种根路径。
2. **JSON 内的路径统一写成「相对站点根目录」的形式**（例如 `assets/images/works/xxx/cover.jpg`、`works/`），
   由 `assets/js/modules/` 中的路径工具根据当前页面深度自动补前缀。
3. 站点根目录由脚本自身的 `import.meta.url` 推导，不写死、不依赖绝对路径。

这样同一份代码在本地、在项目子路径、在独立域名下都能正常工作，无需改配置。

---

## 5. 内容层设计

| 内容 | 存放位置 | 维护方式 |
| --- | --- | --- |
| 全站 chrome 配置（导航 / 菜单 / 快速链接 / 彩蛋 / **页脚**） | `assets/js/chrome.js` 的 `DEFAULT_CONFIG` | 改 JS 对象。**这是运行时唯一生效的位置** |
| 站点信息 / 导航 / 外链 / 页脚（说明性镜像） | `content/site.json` | 供非技术维护者查阅文案，**不参与运行** |
| 作品集 | `content/works.json` | 追加一条作品对象 + 放入素材目录 |
| 专栏文章 | `content/columns.json` + `content/columns/<slug>.md` | 追加索引条目 + 新建 Markdown 文件 |
| 文章声明 | `content/declarations.json` | 按集合与序号维护声明正文；文章索引里用 `declaration` 字段引用编号 |
| 《盛世》 | `content/music.json` | 改 JSON |
| 团队 | `content/team.json` | 改 JSON |
| 隐私政策 / 免责声明 / 服务条款 | `content/legal/*.md` | 改 Markdown |

> **为什么 chrome 配置不在 JSON 里**：`chrome.js` 是阻塞式经典脚本，必须在 HTML 解析到 `<body>` 开头时同步执行，
> 导航才能在首帧就存在、不出现「先空白再出现」的闪烁。它无法在解析前 `fetch` JSON。
> 因此导航、菜单、页脚这类 chrome 的配置以代码内对象为准；`content/site.json` 保留同名字段作为**说明性镜像**。
> 这一点是 D14 的已知实现偏差，已在 `content/site.json` 的 `_runtimeNote` 中标注。

**长文正文的三种可选方案**（需要用户确认，见 PROJECT_STATE Q2）：

| 选项 | 说明 | 评价 |
| --- | --- | --- |
| **Markdown 文件 + 自写极简渲染器** | 正文写成 `.md`，页面用约 200 行的本地渲染器转成 HTML | ✅ 推荐：写作舒服、文件干净、无外部依赖 |
| 纯 JSON 正文 | 正文写成 JSON 里的字符串数组 | 可以，但排版控制力弱，长文写作体验差 |
| 每篇手写 HTML | 一篇文章一个 HTML 文件 | 结构重复、维护成本高，不推荐 |

> 说明：Markdown 由浏览器端渲染，因此搜索引擎需要执行 JS 才能看到正文。
> 主流搜索引擎可以处理，但如果未来对 SEO 有很高要求，可以随时改用方案 B 做预渲染。

---

## 6. 视觉与设计系统（待用户提供品牌素材后落地）

- `tokens.css` 集中定义设计变量：色彩、字体族、字阶、行高、间距节奏、圆角、阴影、缓动曲线、层级。
- 页面样式只允许引用变量，不写魔法数字，保证全站一致、后续换肤成本低。
- 排版优先：以字号、字重、字距、行高、留白建立层级，而不是靠装饰元素。
- 响应式采用「移动优先 + 断点渐进」，断点数量克制（约 3 个），优先使用流体排版而非多套断点。

**视觉方向遵循用户已确认的定位**（见 PROJECT_STATE D5–D8）：
现代、高级、克制、简洁、精致、留白、电影感、品牌感、产品感、沉浸式；
避免廉价科技感、赛博朋克、霓虹色、过度粒子、复杂 3D、夸张发光。

---

## 7. 动画与交互原则

1. **服务于体验**，不做无意义动效；每个动效都要能回答「它解决了什么问题」。
2. 首选 CSS 过渡（`transform` / `opacity`），避免触发重排的属性动画。
3. 滚动入场统一用 `IntersectionObserver`，不用滚动事件频繁计算。
4. 全程尊重 `prefers-reduced-motion: reduce`，该情况下关闭位移与缩放动效。
5. 视差、景深、模糊等效果**仅在用户确认后**使用，且只用于主视觉等少量位置，不做全站铺开。
6. 动画时长与缓动曲线统一走 `tokens.css` 里的变量。

### 7.1 首屏滚动叙事（D18）的实现路线

**需求**：首屏以 GLEAM Logo 为核心，滚动时 Logo 动画随滚动进度推进，
动画完成后自然过渡到「恒熠聚声 GLEAM」及正式首页内容；全屏、极简、克制。

**浏览器支持现实**（MDN browser-compat-data 查证，2026-09）：

| 浏览器 | `animation-timeline: scroll()` 起始支持版本 |
| --- | --- |
| Chrome / Edge | 115+ |
| Safari / iOS Safari | **26+** |
| Firefox | 仅预览版，未正式发布 |

→ 纯 CSS 滚动驱动动画在 iOS 18 / iOS 25 及更早版本**完全无效**，与 D8 冲突，不能作为唯一实现。

**采用方案：JS 驱动 + CSS 变量**

```
滚动进度(0→1) → requestAnimationFrame → 写入 --hero-progress → CSS transform 消费该变量
```

| 要点 | 做法 |
| --- | --- |
| 进度计算 | 首屏容器设 `position: sticky`，用 `getBoundingClientRect()` 计算进入视口的进度，映射到 `0–1` |
| 性能 | 只在滚动事件里打标记，实际计算放进 `requestAnimationFrame`，避免每帧多次触发 |
| 渲染 | 只写入一个 CSS 自定义属性，实际动画由 `transform` / `opacity` 完成，不触发重排 |
| 移动端地址栏抖动 | 用 `100svh` / `dvh`，避免 `100vh` 导致的进度跳变 |
| 降级 | 无 JS 或 `prefers-reduced-motion: reduce` 时，直接呈现终态（完整 Logo + 标题） |
| 渐进增强 | `@supports (animation-timeline: scroll())` 内可选用原生时间轴，但不作为依赖 |
| 滚动长度 | 建议约 150vh（可调整），动画**可逆**，向上滚动可回放 |

**素材依赖**：可实现哪些动画取决于 Logo 的素材格式——
SVG（可拆分 `<g>` / `<path>`）支持描边生长、分解汇聚等；位图（PNG/JPG）只能做透明度、缩放、位移、模糊。

### 7.2 首屏动画方案变更记录

| 时间 | 曾评估的方案 | 结论 |
| --- | --- | --- |
| 2026-09-26 | 纯 CSS 滚动驱动动画（`animation-timeline: scroll()`） | ❌ 放弃：iOS Safari 需 26+ 才支持，与 D8（照顾 iPhone Safari）冲突 |
| 2026-09-26 | 滚动驱动 Logo 动画**视频**（`video.currentTime` 拖动） | ❌ 放弃：透明背景无法用 H.264 MP4 承载（会显示黑底）；iOS 对 `currentTime` 写入限流会掉帧；且原视频素材已不可用 |
| 2026-09-26 | **图像序列 + `<canvas>`**（把动画导出成 N 张 WebP，按滚动进度切帧） | ⏸ 备用：若将来重新获得动画视频或帧序列，这是最可靠的路线（Apple 官网滚动动画的同款做法），本机无 ffmpeg 时需用户自行导出帧 |
| 2026-09-26 | **基于 Logo 图片的 CSS 滚动动画（JS 驱动进度 → CSS 变量）** | ✅ **当前采用**：零依赖、全平台可用（含 iPhone Safari）、透明底 PNG/WebP 原生支持、无需任何转码步骤 |

**当前首屏的实现约束**（供后续开发遵守）：

1. 动画进度由 JS 计算并写入 CSS 自定义属性，样式侧只消费变量，不重复实现逻辑。
2. 只动画 `transform` 与 `opacity`（外加 `filter: blur()` 用于景深效果，需实测性能）。
3. 位图素材必须按 2× 分辨率准备，避免全屏放大发虚。
4. 深色模式切换时，Logo 素材需保证在两种底色上都可见（提供深浅两版，或确认 Logo 为单色后使用滤镜处理）。
5. 无 JS 与 `prefers-reduced-motion: reduce` 两种情况下，直接呈现动画终态。

### 7.3 首屏的两项已实现机制（2026-10-06）

**① 背景视频轮换** —— `assets/js/modules/hero-video.js`（D82–D86、D93–D96）

| 要点 | 做法 |
| --- | --- |
| 时段 | 纯时间函数：`06:00–18:00` 白天循环 / `18:00` 这一分钟播**转场一次** / 其余时间黄昏循环 |
| 0.5 倍速 | **必须常驻两道保险**：`playing`（起播之后再落一次）+ `ratechange`（被改回就压回）。只在起播**之前**设值会被浏览器在起播那刻复位成 1 —— 这正是 D103 修掉的缺陷 |
| 出场顺序 | 背景就绪（视频出画面，或判定不播视频）时给 `<html>` 打 `data-hero-ready`，Logo 与文字据此才缓缓浮现（1400ms，延迟 400 / 650ms）；另有 2.5 秒硬兜底 |
| 时区 | `epoch + 8h` 后取 UTC 时 / 分，**不依赖访问者设备时区**（海外访客同样按北京时间轮换） |
| 换段 | 两个 `<video>` 交替承载；新层先出画面（首帧可解码或已起播）再交叉淡化，旧层等淡出结束才释放 |
| 转场只播一次 | 该层 `loop = false`，`ended` 立刻切黄昏；另有「同一天只播一次」的日期标记兜底，避免复查时重播 |
| 切点精度 | 除每分钟复查外，另有一个精确瞄向 `06:00` / `18:00` 的边界定时器 |
| 失败降级 | 自动播放被拒 / 网络失败 / 解码失败 → 安静退回纯白底 + Logo；失败过的时段不反复重试 |
| 无障碍与省流量 | `prefers-reduced-motion: reduce` 与 `navigator.connection.saveData` 下**完全不加载** |
| 本地预览 | 地址栏加 `?hero=day` / `?hero=dayToDusk` / `?hero=dusk` 强制某一段，便于验收 |

**② 首屏导航让位** —— `assets/js/modules/nav-reveal.js`（D97–D99）

| 要点 | 做法 |
| --- | --- |
| 首帧即隐藏 | `index.html` 的 `<html>` 上写 `data-nav-away`，CSS 取 `opacity: var(--nav-reveal, 0)`；不依赖脚本执行时机，不会「先闪出来再消失」 |
| 与滚动同步 | 滚动进度写入 `--nav-reveal`（0→1，首屏滑走 55% 时完全就位），**只做透明度** |
| 不做位移 | 导航内含正在做「聚拢 → 转 X」的菜单图标；D67 那次 iOS 图层错位正是「祖先带变化的 transform」引起，这里从结构上避开 |
| 隐藏时 `inert` | 不透明度为 0 的按钮仍可被 Tab 聚焦、被点到；`inert` 把它移出交互与无障碍树 |
| 兜底 | `chrome.js` 安全网：1.5 秒内模块未接管就撤掉 `data-nav-away`，导航不会永远消失 |
| 生效范围 | 仅首页带该标记（其余 9 个页面导航照常常驻）；覆盖层打开时强制完全可见可用 |

---

## 8. 移动端与 iPhone Safari 专项（用户明确要求）

| 风险点 | 处理方式 |
| --- | --- |
| `100vh` 在移动端地址栏遮挡下不准 | 使用 `100svh` / `100dvh`，配合 `min-height` 回退 |
| 刘海与圆角遮挡内容 | `viewport-fit=cover` + `env(safe-area-inset-*)` |
| 毛玻璃效果 | `-webkit-backdrop-filter` 与 `backdrop-filter` 同时书写 |
| 视频自动播放被拦截 | `playsinline` + `muted` + 脚本调用 `play()`。**不提供播放控件**（首屏背景视频，纯装饰），被拒绝时不报错、不显示空视频框，安静退回纯白底 + Logo；见 `hero-video.js` |
| 视频无法拖动进度 | 本地预览服务器必须支持 HTTP Range 请求（`tools/serve.mjs` 已实现；已实测视频请求返回 `206 Partial Content`） |
| 点击态与 300ms 延迟 | 用 `:active` 与 `touch-action` 处理，不使用已废弃的 `fastclick` 方案 |
| 字体渲染与字号 | `-webkit-text-size-adjust: 100%`，正文不小于 16px，避免 iOS 自动放大 |
| 图片体积 | 使用 WebP / AVIF，配合 `width`/`height` 属性与 `loading="lazy"` 防止布局跳动 |
| 真机测试 | 本地服务器默认监听 `0.0.0.0`，用 iPhone 通过局域网 IP 直接访问 |

---

## 9. 备选升级路径

如果未来内容量显著增长（例如专栏上百篇、需要全文检索或自动生成站点地图），
可以从方案 A 平滑迁移到 **Eleventy（11ty）**：目录结构与 Markdown 文件可以直接复用，
只增加一层构建配置。**当前不引入**，因为它要求用户本机安装 Node 与依赖，收益与成本不匹配。

---

## 10. 风险与限制（需用户知悉）

| 风险 | 说明 | 缓解方式 |
| --- | --- | --- |
| 视频体积 | GitHub Pages 有仓库建议 ≤1GB、发布站点 ≤1GB 的限制；GitHub 对单文件 >50MB 会警告、>100MB 会拒绝 | 已采用**仓库内视频**（两段 <10MB、一段 17.6MB，单文件均远低于限制；见 Q4 / D88）。首屏只加载当前时段那一段。本机无 ffmpeg，压缩需用户侧处理（L2） |
| 字体授权 | 中文 Web 字体文件很大（未子集化常达数 MB），且商用字体有授权限制 | 采用开源字体（如思源黑体）并做子集化，或由用户提供已授权的字体文件（Q3） |
| GitHub Pages 用途条款 | GitHub Pages 不允许用于以商业交易为主的网站 | 若官网将来直接售卖作品或音乐，需要改用其他托管 |
| 本机未安装 Git | 无法在开发机上执行 `git push` 完成部署 | 阶段 9 前安装 Git 或使用 GitHub Desktop / 网页上传（Q9） |
| 沙箱网络限制 | 当前 Shell 直连 GitHub 的 TLS 握手失败（harness 代理正常） | 部署阶段单独验证网络通路 |
| 无 JS 环境 | 页面导航与内容由 JS 注入，禁用 JS 时体验降级 | 关键信息（品牌名、简介）保留在 HTML 里；这是方案 A 的已知取舍 |
