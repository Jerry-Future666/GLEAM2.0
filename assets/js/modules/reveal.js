/* ==========================================================================
   GLEAM · 首页区块滚入出场
   --------------------------------------------------------------------------
   需求（用户 2026-09-26）：首页各主要版块加入场动画，不要复杂粒子效果；
   并且**往回滑动再滑回来时要重新播放**，而不是只播一次。

   做法参考 apple.com —— 整块内容进入视口时淡入并轻微上浮。

   实现要点：
     · 只动 transform 与 opacity，走合成器，不触发布局与重绘；
     · 出场与收回用两个观察器构成**滞回**（见下方注释），
       这样既支持来回滚动重复播放，又不会在触发线附近抖动；
     · 渐进增强：初始隐藏态挂在 .js-reveal 之下。
       该 class 由 chrome.js 在解析正文之前加上，因此不会出现
       「先显示、再被隐藏」的闪烁；JS 失效或浏览器不支持
       IntersectionObserver 时该 class 不存在，内容保持默认可见。
     · 尊重 prefers-reduced-motion：位移由 base.css 的白名单规则取消，
       只保留一次短暂的透明度淡入。
   ========================================================================== */

export function initReveal() {
  /* 告诉 chrome.js 的安全网「reveal 已接管」，撤掉它的兜底逻辑。
     必须在任何可能抛错的操作之前写下，且与本页是否有出场元素无关。 */
  document.documentElement.setAttribute('data-reveal-ready', '');

  const targets = Array.from(document.querySelectorAll('[data-reveal]'));
  if (!targets.length) return;

  /* 不支持 IntersectionObserver：直接呈现终态，不做动画。
     〔第 22 批〕两个 class 都要加上：is-drawn 负责让图案线条落到终态，
     否则它们会永远停在 dashoffset: 1（画不出来）。 */
  if (!('IntersectionObserver' in window)) {
    targets.forEach((el) => {
      el.classList.add('is-revealed');
      el.classList.add('is-drawn');
    });
    return;
  }

  /* 出场与收回分别由两个观察器负责，二者之间留出 18% 视口高度的间距，
     形成**滞回**：
       · 出场观察器（视口下沿上收 18%）：元素顶部越过这条线 → 播出场
       · 收回观察器（完整视口）          ：元素完全离开视口   → 收回初始态

     若只用一个观察器同时判定进出，元素停在触发线附近上下微动时
     会在可见区域内反复淡入淡出；拉开这 18% 就不会。

     〔第 22 批〕图案的「自绘」改成**只播一次**：
     用户要求「每个版块里图案的绘制动画只放一次，不要页面滑过来一遍就绘制一遍」。
     实现上把两件事分开挂在不同的 class 上：
       · is-revealed —— 整块淡入上浮，可重复播放（用户第 5 批的要求，保持不变）；
       · is-drawn    —— 图案线条自绘，**加一次就永不撤销**（CSS 见 home.css 2.1）。
     收回观察器只摘 is-revealed，因此回滚再滚回来时，文字/整块仍然重新淡入，
     而图案已经画完，不会再被擦掉重画。 */
  const enterObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-revealed');
      entry.target.classList.add('is-drawn');
    }
  }, { threshold: 0, rootMargin: '0px 0px -18% 0px' });

  const exitObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      /* 完全离开视口（向上滚过去了，或退回到屏幕下方）才收回，
         因此往回滚动时会重新看到出场动画。 */
      if (!entry.isIntersecting) entry.target.classList.remove('is-revealed');
    }
  }, { threshold: 0 });

  targets.forEach((el) => {
    enterObserver.observe(el);
    exitObserver.observe(el);
  });
}
