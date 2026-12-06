# 内容与素材维护指南

> 日常更新网站**只需要改 `content/` 目录和往 `assets/` 里放素材**，不需要改页面代码。
> 每次维护完成后，用 `preview.cmd` 本地预览确认效果。

---

## 1. 素材命名与放置规则

### 命名规则

- 全部使用**小写英文 + 连字符**：`gleam-book-keyvisual-01.jpg`
- 不使用空格、中文、大写字母、括号
- 同一组素材用编号保持顺序：`-01`、`-02`、`-03`
- 每个作品/每篇文章一个独立子目录

### 放置位置

| 素材类型 | 放置目录 | 建议规格 |
| --- | --- | --- |
| 品牌标识、Logo、图标 | `assets/images/brand/` | SVG 优先；PNG 需 2x |
| 首页主视觉 | `assets/images/hero/` | 宽 2560px 以内，WebP/AVIF |
| 作品素材 | `assets/images/works/<作品slug>/` | 封面 16:9 或 4:3，长边 ≤2560px |
| GLEAM BOOK 素材 | `assets/images/book/` | 同上 |
| 《盛世》素材 | `assets/images/music/` | 封面建议 1:1，≥1000px |
| 专栏配图 | `assets/images/columns/<文章slug>/` | 长边 ≤2000px |
| 团队与成员 | `assets/images/team/` | 头像建议 1:1，≥600px |
| 社交分享缩略图 | `assets/images/og/` | 固定 1200×630 |
| 音频 | `assets/audio/` | MP3 / M4A |
| 视频 | `assets/video/` | MP4（H.264）优先，兼容性最好 |

### 素材体积注意事项

GitHub 对单个文件 **超过 50MB 会警告，超过 100MB 会拒绝**，仓库整体建议不超过 1GB。
因此：

- 图片上传前请压缩（推荐 WebP，质量 80 左右）
- 视频请控制在几十 MB 以内，或考虑放到外部平台后嵌入
- **如果需要处理的素材体积较大，先告诉助手，不要直接塞进仓库**

### 首页进入区域的背景视频（文件名是「契约」）

> **当前状态（2026-10-06 第 15 批）：这段视频已按用户要求「临时撤下」**，
> 首屏改成纯白底 + 单个 Logo。素材与全部代码都还在。
> 恢复方法：`index.html` 里搜「〔临时撤下〕」，去掉两处的注释符号即可（见 PROJECT_STATE D109）。
> 下面这些素材要求依然有效，恢复后即按此生效。

首屏（Logo 版块）的背景是三段实拍视频，**按北京时间自动轮换**，一律 **0.5 倍速**。
换素材时**只需用同名文件替换** `assets/video/` 下的文件，不需要改任何代码：

| 文件名 | 播放时段（北京时间） | 播放方式 |
| --- | --- | --- |
| `hero-day.mp4` | 06:00–18:00 | 循环 |
| `hero-day-to-dusk.mp4` | 18:00 起 | **只播一次**，播完立刻接黄昏 |
| `hero-dusk.mp4` | 转场播完 → 次日 06:00 | 循环 |

次日 06:00 直接切回白天素材，**不再有转场**；若打开页面时已经过了转场那一刻，
直接从黄昏开始（转场只在它该出现的那个时间点播一次）。

要求与注意：

- **不要改文件名**。时段与文件的对应关系写在 `index.html` 的 `data-video-*` 属性里，
  脚本按属性选段；改了文件名就要同时改 HTML。
- 建议 **H.264 编码的 MP4**（兼容性最好，iPhone Safari 也能播）。
- 素材**一律静音播放**，带不带音轨都听不到声音，但音轨会占体积，建议导出时去掉。
- 建议 **1920×1080 及以上**，并且**同时准备一个竖屏版本**——
  首屏是满屏铺满（`object-fit: cover`），1280×720 的横幅素材在手机竖屏下
  只显示画面中间约三分之一宽度，两侧会被裁掉。
- 想调整轮换时间点或播放速度，改 `assets/js/modules/hero-video.js` 顶部的
  时段判定与 `PLAYBACK_RATE`（当前 0.5）。
- **想立刻看另外两段素材**（不必等到那个时间点）：在地址栏加参数即可，
  例如 <http://localhost:4173/?hero=day> 、`?hero=dayToDusk` 、`?hero=dusk`。
  不写参数时按北京时间自动选段（`?hero=dayToDusk` 同样只播一次后接黄昏）。
- 视觉强度由 `assets/css/tokens.css` 里的这几个变量控制，改一处即可整体调整。
  柔光目前是**很轻的一档**（用户要求「一点点」），而且 **Logo 与文字分开调**：

  | 变量 | 管什么 | 当前值 |
  | --- | --- | --- |
  | `--c-hero-glow` | Logo **背后**那片径向柔光（面）| `0.12` |
  | `--c-hero-logo-halo` | **Logo 图形**笔画的外发光 | `0.30` |
  | `--c-hero-wordmark-halo` | **「恒熠聚声」文字**的外发光 | `0.45` |
  | `--hero-halo-blur` | 两者共用的扩散半径 | `12px` |

  文字那一个**故意比 Logo 高**：细笔画的总光量本来就比 Logo 那圈粗轮廓少，
  取同一个数时文字看起来会偏暗、像贴在背景上。想更弱就往 0 调（0 = 完全关掉），
  想更明显就往 0.40 / 0.70 / 16px 调。
- 首屏的出场顺序（先背景、后文字）由 `assets/css/tokens.css` 的
  `--t-hero-enter` / `--hero-enter-delay` / `--hero-enter-delay-text` 控制；
  触发信号是 `hero-video.js` 写在 `<html>` 上的 `data-hero-ready`。

### 品牌 Logo 与「恒熠聚声」字：两个版本，各有各的用处

`assets/images/brand/` 下的 Logo 与文字各有**两个生成版本**，由
`tools/prepare-logo.py` 从原图一次性产出（**原图不覆盖、不删除**）：

| 版本 | 文件名 | 白纸区域 | 用在哪里 |
| --- | --- | --- | --- |
| 线稿版 | `gleam-logo-mark.png`、`gleam-wordmark-zh.png` | 只抠掉**轮廓之外**的白底，轮廓内部的白色**保留** | 导航条（浅色底；深色底上图形也完整） |
| 墨迹版 | `gleam-logo-mark-ink.png`、`gleam-wordmark-zh-ink.png` | **所有**白色（含笔画内部）都透明，只留黑色笔画 | 首页进入区域（压在视频上，背景从笔画中间透出来） |

- 换 Logo / 文字素材：把新图放进 `assets/images/brand/`（文件名带「恒熠聚声」四个字，
  或含 `logo`），然后运行 `python tools/prepare-logo.py`，两个版本会一起重新生成。
- **两个版本不要互换**：墨迹版放进导航条，深色背景下会看不见；
  线稿版压在视频上，笔画中间会挡住背景素材。
- 首页进入区域的版式（Logo 偏大、文字紧贴其下、两者等宽）由
  `assets/css/tokens.css` 的 `--hero-lockup-w` / `--hero-lockup-gap` 控制。

### 未经确认不得替换

核心视觉素材（Logo、主视觉、字体）由用户提供，助手不会擅自替换或使用替代素材占位发布。

---

## 2. 新增一个作品

1. 在 `assets/images/works/` 下新建该作品的目录，例如 `works/my-project/`，放入封面等素材。
2. 打开 `content/works.json`，在 `items` 数组里追加一个对象：

```json
{
  "slug": "my-project",
  "title": "作品名称",
  "subtitle": "一句话定位",
  "year": "2026",
  "category": "互动叙事",
  "cover": "assets/images/works/my-project/cover.webp",
  "coverAlt": "作品封面：……",
  "summary": "列表页显示的一段摘要。",
  "body": [
    "第一段正文。",
    "第二段正文。"
  ],
  "tags": ["互动叙事", "原创"],
  "links": [{ "label": "前往体验", "href": "https://example.com" }],
  "featured": true,
  "order": 1,
  "status": "published"
}
```

3. 本地预览确认。

> `status` 为 `draft` 的作品不会在页面上显示，可以放心把未完成的作品先写进去。

---

## 3. 新增一篇专栏文章

1. 复制 `content/columns/_TEMPLATE.md`，重命名为**英文小写 slug**，例如 `behind-the-scenes-01.md`，
   放到 `content/columns/` 目录下。
2. 用 Markdown 写正文。模板里写好了可用的格式说明；**正文里不要再写标题**，标题在索引里。
3. 打开 `content/columns.json`，在 `items` 数组里追加索引：

```json
{
  "slug": "behind-the-scenes-01",
  "title": "文章标题",
  "category": "experience",
  "date": "2026-11-21",
  "summary": "列表页摘要，同时作为正文导语。",
  "cover": "",
  "coverAlt": "",
  "author": "GLEAM 编辑部",
  "declaration": "A12",
  "status": "published",
  "sample": false
}
```

4. `category` 取值见 `content/columns.json` 里的 `categories`：
   - `story` 创作故事
   - `discarded` 弃置稿件
   - `experience` 经验分享
   - `experiment` 实验

5. 文章地址是 `columns/article.html?slug=<slug>`；列表页会自动生成链接，不需要手写。
6. `cover` 留空时列表不显示图位；有封面时放到 `assets/images/columns/<slug>/`，路径写
   `assets/images/columns/<slug>/cover.webp`（相对站点根目录）。

> **注意**：`slug` 必须和 Markdown 文件名完全一致，否则文章打不开。

### 3.1 文章声明编号

文章标题下方会显示 `A12 声明` 这样的编号，点击进入 `help/declarations.html` 查询。

- 规则：`字母 + 1–9 的单条声明序号`，例如 `A12` = A 集 1 号 + 2 号。
- 字母与文章分类**无关**，只是声明集合的命名空间；目前只有 `A`（通用声明）。
- 声明正文登记在 `content/declarations.json`，按集合和序号维护。
- **声明正文必须由用户/法务确认**；当前文件里是明确标注的占位文本，上线前必须替换。
- 新增声明：在对应集合的 `statements` 下加一个 `"4": { "title": "...", "body": [...] }`，
  然后在文章索引里写 `"declaration": "A4"` 或与其他序号组合，如 `"A24"`。

---

## 4. 修改站点信息 / 导航 / 页脚

打开 `content/site.json`：

- `brand` — 站名、英文名、标语、简介
- `nav` — 顶部导航项（`label` 显示文字，`path` 目标路径）
- `externalLinks.gleamBook` — **GLEAM BOOK 的独立跳转地址**（用户提供后填入）
- `externalLinks.contactEmail` — 联系邮箱
- `footer` — 版权信息与页脚法律链接
- `seo` — 默认标题后缀、描述、分享图

> `path` 一律写成「相对站点根目录」的形式：`works/`、`privacy/`，**不要写 `/works/`**。
>
> ⚠️ `nav` 只是**说明性镜像**。真正生效的全屏菜单在 `assets/js/chrome.js` 的
> `DEFAULT_CONFIG.menu`（原因见 PROJECT_STATE D76：chrome.js 是阻塞式经典脚本，
> 无法在解析前读取本文件）。改菜单必须改 chrome.js，本文件同步改以免误导。
>
> **当前版块顺序（2026-10-24 第 19 批，见 PROJECT_STATE D122）**：
> 资讯 → 专栏 → 作品集 → GLEAM BOOK → 盛世 → 关于我们 → 帮助。
> 全屏菜单在此基础上**保留「首页」在最前**，共 8 项。
> 首页大版块（`index.html`）用的是同一顺序，**两处要一起改**，
> 否则会出现「菜单里有、首页里没有」这种不一致。

---

## 5. 修改《盛世》信息

打开 `content/music.json`：

- `featured` — 曲目基本信息、封面、音频/视频路径、创作故事、创作人员名单
- `credits` 元素格式：`{ "role": "作曲", "names": "某某" }`
- `audio` / `video` 留空则页面上不显示对应播放器

---

## 6. 修改团队信息

打开 `content/team.json`：

- `intro.paragraphs` — 团队介绍段落数组
- `members` — 成员数组，字段见文件内 `_memberFieldGuide`

---

## 7. 修改隐私政策 / 免责声明

正文在：

- `content/legal/privacy.md`
- `content/legal/disclaimer.md`

> ⚠️ 法律文本必须由用户确认后填写，助手不会自行拟定具有法律效力的条款。
> 当前目录内为结构占位，**上线前必须替换为正式文本**。

**「帮助」页（`help/index.html`）** 已按用户要求建好骨架：内含「常见问题」与「声明」两个小标题，
条目与正文目前是占位框。正式文案到位后建议只做**摘要 + 跳到上面三个法务页**，
不要在帮助页再维护一份全文副本 —— 两份必定会走样。

---

## 8. 首页七个版块的图案

首页那七张「图」不是图片，是**程序画出来的内联 SVG**（2026-10-24 第 20 批）。
它们写在 `index.html` 里，但**不要手改里面的坐标** —— 坐标是生成的：

```bash
python tools/region-art.py           # 重新生成并写回 index.html（幂等）
python tools/region-art.py --check   # 只检查，不写文件
```

- 图案的**几何**（弧长、书页弧度、频谱柱数与包络、基准线位置）都在 `tools/region-art.py` 顶部，
  改数、重跑即可；
- **线宽 / 颜色**不在这里：线宽在 `home.css` 的 `.a-line / .a-mid / .a-hair`（三档，带断点补正），
  颜色是 `currentColor` 与 `var(--c-cta)`，因此换品牌色不用碰图案；
- 视口尺寸固定 16:9（`.region__art`）。**将来若有了真实图片**，把 `.region__art` 换成
  `<img>` 即可，版式不用改；
- 每块的 `aria-label` 在生成器里，改图案时顺手把描述也改掉（读屏用户只听到这一句）。

---

## 9. 禁止事项

- ❌ 不要使用 `/assets/...` 这类根路径引用（会导致子目录部署时素材 404）
- ❌ 不要在文件名里使用中文或空格
- ❌ 不要把大体积原始素材（未压缩视频、PSD、RAW）放进仓库
- ❌ 不要擅自替换用户提供的核心视觉素材
- ❌ 不要为「好看」而添加未经过用户确认的动画与功能
