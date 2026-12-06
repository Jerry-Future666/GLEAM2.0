/* ==========================================================================
   GLEAM · 导航主题侦测
   --------------------------------------------------------------------------
   规范 §5.1：导航主题由「当前主要页面区域的主题颜色」决定，
              切换需自然过渡，不得在区域边界产生突兀跳变。

   实现方式（助手决定，规范 §13）：
     页面各主要区域用 data-theme="dark" | "light" 标注。
     在导航所在的探测带（导航中线）取样，找到覆盖该点的区域，
     把它声明的主题写到 <html data-nav-theme> 上。
     颜色过渡完全交给 CSS 变量 + transition，JS 只负责状态判定，
     因此滚动过程中不会出现逐帧计算颜色带来的抖动。
   ========================================================================== */

const DEFAULT_THEME = 'light';

export function initNavTheme({ root = document.documentElement } = {}) {
  const regions = Array.from(document.querySelectorAll('[data-theme]'));
  if (!regions.length) return () => {};

  const nav = document.getElementById('site-nav');
  let frame = 0;
  let current = '';

  /* 探测点取导航条中线：用户视觉上认为「导航正压在哪个区域上」 */
  function probeY() {
    const h = nav ? nav.getBoundingClientRect().height : 56;
    return h * 0.5;
  }

  function resolveTheme() {
    const y = probeY();

    for (const region of regions) {
      const rect = region.getBoundingClientRect();
      if (rect.top <= y && rect.bottom > y) {
        return region.dataset.theme || DEFAULT_THEME;
      }
    }

    /* 探测点没有落在任何区域内（例如区域之间有空隙）：
       取探测点之上最近的区域，避免主题回弹闪烁。 */
    let fallback = '';
    for (const region of regions) {
      const rect = region.getBoundingClientRect();
      if (rect.top <= y) fallback = region.dataset.theme || DEFAULT_THEME;
    }
    return fallback || regions[0].dataset.theme || DEFAULT_THEME;
  }

  function apply() {
    frame = 0;
    const theme = resolveTheme();
    if (theme === current) return;
    current = theme;
    root.dataset.navTheme = theme;
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(apply);
  }

  apply();

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });

  /* 内容异步渲染（如之后由 JSON 生成的区域）后可重新扫描 */
  return function refresh() {
    regions.length = 0;
    regions.push(...document.querySelectorAll('[data-theme]'));
    schedule();
  };
}
