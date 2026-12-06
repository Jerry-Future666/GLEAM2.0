/* ==========================================================================
   GLEAM · 全屏覆盖层控制器（菜单与搜索共用）
   --------------------------------------------------------------------------
   规范 §8.2  背景从顶边向下铺满，统一深色
   规范 §8.4  菜单展开时 Logo 与搜索图标淡出，菜单图标不消失
   规范 §9.1  搜索复用同一套展开动画

   职责：
     · 维护唯一一个覆盖层实例（菜单 / 搜索两种模式）
     · 锁定与还原背景滚动（iPhone 上必须用 position:fixed 方案）
     · 焦点管理与 Esc 关闭
     · 目标跳转：锚点（同页平滑滚动）与独立页面（直接导航）统一处理，
       避免为相同内容建立两套跳转体系（产品决定 12）
   ========================================================================== */

const root = document.documentElement;

export function initOverlay() {
  const overlay = document.getElementById('site-overlay');
  const menuToggle = document.getElementById('menu-toggle');
  const searchToggle = document.getElementById('search-toggle');

  if (!overlay) {
    return { open() {}, close() {}, toggle() {}, isOpen: () => false };
  }

  let open = false;
  let mode = 'menu';
  let lockedScrollY = 0;
  let lastFocused = null;
  /* 退场结束后复位状态用的定时器（打开时要能取消它，见 openOverlay） */
  let resetTimer = 0;

  const main = document.getElementById('main');

  /* 覆盖层打开时需要暂时失去可访问性的元素：
       · #main —— 背后的页面内容；
       · 小 Logo 与搜索图标 —— 它们在菜单展开时会淡出（规范 §8.4），
         但仍然可被 Tab 聚焦到一个「看不见的按钮」上。
     导航条本身与菜单图标不在其中：X 必须始终可用。
     用 inert 而不是 aria-hidden —— 它同时阻止聚焦与读屏访问。 */
  const inertTargets = [
    main,
    document.getElementById('site-logo'),
    searchToggle
  ].filter(Boolean);

  function setBackgroundInert(value) {
    for (const el of inertTargets) {
      if ('inert' in el) el.inert = value;
    }
  }

  /* ------------------------------------------------------ 动画时间来源 --
     同一个动画的时间只能有一个可信来源：CSS 自定义属性。
     此前 CSS 里是 380ms、JS 里硬编码 340ms，两处各维护一份数值，
     改一处必然忘另一处 —— 表现为「退场还没播完，状态就已经复位」。
     这里统一从 token 读取，并保留一个兜底值以防变量缺失。 */
  function tokenMs(name, fallback) {
    const raw = getComputedStyle(root).getPropertyValue(name).trim();
    const value = parseFloat(raw);
    if (!Number.isFinite(value)) return fallback;
    return raw.endsWith('ms') ? value : value * 1000;
  }

  /* 退场总时长：深色层收回所需时间，同时也是「退场结束后才真正隐藏」
     的延迟量（见 components.css 的 .overlay） */
  const OVERLAY_EXIT_MS = tokenMs('--t-overlay-collapse', 300);

  /* 入场总时长：深色层铺满所需时间（菜单文字有自己的交错延迟，但图标、
     背景、面板在这段时间内都已经能看出「正在打开」）。
     它同时是入场方向的「手势保护窗」，见下面的 armGuard。 */
  const OVERLAY_OPEN_MS = tokenMs('--t-overlay-expand', 380);

  /* ------------------------------------------------------ 手势保护窗 --
     覆盖层在两个方向上都不是瞬时完成的：
       · 入场：深色层 380ms 铺满、图标 210ms 才合成 X、菜单文字 210ms 后才开始；
       · 退场：面板 150ms 淡出、深色层 300ms 收回，而 visibility 要等到退场播完
         才切到 hidden（D45）。
     这带来两个真实故障（2026-10-25 用户反馈）：

      ① 「点了菜单按钮，动画走到一半停住，菜单页没出现」
         第一次点击开始入场，若紧随其后再来一次点击（双击 / 误触 / 触摸端重复派发），
         第二次走的是关闭分支 —— 此时图标正聚拢到一半、背景正铺到一半，
         于是整段动画在视觉中途反向，菜单文字（210ms 后才开始）一次都没出现。

      ② 「打开搜索后，点那个已经变成叉的图标，却进了菜单页」
         退场动画的 300ms 里，覆盖层视觉上还开着，但 open 已经是 false。
         这期间再点一次图标，走的是**打开**分支，而且请求的模式正是 'menu' ——
         搜索面板瞬间被换成菜单面板，看起来就是「叉把菜单页调了出来」。
         这直接违反 D41「X 的语义就是关闭」。

     两者是同一个根因：状态在动画飞行途中就被翻转。因此这里引入一个保护窗 ——
     入场 / 退场各自的时长内，图标点击一律不生效：只有覆盖层**处于静止状态**
     （完全打开或完全关闭）时，一次点击才会改变状态。
     保护窗只吞图标点击，菜单项、搜索框、Esc、跳转都不受影响。 */
  let settleAt = 0;

  function armGuard(ms) {
    settleAt = performance.now() + ms;
  }

  function guardActive() {
    return performance.now() < settleAt;
  }

  /* --------------------------------------------------------- 滚动锁定 -- */

  function lockScroll() {
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.classList.add('is-locked');
  }

  function unlockScroll() {
    if (!document.body.classList.contains('is-locked')) return;
    document.body.classList.remove('is-locked');
    document.body.style.top = '';
    /* 还原滚动位置，避免关闭后跳回顶部 */
    window.scrollTo(0, lockedScrollY);
  }

  /* --------------------------------------------------------- 状态同步 -- */

  function syncAria() {
    if (menuToggle) {
      menuToggle.setAttribute('aria-expanded', String(open && mode === 'menu'));
      menuToggle.setAttribute('aria-label', open && mode === 'menu' ? '关闭菜单' : '打开菜单');
    }
    if (searchToggle) {
      searchToggle.setAttribute('aria-expanded', String(open && mode === 'search'));
      searchToggle.setAttribute('aria-label', open && mode === 'search' ? '关闭搜索' : '打开搜索');
    }
  }

  /* ------------------------------------------------------------ 打开 -- */

  function openOverlay(nextMode = 'menu', { focusTarget = null } = {}) {
    mode = nextMode;
    lastFocused = document.activeElement;

    /* 上一次关闭留下的「复位定时器」必须先撤掉：
       它会在 300ms 后把模式改回 menu 并解除 inert，
       若此刻已经重新打开（例如从搜索切到菜单），那一下会把状态改错。 */
    window.clearTimeout(resetTimer);

    overlay.dataset.mode = mode;
    overlay.setAttribute('aria-label', mode === 'search' ? '站内搜索' : '站点导航');

    if (!open) {
      open = true;
      lockScroll();

      /* 覆盖层打开时，底层页面与已淡出的图标不可聚焦、也不被读屏访问。
         导航条不在其中，因此关闭按钮始终可用。 */
      setBackgroundInert(true);

      /* 触发 CSS 过渡：下一帧再加类，保证过渡一定被播放。
         回调里必须重新确认仍处于打开状态 ——
         主线程卡顿导致 rAF 延迟时，用户可能已经又点了一次关闭，
         否则会出现「状态是关闭、覆盖层却留在屏幕上且关不掉」。 */
      requestAnimationFrame(() => {
        if (!open) return;
        overlay.classList.add('is-open');
        root.classList.add('is-overlay-open');
      });
    } else {
      overlay.classList.add('is-open');
      root.classList.add('is-overlay-open');
    }

    syncAria();

    if (focusTarget) {
      /* 必须在用户手势的同一个调用栈内聚焦，iPhone 才会弹出键盘（规范 §9.4） */
      focusTarget.focus({ preventScroll: true });
    } else {
      /* 把焦点移入覆盖层，Tab 才不会跑到背后的页面去。
         必须延后一帧：此刻 is-open 还没加上，覆盖层仍是 visibility: hidden，
         而隐藏元素无法获得焦点 —— 同步调用会静默失败。
         容器带 tabindex="-1"，程序化聚焦不会显示焦点环。 */
      requestAnimationFrame(() => {
        if (open) overlay.focus({ preventScroll: true });
      });
    }

    /* 入场动画播完之前，图标点击不生效（见文件上方「手势保护窗」） */
    armGuard(OVERLAY_OPEN_MS);
  }

  /* ------------------------------------------------------------ 关闭 -- */

  function close() {
    /* 判定同时看状态变量与 DOM：
       只要覆盖层在视觉上还开着（is-open 还在），这一下就必须真的收掉。
       这是 D41「X 的语义就是关闭」的最后一道保险 —— 即使某条路径把 open
       提前置成了 false，也不会出现「点叉反而打开另一个面板」。 */
    if (!open && !overlay.classList.contains('is-open')) return;
    open = false;

    overlay.classList.remove('is-open');
    root.classList.remove('is-overlay-open');
    syncAria();
    unlockScroll();

    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus({ preventScroll: true });
    }
    lastFocused = null;

    /* 退场动画播完之后再复位状态：
       · 清空模式，避免下次打开前闪现另一个面板；
       · 解除 inert —— 覆盖层这时才真正不可见，此前保持锁定更准确。
       时长从 CSS token 读取，不再硬编码。 */
    window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      if (open) return;
      overlay.dataset.mode = 'menu';
      setBackgroundInert(false);
    }, OVERLAY_EXIT_MS);

    /* 退场期间图标点击不生效 —— 否则 300ms 内再点一次就会「打开」另一个面板 */
    armGuard(OVERLAY_EXIT_MS);
  }

  /**
   * 切换覆盖层。
   *
   * 重要产品行为（用户明确要求，2026-09-26，D41）：
   *   覆盖层一旦处于打开状态，点击菜单图标（此时已变成 X）**一律执行关闭**。
   *   不能在「搜索 → 菜单」之间来回切换 —— 否则会出现
   *   「点 X 跳到菜单、还要再点一次 X 才能真正退出」的怪异行为。
   *   X 的语义就是关闭（规范 §8.3），对菜单与搜索同样适用。
   *
   * 2026-10-25 补充（用户反馈「点那个已经变成叉的图标却进了菜单页」）：
   *   D41 只在「状态静止」时成立 —— 退场动画的 300ms 里 open 已经是 false，
   *   而覆盖层还看得见，此时再点一次就走成了「打开」。
   *   所以这里先看手势保护窗：动画没播完，这一下点击不改变任何状态。
   */
  function toggle(nextMode) {
    if (guardActive()) return;

    /* open 与 DOM 任一为真，都要执行关闭（同 close 的判定） */
    if (open || overlay.classList.contains('is-open')) {
      close();
      return;
    }
    openOverlay(nextMode);
  }

  /* --------------------------------------------------------- 目标跳转 -- */

  /* 站点根：优先取 chrome.js 推导出的值，保证任意层级页面结果一致。
     模块自身位于 assets/js/modules/ ，上三级即站点根，作为兜底。 */
  function siteRoot() {
    if (window.GLEAM_CHROME && window.GLEAM_CHROME.siteRoot) return window.GLEAM_CHROME.siteRoot;
    return new URL('../../../', import.meta.url).href;
  }

  function toUrl(target) {
    const t = String(target == null ? '' : target);
    if (t.charAt(0) === '#') return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
      /* 只接受安全的绝对协议；javascript:/data: 一律拒绝
         （2026-11-21 与多仓库版的 overlay.js 同步加固） */
      return /^(https?|mailto|tel):/i.test(t) ? new URL(t) : null;
    }
    return new URL(t, siteRoot());
  }

  function normalizePath(pathname) {
    return pathname.replace(/index\.html$/, '');
  }

  function isSiteHome(url) {
    try {
      return normalizePath(url.pathname) === normalizePath(new URL(siteRoot()).pathname);
    } catch (e) {
      return false;
    }
  }

  /* 跳过首页开场的一次性标记（第 22 批）
     ------------------------------------------------------------------
     用户要求「从菜单去首页，跳过 Logo 动画」。首页的开场黑幕是在 chrome.js
     里、解析正文之前就盖上的，所以只能靠一个在**导航之前**写下的一次性标记，
     让下一个页面自己在第一帧决定「不播」。chrome.js 读取并删除同一个键。 */
  const SKIP_INTRO_KEY = 'gleam:skip-intro';

  function markSkipIntro() {
    try {
      window.sessionStorage.setItem(SKIP_INTRO_KEY, '1');
    } catch (e) {
      /* 隐私模式下不可写：那就照常播开场，不影响跳转本身 */
    }
  }

  /* 跨页跳转：**先播完退场，再换页**（第 22 批）
     ------------------------------------------------------------------
     用户反馈「点菜单项之后，退场动画直接卡没；跳到新页面时菜单图标还停在那里」。
     根因很直接：此前 goTo 里 close() 之后**立刻**给 location.href 赋值，
     浏览器下一帧就开始卸载文档 —— 300ms 的退场一帧都播不到，
     屏幕上留下的是「图标已经变成 X」的最后一帧，看着就像卡住了。

     现在改成 close() → 等 --t-overlay-collapse（+40ms 余量）→ 导航。
     这段等待同时也是「点了之后有回应」的反馈窗口，比硬跳自然。 */
  let navigating = false;

  function navigateWithExit(url) {
    if (navigating) return;
    navigating = true;
    window.setTimeout(() => {
      window.location.href = url.href;
    }, OVERLAY_EXIT_MS + 40);
  }

  function scrollBehavior() {
    return prefersReducedMotion() ? 'auto' : 'smooth';
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }

  function scrollToId(id) {
    const el = document.getElementById(id);
    if (!el) return false;
    el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    return true;
  }

  /**
   * 统一跳转。
   *
   * target 一律写成「相对站点根目录」的形式（如 works/ 、book/ 、#top），
   * 空串表示站点根（首页）——见 docs/ARCHITECTURE.md 第 4 节路径策略。
   *
   * 菜单项与首页「了解更多」都调用本函数，因此两者目标天然一致，
   * 不存在为相同内容维护两套跳转体系的情况（规范 §4.1 / 产品决定 12）。
   */
  function goTo(target) {
    const t = String(target == null ? '' : target);

    /* 情况一：页内锚点 */
    if (t.charAt(0) === '#') {
      const id = t.slice(1);
      close();
      if (!id || id === 'top') {
        scrollToTop();
        return;
      }
      if (!scrollToId(id)) window.location.hash = t;
      return;
    }

    const url = toUrl(t);
    if (!url) return;

    const here = new URL(window.location.href);
    const samePage = normalizePath(url.pathname) === normalizePath(here.pathname);

    /* 情况二：目标就是当前页面 —— 不刷新，回到顶部或滚到对应锚点 */
    if (samePage) {
      close();
      if (url.hash && scrollToId(url.hash.slice(1))) return;
      scrollToTop();
      return;
    }

    /* 情况三：目标在另一页面 —— 先播完退场，再交给浏览器导航。
       〔第 22 批〕若目标就是首页，顺带写下「跳过开场」的一次性标记。 */
    close();
    if (isSiteHome(url)) markSkipIntro();
    navigateWithExit(url);
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ------------------------------------------------------------ 事件 -- */

  if (menuToggle) {
    menuToggle.addEventListener('click', () => toggle('menu'));
  }
  if (searchToggle) {
    searchToggle.addEventListener('click', () => toggle('search'));
  }

  /* 覆盖层内所有带 data-target 的链接统一走 goTo */
  overlay.addEventListener('click', (event) => {
    const link = event.target.closest('[data-target]');
    if (!link) return;
    event.preventDefault();
    goTo(link.dataset.target);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  });

  /* 视口尺寸变化（如 iPhone 地址栏收起）时保持滚动锁定正确 */
  window.addEventListener('orientationchange', () => {
    if (open) {
      unlockScroll();
      lockScroll();
    }
  });

  return {
    open: openOverlay,
    close,
    toggle,
    goTo,
    isOpen: () => open,
    getMode: () => mode
  };
}
