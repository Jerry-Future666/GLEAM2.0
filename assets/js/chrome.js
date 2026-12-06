/* ==========================================================================
   GLEAM · 全局 chrome 结构注入（经典脚本，非 module）
   --------------------------------------------------------------------------
   为什么是「经典脚本」而不是 module：
     module 默认 defer，会在 HTML 解析完成后才执行，首屏可能先渲染出空白导航。
     本脚本以 <script src> 形式放在 <body> 最前面，会阻塞解析并立即执行，
     保证导航在首帧就存在，不出现闪烁。

   为什么结构写在这里而不是各页面重复：
     规范 §8.5 / 产品决定 3 规定菜单项目与顺序固定，
     全站只有一份定义可避免各页面不一致。

   覆盖方式：在引用本脚本之前定义 window.GLEAM_CHROME_CONFIG 即可局部覆盖。
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------ 默认配置 -- */

  var DEFAULT_CONFIG = {
    brand: {
      nameZh: '恒熠聚声',
      nameEn: 'GLEAM',
      /* 导航条里的 Logo 图形：用**线稿版**（黑色轮廓 + 轮廓内部白色填充）。
         tools/prepare-logo.py 只把轮廓之外的白底转为透明，内部白色完整保留，
         因此万一将来某个区域改成深色底，图形依然是完整的而不是空壳。
         直接按原始配色显示，不做 CSS 着色，以保持设计原貌。

         注意首页进入区域用的是**墨迹版** gleam-logo-mark-ink.png：
         那一版把所有白色（含笔画内部）都变透明，好让背后的视频透出来
         （用户 2026-10-06 要求）。两版用途不同，别互换。 */
      logoImage: 'assets/images/brand/gleam-logo-mark.png',
      /* 中文词标（线稿版）。首页进入区域目前在 index.html 里直接引用墨迹版
         gleam-wordmark-zh-ink.png，本项保留备用。 */
      wordmark: 'assets/images/brand/gleam-wordmark-zh.png',
      /* 空串 = 站点根；由 resolveTarget 补全前缀，保证子目录页面也能正确回首页 */
      homeHref: ''
    },

    /* 菜单项目与顺序是产品决定（规范 §8.5 / 产品决定 3），不得随意改动。
       target 一律写成「相对站点根目录」的形式；空串表示站点根（首页）。
       路由架构已由用户确认为**独立页面**（PROJECT_STATE S1）。

       〔2026-10-24 第 19 批〕用户指令改版：版块名称与顺序统一为
         资讯 → 专栏 → 作品集 → GLEAM BOOK → 盛世 → 关于我们 → 帮助
       全屏菜单在此基础上**保留「首页」在最前**（用户明确要求「菜单页保留首页这一个选项」）。
       与旧版相比：新增「资讯」（news/）与「帮助」（help/）；「GLEAM BOOK 互动」改称
       「GLEAM BOOK」；顺序由「作品集 / GLEAM BOOK 互动 / 盛世 / 专栏 / 关于我们」改为上述顺序。
       见 PROJECT_STATE D122。 */
    menu: [
      { label: '首页', target: '' },
      { label: '资讯', target: 'news/' },
      { label: '专栏', target: 'columns/' },
      { label: '作品集', target: 'works/' },
      { label: 'GLEAM BOOK', target: 'book/' },
      { label: '盛世', target: 'music/' },
      { label: '关于我们', target: 'about/' },
      { label: '帮助', target: 'help/' }
    ],

    /* 〔第 22 批〕quickLinks 配置已移除（搜索页不再有「快速链接」板块）。 */

    /* Logo 五次点击彩蛋的落点（规范 §7），内容待定 */
    easterEgg: {
      enabled: true,
      clicks: 5,
      withinMs: 2500,
      target: 'secret/'
    },

    /* ---------------------------------------------------------------- 页脚 --
       版式：居中片尾式（用户 2026-09-26 确认，方案 C）
         品牌名 → 法务链接 → 版权行

       版权年份自动轮换：起始年固定，结束年取「打开页面时的当前年份」，
       因此不需要任何人工维护（2024 年打开显示 © 2024，2026 年显示 © 2024–2026）。
       ICP 备案位预留：number 为空时**整个元素不输出**，不留任何可见空白。 */
    footer: {
      brand: '恒熠聚声 GLEAM',
      copyrightStartYear: 2024,
      copyrightHolder: '恒熠聚声 GLEAM',
      copyrightSuffix: '保留所有权利',
      legal: [
        { label: '隐私政策', path: 'privacy/' },
        { label: '免责声明', path: 'disclaimer/' },
        { label: '服务条款', path: 'terms/' }
      ],
      icp: { number: '', href: '' }
    }
  };

  var cfg = merge(DEFAULT_CONFIG, window.GLEAM_CHROME_CONFIG || {});

  /* ------------------------------------------------------------ 路径解析 --
     站点内所有跳转目标一律写成「相对站点根目录」的形式（如 works/ 、book/），
     由这里统一补上当前部署所需的前缀。

     站点根由脚本自身位置推导：assets/js/chrome.js → 上两级即站点根。
     这样同一份代码在
       · 本地 http://localhost:4173/
       · GitHub Pages 子路径 https://<用户>.github.io/<仓库名>/
       · 独立域名 https://<域名>/
     三种情况下都正确，无需改配置。
     ---------------------------------------------------------------------- */

  var SCRIPT_URL = (document.currentScript && document.currentScript.src) || window.location.href;
  var SITE_ROOT = new URL('../../', SCRIPT_URL);

  function resolveTarget(target) {
    var t = String(target == null ? '' : target);
    if (t === '') return SITE_ROOT.href;                       /* 空串 = 站点根（首页） */
    if (t.charAt(0) === '#') return t;                         /* 页内锚点保持原样 */
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
      /* 只放行安全协议；javascript:/data: 等一律丢弃
         （2026-11-21 与多仓库版的 chrome.js 同步加固） */
      return /^(https?|mailto|tel):/i.test(t) ? t : '#';
    }                                                          /* http: / mailto: 等外链 */
    return new URL(t, SITE_ROOT).href;
  }

  /* 判断某个目标是否是「当前页面」，用于菜单项高亮 */
  function isCurrentTarget(target) {
    var resolved = resolveTarget(target);
    if (resolved.charAt(0) === '#') return false;
    try {
      var a = new URL(resolved);
      var b = new URL(window.location.href);
      var normalize = function (p) { return p.replace(/index\.html$/, ''); };
      return normalize(a.pathname) === normalize(b.pathname);
    } catch (e) {
      return false;
    }
  }

  function merge(base, override) {
    var out = {}, k;
    for (k in base) { if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k]; }
    for (k in override) {
      if (!Object.prototype.hasOwnProperty.call(override, k)) continue;
      var v = override[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
        out[k] = merge(out[k], v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* -------------------------------------------------------------- 导航条 -- */

  function navMarkup() {
    /* 〔第 17 批〕导航条只保留右上角的搜索与菜单两个图标：
         · 左侧的品牌小 Logo 已按用户要求移除（D118）；
         · 导航条不再有背景色（layout.css 里 .site-nav 改为透明）。
       品牌 Logo 的配置项与样式规则都还在，要恢复只需把下面这段放回
       .site-nav__inner 的最前面，并把 .site-nav 的 background 改回
       var(--nav-bar-bg)：
         '<a class="site-nav__logo" id="site-logo" href="…" aria-label="…">…</a>'
       注意：Logo 五次点击彩蛋（§7 / easter-egg.js）的触发点就是这个 Logo，
       移除后彩蛋没有入口 —— 需要重新指定触发点时再议（D118）。 */

    return '' +
      '<a class="skip-link" href="#main">跳到主要内容</a>' +
      '<header class="site-nav" id="site-nav">' +
        '<div class="site-nav__inner">' +

          '<div class="site-nav__actions">' +
            '<button class="nav-icon nav-icon--search" id="search-toggle" type="button"' +
              ' aria-label="打开搜索" aria-expanded="false">' +
              /* 放大镜图标：stroke 用 currentColor，颜色完全由主题变量决定。

                 〔第 16 批〕圆圈的写法从 <circle> 改成两段半圆拼成的 arc path，
                 原因只有一个：首页开场动画要求「从圆圈与斜柄的连接焦点起笔，
                 沿圆圈**逆时针**画完整圈，再回到焦点画斜柄」（项目书 §5.1），
                 而 <circle> 的路径方向由规范固定为顺时针、无法改。
                 两段弧的起点放在焦点（45° 方向，即圆心右下），走向为逆时针；
                 圆心、半径、线宽、坐标都与原来的
                   <circle cx="8.75" cy="8.75" r="5.75" stroke-width="1.6">
                 完全一致，因此静态外观和像素没有变化。
                 js 侧用 .nav-icon__ring / .nav-icon__stem 分别取值。 */
              '<svg class="nav-icon__magnifier" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
                '<path class="nav-icon__ring"' +
                  ' d="M12.816 12.816 A5.75 5.75 0 1 0 4.684 4.684 A5.75 5.75 0 1 0 12.816 12.816"' +
                  ' stroke="currentColor" stroke-width="1.6"/>' +
                '<path class="nav-icon__stem" d="M13.2 13.2 L18 18"' +
                  ' stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
              '</svg>' +
            '</button>' +

            /* 菜单图标：只有两条线（规范 §6 / 产品决定 1） */
            '<button class="nav-icon nav-icon--menu" id="menu-toggle" type="button"' +
              ' aria-label="打开菜单" aria-expanded="false" aria-controls="site-overlay">' +
              '<span class="menu-bars" aria-hidden="true">' +
                '<span class="menu-bars__bar"><i class="menu-bars__mark"></i></span>' +
                '<span class="menu-bars__bar"><i class="menu-bars__mark"></i></span>' +
              '</span>' +
            '</button>' +
          '</div>' +

        '</div>' +
      '</header>';
  }

  /* ------------------------------------------------------ 跳过首页开场 --
     用户 2026-10-25 要求：**从菜单点「首页」回首页时跳过 Logo 动画**。

     为什么必须在这里判断：开场的第一帧就是黑幕，`data-intro` 是在解析正文**之前**
     打上的（否则会先闪一下白页）。所以「这一次要不要播」必须在同一时刻决定，
     不能等到 site.js / hero-intro.js 跑起来再撤 —— 那时黑幕已经铺上了。

     传递方式是最轻的一种：overlay.js 在跳转前往 sessionStorage 写一个一次性标记，
     这里读到就**不盖黑幕**，并立刻把标记删掉（下一次刷新仍然正常播开场）。
     只用一条字符串常量，不需要两处共享模块。 */
  var SKIP_INTRO_KEY = 'gleam:skip-intro';

  function takeSkipIntroFlag() {
    try {
      if (window.sessionStorage.getItem(SKIP_INTRO_KEY) !== '1') return false;
      window.sessionStorage.removeItem(SKIP_INTRO_KEY);
      return true;
    } catch (e) {
      /* 隐私模式 / 禁用存储：读不到就是「不跳过」，行为与从前一致 */
      return false;
    }
  }

  /* ---------------------------------------------------------- 全屏覆盖层 -- */

  function menuItemsMarkup() {
    return cfg.menu.map(function (item, i) {
      var current = isCurrentTarget(item.target);
      return '<li class="site-menu__item" style="--i:' + i + '">' +
               '<a class="site-menu__link" href="' + esc(resolveTarget(item.target)) + '"' +
                 /* 〔第 22 批〕data-text 不再输出：菜单文字背后那层「复制一份文字的
                    模糊阴影」已整块移除（原因见 components.css 与 tokens.css 的
                    --menu-shadow）。这里少输出一个属性，DOM 也少一次文字排版。 */
                 ' data-target="' + esc(item.target) + '"' +
                 (current ? ' aria-current="page"' : '') + '>' +
                 esc(item.label) + '</a>' +
             '</li>';
    }).join('');
  }

  /* 〔第 22 批〕quickLinksMarkup() 已删除：搜索页不再有「快速链接」板块。 */

  function overlayMarkup() {
    return '' +
      /* role/aria-modal：覆盖层在视觉上已是全屏模态，语义上也必须是。
         tabindex="-1" 供打开时把焦点移入，Tab 才不会跑到背后的页面去。 */
      '<div class="overlay" id="site-overlay" data-mode="menu"' +
        ' role="dialog" aria-modal="true" aria-label="站点导航" tabindex="-1">' +
        '<div class="overlay__bg" aria-hidden="true"></div>' +

        /* ---------------- 全屏菜单（规范 §8） ---------------- */
        '<div class="overlay__panel overlay__panel--menu">' +
          '<nav class="site-menu" id="site-menu" aria-label="主导航">' +
            '<ul class="site-menu__list">' + menuItemsMarkup() + '</ul>' +
          '</nav>' +
        '</div>' +

        /* ---------------- 全屏搜索（规范 §9） ---------------- */
        '<div class="overlay__panel overlay__panel--search">' +
          '<form class="site-search" id="search-form" role="search" autocomplete="off" novalidate>' +
            '<div class="site-search__field" id="search-field">' +
              '<svg class="site-search__icon" viewBox="0 0 40 40" fill="none" aria-hidden="true">' +
                '<circle cx="17" cy="17" r="11.5" stroke="currentColor" stroke-width="2.6"/>' +
                '<path d="M25.5 25.5 L35 35" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' +
              '</svg>' +
              '<span class="site-search__prompt" id="search-prompt">搜索</span>' +
              '<input class="site-search__input" id="search-input" type="search"' +
                ' name="q" enterkeyhint="search" autocapitalize="off" autocorrect="off"' +
                ' spellcheck="false" aria-label="搜索站内内容">' +
              '<button class="site-search__clear" id="search-clear" type="button"' +
                ' aria-label="清除输入内容" hidden>' +
                '<svg viewBox="0 0 12 12" aria-hidden="true">' +
                  '<path d="M3 3 L9 9 M9 3 L3 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
                '</svg>' +
              '</button>' +
            '</div>' +
          '</form>' +

          /* 〔第 22 批·用户明确要求〕打开搜索时**只有放大镜 + 「搜索」**：
             「快速链接」整块已移除（菜单里本来就有同样的入口），
             也没有任何板块标题行 —— 结果列表只在有输入时出现。 */
          '<div class="site-search__body" id="search-body">' +
            '<section class="search-block" id="search-results" hidden>' +
              '<ul class="search-list" id="search-results-list"></ul>' +
            '</section>' +

            '<p class="search-empty" id="search-empty" hidden>\u6682\u672a\u627e\u5230\u76f8\u5173\u5185\u5bb9</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ---------------------------------------------------------------- 页脚 -- */

  /* 版权年份：起始年固定，结束年取当前年份。
     同一年内只显示一个年份（例如 2024 年打开就是 © 2024）。 */
  function copyrightText() {
    var start = parseInt(cfg.footer.copyrightStartYear, 10);
    if (!isFinite(start)) start = new Date().getFullYear();

    var now = new Date().getFullYear();
    var years = now > start ? start + '\u2013' + now : String(start);

    return '\u00A9 ' + years + ' ' + cfg.footer.copyrightHolder +
           ' \u00B7 ' + cfg.footer.copyrightSuffix;
  }

  function footerMarkup() {
    var f = cfg.footer;

    var legal = (f.legal || []).map(function (item) {
      return '<li><a class="site-footer__link" href="' + esc(resolveTarget(item.path)) + '">' +
             esc(item.label) + '</a></li>';
    }).join('');

    /* ICP 备案预留位：没有备案号就**完全不输出这个元素**，
       连空行与间距都不留 —— 避免页脚出现一块突兀的空白。 */
    var icp = (f.icp && f.icp.number)
      ? '<p class="site-footer__icp"><a href="' + esc(f.icp.href || '#') + '"' +
        ' target="_blank" rel="noopener noreferrer">' + esc(f.icp.number) + '</a></p>'
      : '';

    return '' +
      '<footer class="site-footer" id="site-footer">' +
        '<div class="site-footer__inner">' +
          (f.brand ? '<p class="site-footer__brand">' + esc(f.brand) + '</p>' : '') +
          (legal ? '<ul class="site-footer__legal">' + legal + '</ul>' : '') +
          '<p class="site-footer__copyright">' + esc(copyrightText()) + '</p>' +
          icp +
        '</div>' +
      '</footer>';
  }

  /* 页脚必须等正文解析完之后再插入。
     --------------------------------------------------------------------
     chrome.js 是在 <body> 开头同步执行的，此刻 <main> 还没被解析到。
     若在这里直接 beforeend，页脚会被插到正文**之前**
     （覆盖层现在就是这个处境，它靠 position: fixed 才没露出问题）。
     等 DOMContentLoaded 再 append，才能落到页面真正的最底部。 */
  function appendFooter() {
    if (document.getElementById('site-footer')) return;
    document.body.insertAdjacentHTML('beforeend', footerMarkup());
  }

  /* ---------------------------------------------------------------- 挂载 -- */

  function mount() {
    if (!document.body) return;

    /* 首页开场动画（第 16 批）：**必须在这里、即正文解析之前**打标记。
       index.html 的 <head> 里有 <meta name="gleam-intro">，有这个标记的页面
       才会开场。此刻 .hero 与幕布还没被解析，但样式表已阻塞渲染，
       因此首帧就已经是黑幕 —— 不会先闪一下白页再变黑。

       【file:// 特例】直接双击 index.html 打开时，浏览器会以 CORS 为由
       拦下所有 ES 模块 —— site.js 与开场模块都不会执行。这种情况下**不盖黑幕**：
       否则访客会对着一块纯黑等上几秒，然后白页突然蹦出来，既没有动画也没有解释。
       宁可没有开场动画，也不能出现「黑屏几秒」这种失败形态。 */
    if (document.querySelector('meta[name="gleam-intro"]')) {
      if (location.protocol === 'file:') {
        if (window.console && console.warn) {
          console.warn('[GLEAM] 以 file:// 直接打开时，浏览器会拦截 ES 模块，'
            + '站内交互（菜单 / 搜索 / 区块出场）与首屏开场动画都不会运行。'
            + '请双击 preview.cmd，或运行 node tools/serve.mjs，再访问 '
            + 'http://localhost:4173/ 。');
        }
      } else if (takeSkipIntroFlag()) {
        /* 用户从站内菜单点了「首页」：本次不播开场，直接给最终状态。
           （用户 2026-10-25 要求；标记由 overlay.js 在跳转前写入，见 takeSkipIntroFlag） */
      } else {
        document.documentElement.setAttribute('data-intro', '');
        window.setTimeout(function () {
          var root = document.documentElement;
          /* 开场模块一旦真正开始（写下 data-intro-started），就交给它自己收尾；
             否则说明模块没跑起来（被拦、加载失败、运行时报错），
             到点撤掉标记并删掉幕布，把页面交还给访客。 */
          if (root.hasAttribute('data-intro-started')) return;
          if (!root.hasAttribute('data-intro')) return;
          root.removeAttribute('data-intro');
          var veil = document.querySelector('.hero__veil');
          if (veil && veil.parentNode) veil.parentNode.removeChild(veil);
          if (window.console && console.warn) {
            console.warn('[GLEAM] 首屏开场动画未能启动，已直接呈现最终状态。'
              + '常见原因：以 file:// 打开、模块被拦截或加载失败。');
          }
        }, 2500);
      }
    }

    /* 在解析正文之前就标记「JS 可用」：
       首页区块出场的初始隐藏态只在该标记之下生效。
       若脚本失效，标记不存在，内容保持默认可见，不会永远不出现。 */
    document.documentElement.classList.add('js-reveal');

    /* 安全网，两条，都在这一个定时器里收口：
       ------------------------------------------------------------------
       ① 首页区块出场：reveal 模块接管后会写下 data-reveal-ready。
          若它因任何原因没有接管（模块加载失败、运行时报错），
          1.5 秒后撤掉隐藏态 —— 宁可没有出场动画，也不能没有内容。
       ② 首屏沉浸的导航让位：nav-reveal 模块接管后会写下 data-nav-reveal-ready。
          同样地，若它没有接管就撤掉 data-nav-away 标记 ——
          宁可没有「导航让位」，也不能让访客在首页找不到导航。 */
    window.setTimeout(function () {
      var root = document.documentElement;
      if (!root.hasAttribute('data-reveal-ready')) {
        root.classList.remove('js-reveal');
      }
      if (root.hasAttribute('data-nav-away') && !root.hasAttribute('data-nav-reveal-ready')) {
        root.removeAttribute('data-nav-away');
      }
    }, 1500);

    /* 导航插到 body 最前，覆盖层插到最后；
       两者都是 fixed 定位，DOM 顺序不影响视觉层叠（层级由 z-index 决定）。 */
    document.body.insertAdjacentHTML('afterbegin', navMarkup());
    document.body.insertAdjacentHTML('beforeend', overlayMarkup());

    /* 页脚延后到 DOM 解析完成再插入，原因见 appendFooter 的注释 */
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', appendFooter, { once: true });
    } else {
      appendFooter();
    }

    /* 页面内只写「相对站点根」的目标（如 data-goto="works/"），
       这里统一补全 href，保证禁用 JS 时链接本身依然可用。 */
    var gotos = document.querySelectorAll('[data-goto]');
    for (var g = 0; g < gotos.length; g++) {
      gotos[g].setAttribute('href', resolveTarget(gotos[g].getAttribute('data-goto')));
    }

    /* 供后续 module 脚本读取，避免重复定义配置与站点根 */
    cfg.siteRoot = SITE_ROOT.href;
    window.GLEAM_CHROME = cfg;
  }

  mount();
})();
