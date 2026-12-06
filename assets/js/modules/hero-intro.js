/* ==========================================================================
   GLEAM · 首页开场动画控制器
   --------------------------------------------------------------------------
   需求：《GLEAM 官网首页开场动画开发项目书》（2026-10-06 第 16 批）
   结构：assets/css/pages/hero-intro.css（分层与呈现）
         assets/js/generated/hero-intro-art.js（勾勒线路径，生成物）
   文档：docs/INTRO.md

   时间顺序（与项目书 §1 一致）：
     纯黑起帧 → 主 Logo 与文字轮廓勾勒 → 右上角图标直接绘制
     → 真实 Logo 与文字淡入 → 额外勾勒线淡出 → 极短停顿
     → 黑幕从中央向左右展开、图形随黑白交界实时变色 → 白色首页最终态

   两个关键实现决定：

   ① 「图形随黑白交界实时变色」不靠两条动画对时间
      黑色区域就是两块幕布本身。幕布遮住的地方看到的是幕布内的白色副本，
      幕布滑开露出的地方看到的是压在下面的真实黑色图形。变色由「哪块幕布
      盖住它」决定，与幕布位移是同一个 transform，因此天然零延迟、零闪烁，
      也不存在逐帧裁切（项目书 §8.2 明确禁止「靠时间猜测同步」）。

   ② 每条轮廓切成两段、同时绘制
      浏览器只能沿路径正方向推进描边，所以「两条腰线同时向上、在顶点汇合」
      是这么做的：把一条闭合轮廓在「起点」与「汇合点」处切开（生成期完成，
      见 tools/trace-intro.py），两段都从起点出发、朝相反方向走，两条 dash
      动画同时播放即形成双向对称生长，最后一起抵达汇合点。

   时序参数全部在下面的 TIMELINE 里，改时长/延迟/曲线只需要改这一处；
   项目书 §9.2 要求的「易于调整」就是这一点。

   〔2026-11-08 回档〕本文件是「勾勒线版」开场（用户指定的仓库版本
   Jerry-Future666/GLEAM-1，即 D136 之前那一套，总时长 4.28s）。
   第 22 批改造的 Canvas「白色图形自己长出来」版本（D149–D160）已整套移除，
   原因见 docs/INTRO.md 与 PROJECT_STATE D161。
   回档时**只保留了两处与观感无关的加固**，其余逐字回到当时的样子：
     · 开场中点右上角图标 → 收尾后把这一下补回真实按钮（D133）
     · start() 抛错 → 立刻落到最终状态，不再黑屏锁死（D160）
   这两处分别在下面的 navButtonFor() / whenImagesReady().then() 里标了「〔保留〕」。
   ========================================================================== */

import { ART } from '../generated/hero-intro-art.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/* ==========================================================================
   时间轴（毫秒，绝对时间，从「开场开始」算起）
   --------------------------------------------------------------------------
   每段写成 at（起点）+ dur（时长），改一处只影响它自己，便于单独校准。
   括号里是推算出的结束时间，方便检查先后关系。 */
const TIMELINE = {
  /* 起笔前的静默拍（第 18 批，用户要求）
     ------------------------------------------------------------------
     画面中轴线上先亮一个白点，随后白点消失、开始勾勒。
     `lead` 是这一拍的总时长：下面所有阶段的 `at` 都**不含**它，
     实际延迟统一由 at() 加上 lead（见文件末尾的 at()）。
     白点在 lead 内：淡入 120ms → 停到 400ms → 淡出 100ms → 500ms 起笔。 */
  lead: 500,
  dot: { fadeIn: 120, holdUntil: 400, fadeOut: 100 },

  /* 中央缝隙：两笔从缝隙两侧内侧尖点同时向下，抵达缝底汇合（结束 460） */
  slit: { at: 120, dur: 340 },

  /* 内轮廓其余部分：绕过左右菱形、沿内侧底边、再上两条内腰到内顶点（结束 850） */
  innerApex: { at: 250, dur: 600 },

  /* 外轮廓：从底边中点向两侧展开，再沿两条外腰向上抵外顶点（结束 1160）。
     比内轮廓晚起笔，于是「内部三角形略微领先」。 */
  outerApex: { at: 520, dur: 640 },

  /* 外侧火焰：从自身底部两笔同时上行；三角闭合后继续，最后顶部闭合（结束 1440）。
     比两条腰线晚 140ms 起笔 —— 肉眼可辨但不突兀的速度差。 */
  flame: { at: 660, dur: 780 },

  /* 下方文字：与 Logo 同时开始；四个字依次错开，字内小轮廓再错开。
     每个轮廓按自身弧长分配时长，长笔画不会慢成爬行。 */
  word: { at: 120, dur: 740, stagger: 70, innerStagger: 45, penSpeed: 1.9, minDur: 140 },

  /* 右上角图标（第 18 批，用户要求「与 Logo 绘制同时开始、同时结束」）
     ------------------------------------------------------------------
     起点 120 = Logo 第一笔（中央缝隙）起笔的时刻；
     终点 1440 = Logo 最后一笔（外侧火焰闭合）的时刻。
     菜单的两条线保留 80ms 错开，但**结束时间对齐到 1440**，所以下线的
     时长比上线短 80ms。 */
  icons: { at: 120, end: 1440, stagger: 80, ring: 0.6 },

  /* 图形交接（第 17 批重排）
     ------------------------------------------------------------------
     用户要求：真实尺寸的图形一开始淡入，勾勒线就必须开始消失；两者
     **不得同时以「非淡入淡出」的状态并存**，否则白 Logo 和白勾勒线叠在
     一起会显得臃肿。

     因此这段改成一次**交叉淡化**，并且让勾勒线先走完：
       2160 → 2680  真实 Logo 与文字淡入（520ms）
       2160 → 2560  额外勾勒线淡出（400ms，比淡入快 120ms）
     勾勒线在 Logo 尚未完全到位时就已经消失，全程不存在两者同时满不透明
     的一帧。 */
  real: { at: 2160, dur: 520 },
  outlineOut: { at: 2160, dur: 400 },

  /* 极短停顿后开始展开：勾勒线 2560 消失、图形 2680 到位，再留 140ms → 2820 */
  wipe: { at: 2820, dur: 900 },

  /* 收尾缓冲：等最后一帧落定再摘幕布，避免临界处闪一下 */
  tail: 60,
};

/* 缓动：沿用全站语汇（tokens.css 的 --ease-out / --ease-sheet）。
   绘制另用一条「起笔轻、收笔稳」的曲线 —— 匀速会出现机械感。 */
const EASE = {
  draw: 'cubic-bezier(0.42, 0.05, 0.30, 1)',
  settle: 'cubic-bezier(0.16, 1, 0.3, 1)',
  /* 展开用对称的 ease-in-out：起步轻、中段快、收尾稳。
     站内 --ease-sheet（0.32, 0.72, 0, 1）是给覆盖层「向下铺满」用的，
     前段极快，用在满屏横向展开上会变成「一下弹开、再慢慢蹭完」。 */
  wipe: 'cubic-bezier(0.45, 0, 0.25, 1)',
  skip: 'cubic-bezier(0.4, 0, 0.2, 1)',
};

const TAIL_TOTAL = TIMELINE.lead + TIMELINE.wipe.at + TIMELINE.wipe.dur + TIMELINE.tail;

/* ==========================================================================
   入口
   ========================================================================== */

export function initHeroIntro({ root = document } = {}) {
  const html = document.documentElement;

  /* chrome.js 解析正文前就会打上 data-intro。没有这个标记说明：
     页面不是首页，或 JS 装配顺序被改动过 —— 两种情况都该直接呈现最终状态。 */
  if (!html.hasAttribute('data-intro')) return () => {};

  const veil = root.querySelector('.hero__veil');
  const hero = root.querySelector('.hero');
  if (!veil || !hero) {
    finishVeilOnly();
    return () => {};
  }

  const opt = parseOptions();
  const speed = opt.slow ? 0.5 : 1;

  const reduce = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* 项目书没写降级规则，沿用全站既有约定：减弱动效下不做位移与缩放，
     纯装饰的开场动画直接跳到最终状态。 */
  if (opt.skip || reduce) {
    finishVeilOnly();
    return () => {};
  }

  const state = { phase: 'waiting', skipRequested: false, destroyed: false, handle: null };

  /* --------------------------------------------------- 幕布上的图标副本 --
     〔保留 · D133〕开场期间，右上角的搜索 / 菜单图标是**画在幕布里的副本**
     （cloneIcon 克隆而来，与真实按钮同一位置）。因此指针落在副本上，真实
     按钮收不到 click —— 表现为「点菜单图标，开场动画跳到结尾，菜单却没打开」。
     这里把这一下认出来，交给 skip() 做特殊处理：开场立即收尾 + 把点击补回按钮。 */
  const navSearchBtn = document.querySelector('.nav-icon--search');
  const navMenuBtn = document.querySelector('.nav-icon--menu');

  function navButtonFor(event) {
    if (!event || !event.target || typeof event.target.closest !== 'function') return null;
    const icon = event.target.closest('.intro-icon');
    if (!icon) return null;
    if (icon.querySelector('.nav-icon__magnifier')) return navSearchBtn;
    if (icon.querySelector('.menu-bars')) return navMenuBtn;
    return null;
  }

  /* ------------------------------------------------------------- 跳过 -- */

  /* 任意操作 → 平滑跳到最终状态。项目书没有规定「可跳过」，但 4 秒不可操作
     对访客不友好，因此这里允许随时打断。
     滚动类事件还要 preventDefault：不收的话浏览器会先把页面滚掉一段，
     而幕布是 fixed 的，收尾时就会看到页面「已经偏了」。 */
  const scrollLike = [['wheel', { capture: true, passive: false }],
                      ['touchmove', { capture: true, passive: false }],
                      ['keydown', { capture: true }]];
  const tapLike = [['pointerdown', { capture: true, passive: true }],
                   ['touchstart', { capture: true, passive: true }]];

  function skip(e) {
    if (state.phase === 'done' || state.destroyed) return;

    /* 〔保留 · D133〕点的是幕布里的菜单 / 搜索图标副本：意图是「打开菜单 / 搜索」。
       开场**立即收尾**（不播 240ms 的幕布淡出，否则菜单会在黑色幕布背后
       先把自己那套入场动画播完，等幕布淡完就只剩一个静止的最终态），
       然后把这一下补回真实按钮，让菜单 / 搜索照常带着入场动画打开。 */
    const navButton = navButtonFor(e);
    if (navButton) {
      if (e.cancelable) e.preventDefault();
      detach();
      state.skipRequested = true;
      state.phase = 'done';
      if (state.handle) state.handle.finishNow();
      else finishVeilOnly();
      /* 下一拍再点：先让收尾完成，菜单打开时页面已经是最终态 */
      window.setTimeout(() => {
        if (!state.destroyed) navButton.click();
      }, 0);
      return;
    }

    if (e && e.cancelable) e.preventDefault();
    if (state.phase === 'waiting') {
      state.skipRequested = true;
      detach();
      finishVeilOnly();
      state.phase = 'done';
      return;
    }
    if (state.handle) state.handle.skip();
  }

  function detach() {
    for (const [ev, opts] of scrollLike) window.removeEventListener(ev, skip, opts.capture);
    for (const [ev, opts] of tapLike) window.removeEventListener(ev, skip, opts.capture);
  }

  for (const [ev, opts] of scrollLike) window.addEventListener(ev, skip, opts);
  for (const [ev, opts] of tapLike) window.addEventListener(ev, skip, opts);

  /* 前进/后退回到本页：开场已经「看过」，直接最终状态 */
  function onPageShow(e) {
    if (!e.persisted) return;
    if (state.phase === 'waiting') {
      state.skipRequested = true;
      detach();
      finishVeilOnly();
      state.phase = 'done';
    } else if (state.handle) {
      detach();
      state.handle.finishNow();
    }
  }
  window.addEventListener('pageshow', onPageShow);

  /* ------------------------------------------------------- 等图再开场 -- */

  const heroLogo = hero.querySelector('.hero__logo');
  const heroWord = hero.querySelector('.hero__wordmark-img');

  /* 刷新时浏览器可能恢复上次的滚动位置：此时首屏并不在视口里，
     开场会画在屏幕外，收尾后还会落在半截页面上。
     这种情况直接不给开场，比强行拽回顶部礼貌。 */
  const restoredScroll = (window.scrollY || window.pageYOffset || 0) > 8;

  /* 副本与勾勒层都要按真实元素的**渲染矩形**摆放，图片没解码完时矩形是 0，
     量出来会把整个开场摆歪。黑幕已经盖住首帧，多等几十毫秒看不出来；
     但不能无限等：600ms 后无论如何都开始，缺的图会以 0 尺寸被跳过。 */
  whenImagesReady([heroLogo, heroWord]).then(() => {
    if (state.skipRequested || state.destroyed) return;
    if (restoredScroll) {
      detach();
      finishVeilOnly();
      state.phase = 'done';
      return;
    }
    /* 〔保留 · D160〕保险：start() 内部任何一步抛错，都必须立刻落到最终状态。
       否则 data-intro 一直挂着、chrome.js 的安全网又因为 data-intro-started
       让了位，结果就是**黑屏锁死**。抛错时清掉幕布、撤掉标记，页面直接呈现
       最终态，控制台留一条原因。 */
    try {
      state.handle = start();
    } catch (e) {
      if (window.console && console.error) {
        console.error('[GLEAM] 首屏开场动画初始化失败，已直接呈现最终状态：', e);
      }
      state.phase = 'done';
      finishVeilOnly();
      return;
    }
    state.phase = state.handle ? 'running' : 'done';
  });

  return function destroy() {
    state.destroyed = true;
    detach();
    window.removeEventListener('pageshow', onPageShow);
    if (state.handle) state.handle.cleanup();
    else finishVeilOnly();
  };

  /* ------------------------------------------------------------------ */

  function finishVeilOnly() {
    html.removeAttribute('data-intro');
    if (veil) veil.remove();
    const ol = root.querySelector('.intro-outline');
    if (ol) ol.remove();
  }

  function start() {
    /* 告诉 chrome.js 的安全网「已经真正接管」：从这一刻起收尾由本模块负责，
       免得安全网在动画进行到一半时把幕布摘掉。 */
    html.setAttribute('data-intro-started', '');

    const halves = {
      l: veil.querySelector('.veil__half--l'),
      r: veil.querySelector('.veil__half--r'),
    };
    if (!halves.l || !halves.r) {
      finishVeilOnly();
      return null;
    }

    const navLogo = root.querySelector('.site-nav__logo-img');
    const searchBtn = root.querySelector('.nav-icon--search');
    const menuBtn = root.querySelector('.nav-icon--menu');

    /* 白色副本必须落在真实元素的**同一处像素**上，所以全部按视口坐标量取，
       而不是靠 flex 居中重算一遍 —— 任何 1px 偏差都会在交接时暴露。 */
    const copies = [];
    const icons = { search: [], menu: [] };

    for (const side of ['l', 'r']) {
      const box = halves[side].querySelector('.veil__art');
      if (!box) continue;
      for (const img of [heroLogo, heroWord, navLogo]) {
        if (!img) continue;
        const copy = makeCopy(img, box, side);
        if (copy) copies.push(copy);
      }
      if (searchBtn) {
        const node = cloneIcon(searchBtn, '.nav-icon__magnifier', box);
        if (node) icons.search.push(node);
      }
      if (menuBtn) {
        const node = cloneIcon(menuBtn, '.menu-bars', box);
        if (node) icons.menu.push(node);
      }
    }

    const outline = buildOutline([heroLogo, heroWord]);
    const anims = [];
    const wipeAnims = [];

    /* 中轴线上的白点：起笔前亮一下，勾勒一开始就消失（第 18 批） */
    const dot = veil.querySelector('.veil__dot');
    if (dot) {
      const lead = Math.max(TIMELINE.lead, 1);
      anims.push(animate(dot, [
        { opacity: 0, offset: 0, easing: EASE.settle },
        { opacity: 1, offset: TIMELINE.dot.fadeIn / lead, easing: 'linear' },
        { opacity: 1, offset: TIMELINE.dot.holdUntil / lead, easing: EASE.skip },
        { opacity: 0, offset: 1 },
      ], { duration: scaled(lead), delay: 0, easing: 'linear' }));
    }

    /* 勾勒线：每条轮廓一段，按所属阶段取时长与起点 */
    if (outline) {
      for (const rec of ART.paths) {
        const path = outline.querySelector('#i-' + cssId(rec.id));
        if (!path) continue;
        const plan = planOf(rec);
        const delay = at(plan.at);
        const dur = scaled(atLeast(plan.dur, 60));
        anims.push(animate(path,
          [{ strokeDashoffset: String(rec.length) }, { strokeDashoffset: '0' }],
          { duration: dur, delay: delay, easing: EASE.draw }));
        /* 透明度保护（第 18 批）：隐藏态是 dashoffset = 长度，此时 dash 恰好
           收缩成起点上的一个「零长度线段」，而 stroke-linecap: round 会给它画一个
           与线宽同大的圆点 —— 在黑屏上就是一枚脏点（起笔前那段静默拍里尤其明显）。
           这段 120ms 的淡入把那些点一起藏掉：真正开始画时路径本来也只有一笔的点，
           所以看不出任何「淡入」痕迹。 */
        anims.push(animate(path, [{ opacity: 0 }, { opacity: 1 }],
          { duration: Math.min(120, Math.max(40, dur * 0.2)), delay: delay, easing: 'linear' }));
      }
    }

    /* 图标：直接画最终图形本身（没有额外轮廓层，也不需要之后替换） */
    anims.push(...drawIcons(icons));

    /* 真实图形淡入：只作用在幕布里的白色副本上。真实黑色图形一直待在页面层、
       被幕布遮住；幕布滑开时它已经是最终态，所以不会「淡入两次」或先黑后白。 */
    for (const el of copies) {
      anims.push(animate(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: scaled(TIMELINE.real.dur),
        delay: at(TIMELINE.real.at),
        easing: EASE.settle,
      }));
    }

    /* 勾勒线同一阶段整体淡出（不是逐条退场、不是擦除、不是移动） */
    if (outline) {
      anims.push(animate(outline, [{ opacity: 1 }, { opacity: 0 }], {
        duration: scaled(TIMELINE.outlineOut.dur),
        delay: at(TIMELINE.outlineOut.at),
        easing: EASE.settle,
      }));
    }

    /* 黑幕展开：四段位移共用同一组 duration / delay / easing，进度完全一致；
       图形变色由幕布遮盖关系直接得出（见文件头说明 ①）。 */
    const wipeOpts = {
      duration: scaled(TIMELINE.wipe.dur),
      delay: at(TIMELINE.wipe.at),
      easing: EASE.wipe,
      fill: 'both',
    };
    wipeAnims.push(
      animate(halves.l, [{ transform: 'translateX(0)' }, { transform: 'translateX(-50vw)' }], wipeOpts),
      animate(halves.r, [{ transform: 'translateX(0)' }, { transform: 'translateX(50vw)' }], wipeOpts)
    );
    for (const side of ['l', 'r']) {
      const box = halves[side].querySelector('.veil__art');
      if (!box) continue;
      wipeAnims.push(animate(box, [
        { transform: 'translateX(0)' },
        { transform: 'translateX(' + (side === 'l' ? '50vw' : '-50vw') + ')' },
      ], wipeOpts));
    }
    anims.push(...wipeAnims);

    /* ------------------------------------------------------ 收尾与兜底 -- */

    let done = false;
    let safety = 0;
    let onTime = 0;

    /* 兜底：两条路都会走到 cleanup ——
       ① 展开动画的 finished（正常路径，与最后一帧对齐）；
       ② 到点的定时器（动画对象没播起来时也能收尾）。
       cleanup 自身是幂等的，谁先到都行。绝不出现「幕布永久挡住页面」。 */
    function cleanup() {
      if (done) return;
      done = true;
      window.clearTimeout(safety);
      window.clearTimeout(onTime);
      detach();
      window.removeEventListener('pageshow', onPageShow);
      /* 摘掉幕布与勾勒层：保证结束后不残留任何遮罩（项目书 §10.6） */
      if (outline) outline.remove();
      veil.remove();
      html.removeAttribute('data-intro');
      html.setAttribute('data-intro-done', '');
      state.phase = 'done';
    }

    safety = window.setTimeout(cleanup, scaled(TAIL_TOTAL) + 1200);
    onTime = window.setTimeout(cleanup, scaled(TAIL_TOTAL) + 40);

    const lastWipe = wipeAnims[wipeAnims.length - 1];
    if (lastWipe && lastWipe.finished) lastWipe.finished.then(cleanup, cleanup);

    /* ------------------------------------------------------------ 跳过 -- */

    function skipNow() {
      if (done) return;
      detach();
      for (const a of anims) {
        try { a.cancel(); } catch (e) { /* 已结束的动画再取消会抛错，忽略 */ }
      }
      /* 取消后前景元素回到初始态，这里把最终态直接写回去，
         再用一次 240ms 的黑幕淡出完成「跳到最终状态」 */
      if (outline) {
        outline.style.opacity = '1';
        animate(outline, [{ opacity: 1 }, { opacity: 0 }],
          { duration: 120, easing: EASE.skip, fill: 'forwards' });
      }
      for (const el of copies) el.style.opacity = '1';
      for (const node of icons.search) revealNodes([node.ring, node.stem]);
      for (const node of icons.menu) revealNodes([node.top, node.bottom]);

      animate(veil, [{ opacity: 1 }, { opacity: 0 }],
        { duration: 240, easing: EASE.skip, fill: 'forwards' }
      ).finished.then(cleanup, cleanup);
    }

    /* ------------------------------------------------------- 调试冻结 -- */

    if (opt.freeze !== null) {
      detach();
      window.clearTimeout(safety);
      for (const a of anims) {
        try {
          a.pause();
          a.currentTime = opt.freeze;
        } catch (e) { /* ignore */ }
      }
      window.__GLEAM_INTRO = { freeze: opt.freeze, anims, cleanup, timeline: TIMELINE };
    } else {
      window.__GLEAM_INTRO = { anims, cleanup, skip: skipNow, timeline: TIMELINE };
    }

    return { cleanup, skip: skipNow, finishNow: cleanup };

    /* ------------------------------------------------- 内部工具函数 -- */

    function drawIcons(nodes) {
      const out = [];
      /* 图标与 Logo 绘制同起同落（第 18 批）：起点= Logo 第一笔，终点= 火焰闭合 */
      const start = TIMELINE.icons.at;
      const span = Math.max(TIMELINE.icons.end - start, 80);

      for (const node of nodes.search) {
        const ring = node.ring;
        const stem = node.stem;
        if (!ring || !stem) continue;
        /* +2：让初始 dash 略长于路径，起点不会留下一个「零长度线段」——
           stroke-linecap: round 会给它画一个与线宽同大的圆点，在黑屏上像脏点。 */
        const ringLen = Math.ceil(ring.getTotalLength()) + 2;
        const stemLen = Math.ceil(stem.getTotalLength()) + 2;
        setDash(ring, ringLen);
        setDash(stem, stemLen);

        /* 整段 = span。圆圈占前 60%，斜柄与它重叠 5% 起步、到 span 末尾结束。 */
        const split = TIMELINE.icons.ring;
        const ringDur = span * split;
        const stemFrom = span * (split - 0.05);
        const stemDur = span - stemFrom;
        /* 项目书 §5.1：从圆圈与斜柄的连接焦点起笔，沿圆圈逆时针一整圈回到焦点，
           再从焦点向右下画出斜柄。圆圈已改成等价的 arc path（chrome.js），
           其路径方向就是逆时针，因此 dash 正序播放即为要求的绘制方向。 */
        out.push(animate(ring,
          [{ strokeDashoffset: String(ringLen) }, { strokeDashoffset: '0' }],
          { duration: scaled(ringDur), delay: at(start), easing: EASE.draw }));
        out.push(animate(stem,
          [{ strokeDashoffset: String(stemLen) }, { strokeDashoffset: '0' }],
          { duration: scaled(stemDur), delay: at(start + stemFrom), easing: EASE.draw }));
        /* 同上的「零长度线段圆点」保护 */
        for (const el of [ring, stem]) {
          out.push(animate(el, [{ opacity: 0 }, { opacity: 1 }],
            { duration: 100, delay: at(start), easing: 'linear' }));
        }
      }

      for (const node of nodes.menu) {
        const top = node.top;
        const bottom = node.bottom;
        if (!top || !bottom) continue;
        /* 上图右→左、下图左→右：用 clip-path 揭示，不动几何 ——
           这两条线还要负责「聚拢 → 转 X」，几何留给那套动画。 */
        top.style.clipPath = 'inset(0 0 0 100%)';
        bottom.style.clipPath = 'inset(0 100% 0 0)';
        /* 两条线保留 80ms 错开，但**结束时间都对齐到 span 末端** */
        const stagger = Math.min(TIMELINE.icons.stagger, span - 60);
        out.push(animate(top,
          [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }],
          { duration: scaled(span), delay: at(start), easing: EASE.draw }));
        out.push(animate(bottom,
          [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
          { duration: scaled(span - stagger), delay: at(start + stagger), easing: EASE.draw }));
      }
      return out;
    }

    function planOf(rec) {
      if (rec.src === 'word') {
        const glyphAt = TIMELINE.word.at + (rec.glyph || 0) * TIMELINE.word.stagger;
        const inner = wordInnerIndex(rec);
        const dur = Math.min(TIMELINE.word.dur,
          Math.max(TIMELINE.word.minDur, rec.length / TIMELINE.word.penSpeed));
        return { at: glyphAt + inner * TIMELINE.word.innerStagger, dur: dur };
      }
      const key = rec.group + '/' + rec.stage;
      if (key === 'core-inner/slitBottom') return s(TIMELINE.slit);
      if (key === 'core-inner/apex') return s(TIMELINE.innerApex);
      if (key === 'core-outer/apex') return s(TIMELINE.outerApex);
      return s(TIMELINE.flame);
    }

    function s(t) {
      return { at: t.at, dur: t.dur };
    }

    function wordInnerIndex(rec) {
      /* 同一个字里，最长的那条（字的整体外形）先画，零碎小轮廓随后 ——
         读起来像笔先走外形、再补内部细节，而不是东一笔西一笔。 */
      const same = ART.paths.filter((r) => r.src === 'word' && r.glyph === rec.glyph);
      same.sort((a, b) => b.length - a.length);
      const i = same.findIndex((r) => r.id === rec.id);
      return i < 0 ? 0 : i;
    }
  }

  /* 所有时间都过一遍缩放，方便 ?intro=slow 逐段校准 */
  function scaled(ms) {
    return Math.round(ms / speed);
  }

  /* 阶段延迟：TIMELINE 里的 at 一律是「相对起笔」的时间，
     真正的延迟要加上起笔前那一拍 lead（中轴白点）。 */
  function at(ms) {
    return Math.round((TIMELINE.lead + ms) / speed);
  }
}

/* ==========================================================================
   小工具
   ========================================================================== */

function atLeast(v, min) {
  return Math.max(v, min);
}

function cssId(id) {
  return String(id).replace(/[^\w-]/g, '_');
}

function setDash(el, len) {
  el.style.strokeDasharray = len + ' ' + len;
  el.style.strokeDashoffset = String(len);
}

function revealNodes(nodes) {
  for (const el of nodes) {
    if (!el) continue;
    el.style.strokeDashoffset = '0';
    el.style.clipPath = 'inset(0 0 0 0)';
  }
}

function animate(el, frames, opts) {
  if (!el || typeof el.animate !== 'function') {
    return { finished: Promise.resolve(), cancel() {}, pause() {}, currentTime: 0 };
  }
  return el.animate(frames, Object.assign({ fill: 'both' }, opts));
}

function isUsable(rect) {
  return rect && rect.width > 0.5 && rect.height > 0.5;
}

/* 白色副本：尺寸与位置照抄真实元素的视口矩形，因此与真实图形严丝合缝。
   副本不带原元素的 class，避免继承 drop-shadow 之类只属于真实图形的效果。 */
function makeCopy(img, box, side) {
  const rect = img.getBoundingClientRect();
  if (!isUsable(rect)) return null;

  const el = img.cloneNode(false);
  el.removeAttribute('id');
  el.removeAttribute('loading');
  el.className = 'intro-copy';
  el.alt = '';
  el.setAttribute('aria-hidden', 'true');
  el.dataset.copy = side;
  placeAt(el, rect);
  box.appendChild(el);
  return el;
}

function placeAt(el, rect) {
  el.style.left = rect.left + 'px';
  el.style.top = rect.top + 'px';
  el.style.width = rect.width + 'px';
  el.style.height = rect.height + 'px';
}

/* 图标副本：克隆真实图形的内部结构（不是另画一套），位置取按钮的视口矩形。
   于是「画出来的」就是最终图标本身，位置也对得上，结束后不需要替换。 */
function cloneIcon(btn, selector, box) {
  const src = btn.querySelector(selector);
  if (!src) return null;

  const rect = btn.getBoundingClientRect();
  if (!isUsable(rect)) return null;

  const wrap = document.createElement('span');
  wrap.className = 'intro-icon';
  wrap.setAttribute('aria-hidden', 'true');
  placeAt(wrap, rect);
  wrap.appendChild(src.cloneNode(true));
  box.appendChild(wrap);

  const node = wrap.firstElementChild;

  if (selector === '.nav-icon__magnifier') {
    return {
      root: wrap,
      ring: node.querySelector('.nav-icon__ring'),
      stem: node.querySelector('.nav-icon__stem'),
    };
  }
  const marks = node.querySelectorAll('.menu-bars__mark');
  return { root: wrap, top: marks[0] || null, bottom: marks[1] || null };
}

/* ==========================================================================
   勾勒层
   --------------------------------------------------------------------------
   坐标沿用素材的源图像素，所以只要把 SVG 摆到「与真实图片同一处方框」上，
   路径就自动与图片对齐 —— 不需要逐条路径做偏移补偿。
   preserveAspectRatio="none" + 精确的宽高，让 viewBox 与原图之间是纯线性映射；
   若用默认的 meet，viewBox 与图片比例差千分之几就会产生 1px 级错位。
   ========================================================================== */

function buildOutline(images) {
  const wrap = document.createElement('div');
  wrap.className = 'intro-outline';
  wrap.setAttribute('aria-hidden', 'true');

  /* 先把两层的「实测矩形 + 素材尺寸」收集齐，再统一算线宽（见下面的补偿） */
  const entries = [];
  for (const src of ['logo', 'word']) {
    const img = src === 'logo' ? images[0] : images[1];
    const meta = ART[src];
    if (!img || !meta) continue;
    const rect = img.getBoundingClientRect();
    if (!isUsable(rect)) continue;
    entries.push({ src, meta, rect });
  }
  if (!entries.length) return null;

  /* 线宽补偿（第 21 批）
     ------------------------------------------------------------------
     --intro-outline-w 的单位是**源图像素**，屏幕上实际粗细 = 该值 × (显示宽 ÷ 素材宽)。
     文字按 --hero-wordmark-scale 放大后，这个系数跟着变大，文字的勾勒线就会比
     Logo 的粗一截（+36% 时是 2.1px 对 1.56px，并排看很明显）。
     这里以 Logo 的渲染宽度为基准，把文字那条按比例折回去 ——
     两层在屏幕上始终一样粗，而且 Logo 的粗细不受本改动影响。
     基准取 Logo 是因为它的尺寸不由 --hero-wordmark-scale 决定。 */
  const rootStyle = getComputedStyle(document.documentElement);
  const baseUser = parseFloat(rootStyle.getPropertyValue('--intro-outline-w')) || 3.6;
  const base = entries.find((e) => e.src === 'logo') || entries[0];
  const baseCssPx = baseUser * (base.rect.width / base.meta.w);

  for (const { src, meta, rect } of entries) {
    const vb = meta.viewBox;
    const sx = rect.width / meta.w;
    const sy = rect.height / meta.h;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', vb.join(' '));
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.left = (rect.left + vb[0] * sx) + 'px';
    svg.style.top = (rect.top + vb[1] * sy) + 'px';
    svg.style.width = (vb[2] * sx) + 'px';
    svg.style.height = (vb[3] * sy) + 'px';
    /* 把「想要的屏幕线宽」换算回本层自己的用户单位 */
    svg.style.strokeWidth = (baseCssPx / sx).toFixed(3);

    for (const rec of ART.paths) {
      if (rec.src !== src) continue;
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('id', 'i-' + cssId(rec.id));
      path.setAttribute('d', rec.d);
      path.style.setProperty('--intro-len', String(rec.length));
      svg.appendChild(path);
    }

    wrap.appendChild(svg);
  }

  document.body.appendChild(wrap);
  return wrap;
}

/* ==========================================================================
   等图就绪
   --------------------------------------------------------------------------
   图片没解码完时渲染矩形是 0，量出来会把副本与勾勒层摆歪。
   黑幕已盖住首帧，多等几十毫秒看不出来；但不能无限等，600ms 后照常开始。 */
function whenImagesReady(images, timeout = 600) {
  const list = images.filter(Boolean);
  if (!list.length || typeof list[0].decode !== 'function') return Promise.resolve();

  const decoded = Promise.all(list.map((img) => img.decode().catch(() => {})));
  const timer = new Promise((resolve) => window.setTimeout(resolve, timeout));
  return Promise.race([decoded, timer]).catch(() => {});
}

/* ==========================================================================
   开关
   --------------------------------------------------------------------------
   ?intro=0            关掉开场（直接最终状态），方便对比最终版式
   ?intro=slow         0.5 倍速播放，便于逐段校准节奏
   ?intro=freeze=毫秒   冻结在该时刻，便于截图验收（日常不使用）
   ========================================================================== */

function parseOptions(search) {
  const q = new URLSearchParams(search === undefined ? window.location.search : search);
  const raw = (q.get('intro') || '').trim();
  const opt = { skip: false, slow: false, freeze: null };
  if (!raw) return opt;
  if (raw === '0' || raw === 'off') { opt.skip = true; return opt; }
  if (raw === 'slow') { opt.slow = true; return opt; }
  const m = /^freeze(?:=(\d+))?$/.exec(raw);
  if (m) opt.freeze = m[1] ? Number(m[1]) : 0;
  return opt;
}
