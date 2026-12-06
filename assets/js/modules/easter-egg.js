/* ==========================================================================
   GLEAM · Logo 五次点击彩蛋（规范 §7）
   --------------------------------------------------------------------------
   需求：连续点击 Logo 5 次 → 进入隐藏页面。
        隐藏页面内容尚未确定，此处只做「检测逻辑 + 路由落点」的预留，
        以后新增彩蛋内容不需要改动本文件。

   设计：
     · 计数在 withinMs 时间窗内有效，超时自动归零，避免误触发；
     · **必须阻止 Logo 的默认导航**。Logo 是指向站点根的链接，
       若放行，第一次点击就会刷新页面，计数永远到不了 5 ——
       这正是此前彩蛋「未正常启用」的原因。
     · 未达成彩蛋时，Logo 的常规语义仍是「回首页」；
       但**在彩蛋页上不再承担退出功能**（用户 2026-09-26 要求），
       退出彩蛋页只能通过页面里的「返回首页」按钮。
   ========================================================================== */

function siteRoot() {
  if (window.GLEAM_CHROME && window.GLEAM_CHROME.siteRoot) return window.GLEAM_CHROME.siteRoot;
  return new URL('./', window.location.href).href;
}

function normalizePath(pathname) {
  return pathname.replace(/index\.html$/, '');
}

export function initEasterEgg({ goTo = null } = {}) {
  const cfg = (window.GLEAM_CHROME && window.GLEAM_CHROME.easterEgg) || null;
  if (!cfg || cfg.enabled === false) return;

  const logo = document.getElementById('site-logo');
  if (!logo) return;

  const required = cfg.clicks || 5;
  const windowMs = cfg.withinMs || 2500;
  const eggUrl = new URL(cfg.target || 'secret/', siteRoot());

  const onEggPage = () =>
    normalizePath(window.location.pathname) === normalizePath(eggUrl.pathname);

  let count = 0;
  let timer = 0;

  function reset() {
    count = 0;
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
  }

  logo.addEventListener('click', (event) => {
    /* 关键：拦住默认导航，否则第一次点击就刷新页面，计数被清零 */
    event.preventDefault();

    count += 1;

    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(reset, windowMs);

    if (count >= required) {
      /* 达成：进入隐藏页面 */
      reset();
      window.location.href = eggUrl.href;
      return;
    }

    /* 未达成彩蛋：
       · 已经在彩蛋页上 → 什么也不做。
         不让 Logo 在彩蛋页变成「隐形的退出开关」—— 既与彩蛋计数语义冲突，
         也不符合用户要求（退出彩蛋页应当通过页面里的返回按钮）。
       · 其他页面 → Logo 仍然是「回首页」，交给 overlay.goTo 统一处理
         （同页则平滑回顶，跨页则导航），与菜单项共用同一套跳转逻辑。 */
    if (onEggPage()) return;

    if (typeof goTo === 'function') {
      goTo('');
    } else {
      window.location.href = new URL('', siteRoot()).href;
    }
  });

  /* 页面切到后台时清零，避免跨会话累计 */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset();
  });
}
