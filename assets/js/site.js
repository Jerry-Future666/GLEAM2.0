/* ==========================================================================
   GLEAM · 站点入口（module）
   --------------------------------------------------------------------------
   分两层：
     assets/js/chrome.js   经典脚本，阻塞执行，负责注入导航与覆盖层结构
     assets/js/site.js     本文件，module，负责交互行为
   这样导航在首帧即存在（不闪空），而交互逻辑仍按模块组织、便于维护。
   ========================================================================== */

import { initNavTheme } from './modules/nav-theme.js';
import { initNavReveal } from './modules/nav-reveal.js';
import { initOverlay } from './modules/overlay.js';
import { initEasterEgg } from './modules/easter-egg.js';
import { initSearch } from './modules/search.js';
import { initReveal } from './modules/reveal.js';
import { initHeroVideo } from './modules/hero-video.js';
import { initHeroIntro } from './modules/hero-intro.js';
import { initColumnsList } from './modules/columns-list.js';
import { initColumnsArticle } from './modules/columns-article.js';
import { initDeclarations } from './modules/declarations.js';

function boot() {
  const overlay = initOverlay();

  /* 首页「了解更多」与菜单项共用同一个跳转函数，
     保证两者目标完全一致（规范 §4.1 / 产品决定 12） */
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-goto]');
    if (!trigger) return;
    event.preventDefault();
    overlay.goTo(trigger.dataset.goto);
  });

  initNavTheme();
  /* 首屏沉浸：导航随滚动进度让位 / 出现（仅首页有 data-nav-away 标记） */
  initNavReveal();
  /* Logo 彩蛋与「回首页」共用覆盖层的统一跳转逻辑（overlay.goTo） */
  initEasterEgg({ goTo: overlay.goTo });
  initReveal();
  /* 专栏：列表页 / 正文页 / 声明查询页各自检测 DOM 标记后启动，
     在其余页面直接早退，不影响既有页面。 */
  initColumnsList();
  initColumnsArticle();
  initDeclarations();
  /* 首屏开场动画（第 16 批，仅首页有 .hero__veil 与 meta[gleam-intro]）。
     它在 chrome.js 已打好的 html[data-intro] 之下接管首屏：
     勾勒 → 真实图形淡入 → 勾勒线淡出 → 黑幕展开。
     因此 hero-video.js 的 data-hero-ready 出场不再生效（见该模块的早退分支）。 */
  initHeroIntro();
  /* 首屏背景视频：按北京时间选段、0.5 倍速、换段交叉淡化（仅首页有 .hero__bg） */
  initHeroVideo();
  const search = initSearch({ overlay });

  /* 搜索按钮每次打开搜索界面时复位到初始态（快速链接），不保留上次的输入态 */
  const searchToggle = document.getElementById('search-toggle');
  if (searchToggle) {
    searchToggle.addEventListener('click', () => {
      /* 已经处于搜索模式时，这次点击是「关闭」，不复位 */
      if (overlay.isOpen() && overlay.getMode() === 'search') return;
      search.reset();
    });
  }

  document.documentElement.classList.add('is-ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
