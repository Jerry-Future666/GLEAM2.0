/* ==========================================================================
   GLEAM · 首页「进入区域」背景视频
   --------------------------------------------------------------------------
   需求（用户 2026-10-06，第 10 / 11 / 12 批修订）：
     · 首屏（Logo 版块）的背景换成三段实拍视频，一律 0.5 倍速；
     · 按**北京时间**轮换：
         06:00–18:00        白天素材，循环播放
         18:00              转场素材，**只播一次**
         转场播完 → 立刻接黄昏素材，循环播放，直到次日 06:00
         次日 06:00         直接切回白天素材（不再有转场）
     · 页面开着跨过上述时间点时同样生效。
     · 出场顺序：**先出现背景，再缓缓浮出 Logo 与文字**（第 12 批）。

   工程要点：
     · 时区不依赖访问者设备。用「epoch + 8 小时」再取 getUTC* 得到北京时间，
       海外访问者看到的仍然是北京时间对应的素材，而不是他当地的时段。
     · **0.5 倍速必须在起播之后再落一次**：在起播之前设下的 playbackRate，
       Safari 等浏览器会在真正开始播放的那一刻复位成 1。因此每一层都常驻
       playing 与 ratechange 两个监听（见「0.5 倍速的双层保险」）。
     · **出场顺序的信号**：背景就绪时给 <html> 打上 data-hero-ready，
       Logo 与文字据此才缓缓浮现；另有 2.5 秒硬兜底，任何意外都不会让
       首屏文字一直不出来（时序写在 home.css 的 --hero-enter-* 里）。
     · 两个 <video> 交替承载。切换时先让下一层加载并**出画面**
       （首帧可解码或已起播），再交叉淡化，因此换段过程中屏幕上始终有画面，
       不会闪出白底；新素材没有成功出画面之前旧素材不会被卸载。
     · 「转场只播一次」由两件事保证：
         ① 转场那一层**不循环**（loop = false），其余两层循环；
         ② 它播完（ended）立刻点名切到黄昏 —— 不经过时间判定，
            因为转场刚结束时时钟可能还停在「18:00 这一分钟」里。
       另外用「同一天只播一次」的日期标记兜底，避免复查定时器把它重播一遍。
     · 只有确认这一层真的能出画面才加 .is-active 由 CSS 淡入。两者都没来
       （网络或解码失败）时，首屏安静地退回改动前的纯白底 + Logo，
       不会出现黑框或空视频框。
     · iOS 低电量模式会拒绝「没有用户手势」的自动播放。这种情况下先显示
       首帧静帧（静态画面，不是空白），并等用户第一次触碰页面再续播。
     · 尊重 prefers-reduced-motion：这类背景是持续运动的画面，
       没有「更温和的等效反馈」可做，因此完全不加载（连下载都不发起）。
       页面打开期间用户切换该设置也会即时响应。
     · 尊重 navigator.connection.saveData：省流量模式下同样不加载。
     · 视频在 window load 之后才开始加载，Logo 与首帧不被 8–18MB 的文件拖慢。
   ========================================================================== */

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* 白天开始 / 转场开始（北京时间，单位为「当日第几分钟」） */
const DAY_START_MIN = 6 * 60;          /* 06:00 */
const TRANSITION_START_MIN = 18 * 60;  /* 18:00 */

/* 播放速度：用户要求 0.5 倍速。这里不做成 CSS 变量 ——
   playbackRate 没有对应的 CSS 属性，放两处反而会变成两份来源。 */
const PLAYBACK_RATE = 0.5;

/* 首屏出场顺序的信号：背景就绪时给 <html> 打上 data-hero-ready，
   Logo 与文字据此开始浮现（时序写在 home.css 的 --hero-enter-* 里）。 */
const READY_ATTR = 'data-hero-ready';

/* 「不播视频」时的就绪停顿（减弱动效 / 省流量 / 没有容器 / 素材加载失败）：
   背景就是纯白底，稍等一下再出文字，保持与有视频时一致的节奏。 */
const READY_QUIET_MS = 400;

/* 兜底：不管发生什么（视频迟迟不就绪、模块中途报错），
   文字都不会一直不出来。这个计时在函数最开头就挂上。 */
const READY_FALLBACK_MS = 2500;

/* 时段复查间隔。用它覆盖「页面开着跨过 06:00 / 18:00」的情形；
   后台标签页的定时器被浏览器节流到约每分钟一次，这个间隔刚好够用。
   18:00 的转场判定是按「整分钟」划的，因此这一次复查必然落在窗口内，
   不会因为复查晚了几十秒就漏掉转场。 */
const RECHECK_MS = MINUTE;

const FADE_FALLBACK_MS = 900;

/* 时段 → 素材来源属性 + 是否循环。
   素材路径写在 HTML 里（结构归 HTML），脚本只负责选段与播放方式。 */
const SEGMENTS = {
  day: { attr: 'videoDay', loop: true },
  /* 转场只播一次，因此**不循环**；播完由 ended 接管切到黄昏 */
  dayToDusk: { attr: 'videoDayToDusk', loop: false },
  dusk: { attr: 'videoDusk', loop: true },
};

/**
 * 北京时间当前应该播哪一段（纯时间函数，不含「已经播过」的状态）。
 *
 *   06:00–18:00            白天
 *   18:00（这一分钟内）     转场
 *   18:01–次日 06:00       黄昏
 *
 * 转场判定取「18:00 这一分钟」而不是 18:00 那一瞬间：
 * 复查是每分钟一次，这样页面本来就开着时必然能撞进窗口，不会漏掉转场；
 * 恰好在这一分钟内打开页面的人也能看到完整的转场。
 *
 * @param {number} [now] epoch 毫秒
 * @returns {'day'|'dayToDusk'|'dusk'}
 */
export function desiredSegment(now = Date.now()) {
  const beijing = new Date(now + BEIJING_OFFSET_MS);
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes();

  if (minutes >= DAY_START_MIN && minutes < TRANSITION_START_MIN) return 'day';
  if (minutes === TRANSITION_START_MIN) return 'dayToDusk';
  return 'dusk';
}

/* 北京时间的「日期键」，用于「转场同一天只播一次」的判定。
   跨过 18:00 之后进入新的一天，键值不变，因此不会重播；
   到第二天 18:00 键值已变，转场会正常再播一次。 */
function beijingDateKey(now = Date.now()) {
  const d = new Date(now + BEIJING_OFFSET_MS);
  return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
}

/* 下一个 06:00 / 18:00 边界距现在多少毫秒（用于让切换更准，见 apply 的注释） */
function msUntilNextBoundary(now = Date.now()) {
  const shifted = now + BEIJING_OFFSET_MS;
  const dayStart = Math.floor(shifted / DAY) * DAY;   /* 北京当天 00:00（偏移空间） */
  const candidates = [
    dayStart + DAY_START_MIN * MINUTE,
    dayStart + TRANSITION_START_MIN * MINUTE,
    dayStart + DAY + DAY_START_MIN * MINUTE,
  ];
  for (const c of candidates) {
    if (c > shifted) return c - shifted;
  }
  return candidates[candidates.length - 1] - shifted;
}

/* MediaQueryList 的事件监听：Safari 13 及更早只有已废弃的 addListener。 */
function onMediaChange(mql, handler) {
  if (mql.addEventListener) {
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }
  if (mql.addListener) {
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }
  return () => {};
}

/**
 * 本地预览用的「强制时段」。
 * 在地址栏加 `?hero=day` / `?hero=dayToDusk` / `?hero=dusk` 即可跳过时间判定，
 * 直接看某一段素材 —— 否则要验收另外两段就只能等到那个时间点或改系统时钟。
 * 只接受这三个已知取值，其余一律忽略，因此线上留着也没有副作用。
 * （强制 `dayToDusk` 同样遵循「只播一次」，播完即接黄昏，与真实流程一致。）
 * @param {string} [search]
 * @returns {''|'day'|'dayToDusk'|'dusk'}
 */
export function segmentOverride(search = window.location.search) {
  const value = new URLSearchParams(search).get('hero') || '';
  return Object.prototype.hasOwnProperty.call(SEGMENTS, value) ? value : '';
}

/* 从 CSS 自定义属性读毫秒数（同 D50：时间只有一个来源，不在 JS 里另写一份） */
function tokenMs(el, name, fallback) {
  const value = parseFloat(getComputedStyle(el).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

export function initHeroVideo({ root = document } = {}) {
  const html = document.documentElement;

  /* 首屏出场已由「开场动画」接管（第 16 批）：
     它自己安排「勾勒 → 真实图形淡入 → 黑幕展开」的顺序，
     这里再写 data-hero-ready 会去抢同一批元素（其实是空抢，
     因为对应的 CSS 已在 home.css 4.1 撤掉），因此直接不参与。
     判定条件就是开场标记 —— 它在 chrome.js 里、正文解析前就已写好。 */
  if (html.hasAttribute('data-intro')) return function destroy() {};

  /* ------------------------------------------------- 首屏出场顺序的信号 --
     背景就绪 → 给 <html> 打 data-hero-ready → Logo 与文字开始缓缓浮现
     （时长与延迟写在 home.css 的 --hero-enter-* 里）。

     这个兜底计时**必须挂在最前面**：后面任何一步出意外（浏览器缺某个 API、
     素材处理异常……），它仍会触发，首屏文字不会一直不出来。
     后到的、更早的判定（例如视频真的起播了）会把它提前。 */
  let readyTimer = 0;
  let readyDone = false;

  function markReady(delay = 0) {
    if (readyDone) return;
    window.clearTimeout(readyTimer);
    readyTimer = window.setTimeout(() => {
      readyDone = true;
      html.setAttribute(READY_ATTR, '');
    }, Math.max(0, delay));
  }

  markReady(READY_FALLBACK_MS);

  const bg = root.querySelector('.hero__bg');
  const layers = bg ? Array.from(bg.querySelectorAll('video')) : [];

  /* 没有视频层：背景就是纯白底。稍作停顿再出文字，节奏与有视频时一致 */
  if (!bg || !layers.length) {
    markReady(READY_QUIET_MS);
    return () => {};
  }

  const saveData = !!(navigator.connection && navigator.connection.saveData);
  if (saveData) {
    markReady(READY_QUIET_MS);
    return () => {};
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const fadeMs = tokenMs(bg, '--hero-video-fade', FADE_FALLBACK_MS);

  /* 本地预览时可用 ?hero=… 强制某一段素材；线上正常访问时为空串 */
  const override = segmentOverride();

  let active = -1;      /* 当前显示的层下标；-1 表示还没有任何一层出画面 */
  let currentKey = '';  /* 当前时段；空串表示尚未开始 */
  let transitionDate = '';  /* 已经播过转场的北京日期 */
  let timer = 0;
  let boundaryTimer = 0;
  let started = false;

  /* 每次选段自增。用来作废「上一轮残留的异步回调」——
     例如自动播放被拒后挂起的手势续播，可能在时段已经切走之后才成功起播。 */
  let generation = 0;

  /* 无法播放的时段：不再反复重试（网络一直不通时避免每分钟一次的重连风暴）。
     跨到下一个时段会换 key，于是会自动重新尝试。 */
  const failed = new Set();

  function setRate(video) {
    /* 0.5 倍速。注意：**必须在真正起播之后再落一次**（见下面挂的 playing 监听）——
       在起播之前设的 playbackRate，Safari 等浏览器会在起播那一刻复位成 1，
       旧实现就是在这里失手的：它只设了一次，而且监听器已经被 cleanup 摘掉了。 */
    video.defaultPlaybackRate = PLAYBACK_RATE;
    if (video.playbackRate !== PLAYBACK_RATE) video.playbackRate = PLAYBACK_RATE;
  }

  function release(video) {
    video.removeAttribute('src');
    video.load();   /* 中断下载并释放缓冲与解码器 */
  }

  /* iOS 低电量模式等情况下，无手势的自动播放会被拒绝。
     这时先摆着首帧静帧（不是空白），等用户第一次触碰页面 ——
     那一下就算手势，play() 会被放行，画面再自然动起来。 */
  function armGestureResume(video) {
    function resume() {
      document.removeEventListener('pointerdown', resume);
      document.removeEventListener('touchstart', resume);
      document.removeEventListener('keydown', resume);

      if (!video.paused) return;
      const playing = video.play();
      if (playing && typeof playing.then === 'function') {
        playing.then(() => setRate(video)).catch(() => {});
      }
    }

    document.addEventListener('pointerdown', resume, { passive: true });
    document.addEventListener('touchstart', resume, { passive: true });
    document.addEventListener('keydown', resume);
  }

  /* 转场只播一次：播完立刻接黄昏循环。
     直接点名 dusk，不经过时间判定 —— 转场刚结束时时钟可能还停在
     「18:00 这一分钟」里，按判定走会把自己又选一遍。 */
  for (const video of layers) {
    video.addEventListener('ended', () => {
      if (video.loop) return;                    /* 循环的层不会 ended，双保险 */
      if (layers[active] === video) show('dusk');
    });

    /* 0.5 倍速的两道保险（这里的监听是**常驻**的，不会随选段被摘掉）：
       ------------------------------------------------------------------
       ① playing：起播之后才落倍速。这是关键 —— 在起播前设的值，
          部分浏览器（Safari 尤其）会在真正开始播放的那一刻复位成 1；
       ② ratechange：无论谁（浏览器、别的脚本、用户）把倍速改回别的值，
          都立刻压回 0.5。改回时会再触发一次 ratechange，
          但那时已经是 0.5，条件不成立，不会自激。 */
    video.addEventListener('playing', () => {
      setRate(video);
      /* 若浏览器压根不接受 0.5（极少数内核会忽略 playbackRate<1），
         在这里留一条明确记录，便于排查「看起来还是原速」的问题。 */
      if (video.playbackRate !== PLAYBACK_RATE) {
        console.warn('[hero-video] 浏览器未接受 0.5 倍速，当前 playbackRate =',
                     video.playbackRate);
      }
    });

    video.addEventListener('ratechange', () => {
      if (video.playbackRate !== PLAYBACK_RATE) setRate(video);
    });
  }

  function show(key) {
    const segment = SEGMENTS[key];
    const url = segment && bg.dataset[segment.attr];
    if (!url) return;

    const gen = ++generation;
    const next = layers[(active + 1) % layers.length];
    /* layers.length === 1 时「下一层」就是自己，不能把它当成旧层卸载 */
    const prev = active >= 0 && layers[active] !== next ? layers[active] : null;

    let settled = false;

    function cleanup() {
      next.removeEventListener('loadeddata', onReady);
      next.removeEventListener('playing', onReady);
      next.removeEventListener('error', onFailure);
    }

    /* 首帧可解码（loadeddata）或真正开始播放（playing），先到先算。
       不只看 playing：自动播放被拒时 loadeddata 仍会来，
       那一帧依然是有内容的画面，比一直停在纯白底好。 */
    function onReady() {
      if (settled) return;
      cleanup();

      /* 这一轮已经被新的选段取代：安静收场。
         这里**不要**去 pause / release 这个元素 ——
         选层永远取「当前层的下一层」，而当前层只在成功出画面时才变，
         因此同一元素上的残留轮次与最新轮次指向的是同一个 <video>，
         它正由最新一轮负责加载，收拾它反而会把刚要显示的画面按停。 */
      if (gen !== generation) return;

      settled = true;
      setRate(next);
      next.classList.add('is-active');
      /* 背景出画面了 → 让 Logo 与文字开始浮现（CSS 里再延迟一点，先让背景立住） */
      markReady(0);

      if (prev) {
        prev.classList.remove('is-active');
        /* 等淡出真正结束再卸载旧层：提前释放会让它整片变黑，
           而此刻它仍然可见（正在淡出）。 */
        window.setTimeout(() => {
          if (!prev.classList.contains('is-active')) release(prev);
        }, fadeMs);
      }

      active = layers.indexOf(next);
      currentKey = key;
    }

    /* 加载或解码失败：不动上一层，也不加 .is-active —— 屏幕上保持现状，
       最差退回原来那个纯白首屏 + Logo。 */
    function onFailure() {
      if (settled) return;
      settled = true;
      cleanup();
      release(next);
      failed.add(key);
      /* 背景出不来 → 不要拖着文字一起等，按「不播视频」的节奏放出来 */
      markReady(READY_QUIET_MS);
    }

    next.addEventListener('loadeddata', onReady);
    next.addEventListener('playing', onReady);
    next.addEventListener('error', onFailure);

    next.muted = true;                 /* iOS 自动播放的前提，属性之外再用脚本兜一次 */
    next.loop = segment.loop;          /* 转场不循环；同一元素换段时这里会改回来 */
    next.defaultPlaybackRate = PLAYBACK_RATE;
    next.src = url;
    next.load();

    /* 转场一旦选定就算「今天已经播过」，避免复查定时器在 18:00 这一分钟内
       把它重播一遍（选段失败时会退回黄昏，而不是卡死在转场上）。 */
    if (key === 'dayToDusk') transitionDate = beijingDateKey();

    const playing = next.play();
    if (playing && typeof playing.catch === 'function') {
      playing.catch(() => {
        /* 自动播放被拒（iOS 低电量模式 / 浏览器策略）。
           不再每分钟重试，改为等用户第一次触碰页面续播；
           此时监听器仍在，续播成功后会经 loadeddata / playing 正常进入显示。 */
        if (gen !== generation) return;
        failed.add(key);
        armGestureResume(next);
        /* 连首帧都没能显示出来的话（没有 loadeddata），文字也不该继续等 */
        if (active < 0) markReady(READY_QUIET_MS);
      });
    }
  }

  /* 回到「没有背景视频」的初始状态（用户开启减弱动态效果时） */
  function stop() {
    generation++;   /* 作废在途回调 */
    for (const video of layers) {
      video.pause();
      video.classList.remove('is-active');
      if (video.hasAttribute('src')) release(video);
    }
    active = -1;
    currentKey = '';
  }

  /* 综合「时间判定」与「转场今天是否已经播过」，得出此刻该显示的时段 */
  function effectiveSegment() {
    const desired = override || desiredSegment();
    if (desired !== 'dayToDusk') return desired;
    /* 转场只播一次：同一天只要已经播过，这一刻就当作黄昏 */
    return beijingDateKey() === transitionDate ? 'dusk' : 'dayToDusk';
  }

  function apply() {
    if (reduced.matches) {
      if (active >= 0 || currentKey) stop();
      /* 减弱动效时不播视频，背景是纯白底 —— 文字照常浮出，只是不用等视频 */
      markReady(READY_QUIET_MS);
      return;
    }

    const key = effectiveSegment();
    if (key === currentKey || failed.has(key)) return;
    show(key);
  }

  /* 把下一次切换安排到整点边界上。
     只靠每分钟的复查也够用，但那样 06:00 与 18:00 的切换最多会晚 60 秒；
     精确计时让「18:00 播转场」「06:00 切白天」都落在点上。
     定时器被系统睡眠拖晚时，复查会把状态纠回来。 */
  function scheduleBoundary() {
    window.clearTimeout(boundaryTimer);
    boundaryTimer = window.setTimeout(() => {
      apply();
      scheduleBoundary();
    }, msUntilNextBoundary() + 50);
  }

  function start() {
    if (started) return;
    started = true;
    apply();
    timer = window.setInterval(apply, RECHECK_MS);
    scheduleBoundary();
  }

  const offReduced = onMediaChange(reduced, apply);

  /* 延后到 window load：首屏的 Logo 与首帧先落定，再开始拉视频。
     这段时间里首屏就是纯白底 + Logo，因此等待是无感的。 */
  if (document.readyState === 'complete') {
    window.setTimeout(start, 0);
  } else {
    window.addEventListener('load', () => window.setTimeout(start, 0), { once: true });
  }

  return function destroy() {
    window.clearInterval(timer);
    window.clearTimeout(boundaryTimer);
    window.clearTimeout(readyTimer);
    offReduced();
    stop();
  };
}
