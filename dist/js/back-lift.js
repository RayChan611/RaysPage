/* back-lift.js
 * --------------------------------------------------------------------------
 * Shared behaviour for all pages.
 *
 * Lifts two fixed UI elements upward when the page footer scrolls into
 * view, so they never overlap the footer's text content:
 *
 *   - `.note-back-fixed`  ← Back button on essay/note detail pages
 *   - `#backToTop`        Back to top arrow (every page)
 *
 * Uses the individual CSS `translate` property (`translate: 0 -Xpx`) so the
 * per-frame lerp stays on the compositor without triggering layout reflows,
 * and without clobbering CSS `transform` transitions used for hover/visibility.
 */
(function () {
  var LERP = 0.055;       // smoothing factor — smaller = floatier inertia
  var GAP = 16;           // px of clearance above the footer's top edge
  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var backBtn = document.querySelector('.note-back-fixed');
  var topBtn = document.getElementById('backToTop');
  if (!backBtn && !topBtn) return;

  function measureButton(el, fallback) {
    var style = getComputedStyle(el);
    var v = parseFloat(style.bottom);
    return {
      fixed: style.position === 'fixed',
      def: isFinite(v) ? v : fallback,
    };
  }

  var buttons = [];
  if (backBtn) {
    var bm = measureButton(backBtn, 32);
    buttons.push({ el: backBtn, fallback: 32, fixed: bm.fixed, def: bm.def, lift: 0, current: 0, target: 0 });
  }
  if (topBtn) {
    var tm = measureButton(topBtn, 26);
    buttons.push({ el: topBtn, fallback: 26, fixed: tm.fixed, def: tm.def, lift: 0, current: 0, target: 0 });
  }

  var animId = null;

  function renderButton(button) {
    if (!button.fixed || button.current <= 0.05) {
      button.el.style.removeProperty('translate');
      return;
    }
    button.el.style.translate = '0 ' + (-button.current).toFixed(2) + 'px';
  }

  function applyTargetsImmediately() {
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].current = buttons[i].fixed ? buttons[i].target : 0;
      renderButton(buttons[i]);
    }
  }

  function stopAnim() {
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
  }

  function updatePositions() {
    if (reduceMotion) {
      stopAnim();
      applyTargetsImmediately();
      return;
    }
    if (!animId && !document.hidden) animId = requestAnimationFrame(tick);
  }

  function tick() {
    var maxDiff = 0;
    for (var i = 0; i < buttons.length; i++) {
      var target = buttons[i].fixed ? buttons[i].target : 0;
      var d = Math.abs(target - buttons[i].current);
      if (d > maxDiff) maxDiff = d;
    }
    if (maxDiff < 0.3) {
      applyTargetsImmediately();
      animId = null;
      return;
    }
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var target = b.fixed ? b.target : 0;
      b.current += (target - b.current) * LERP;
      renderButton(b);
    }
    animId = requestAnimationFrame(tick);
  }

  if (window.RayRAF) {
    window.RayRAF.register({
      start: function () { updatePositions(); },
      stop: function () { stopAnim(); },
    });
  }

  function setupFooterObserver() {
    var footer = document.querySelector('.footer');
    if (!footer) return;

    var liftRatio = 0;
    function recomputeLifts() {
      var fh = footer.offsetHeight;
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].lift = Math.max(0, fh + GAP - buttons[i].def);
        buttons[i].target = buttons[i].lift * liftRatio;
      }
    }
    recomputeLifts();

    var io = new IntersectionObserver(
      function (entries) {
        var entry = entries[0];
        if (!entry) return;
        liftRatio = Math.min(1, entry.intersectionRatio * 12);
        for (var i = 0; i < buttons.length; i++) {
          buttons[i].target = buttons[i].lift * liftRatio;
        }
        updatePositions();
      },
      { threshold: Array.from({ length: 101 }, function (_, i) { return i / 100; }) }
    );

    io.observe(footer);

    var resizeTimer;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        for (var i = 0; i < buttons.length; i++) {
          var button = buttons[i];
          var measured = measureButton(button.el, button.fallback);
          button.fixed = measured.fixed;
          button.def = measured.def;
          if (!button.fixed) {
            button.current = 0;
            renderButton(button);
          }
        }
        recomputeLifts();
        updatePositions();
      }, 100);
    }, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupFooterObserver, { once: true });
  } else {
    setupFooterObserver();
  }
})();
