/* site.js — RaysPage 迁移到 Astro 后的客户端运行时。
 *
 * 旧版 components.js 同时注入导航、页脚等共享节点并执行页面行为；
 * 新架构改由 BaseLayout 静态渲染节点，这里只保留运行时行为和共享管理器。
 * initAll 可以直接假设这些共享节点已经存在。
 */
(function () {
  'use strict';

  // 计量网络用户跳过非必要动画（如 sparkle），由各特效脚本读取。
  // Chromium 系浏览器通过 Network Information API 暴露“省流量”与慢网，
  // 不应只依赖尚未广泛支持的 prefers-reduced-data 媒体查询。
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const slowConnection = !!(connection && /^(slow-2g|2g|3g)$/.test(connection.effectiveType || ''));
  window.__reducedData = !!(
    (window.matchMedia && window.matchMedia('(prefers-reduced-data: reduce)').matches) ||
    (connection && connection.saveData) ||
    slowConnection
  );

  // ---- Shared RAF visibility manager ----
  // 用一个 visibilitychange 监听统一暂停/恢复所有已注册的动画循环，
  // 取代 hero-sparkle、smooth-scroll 等脚本各自绑定监听的旧实现。
  window.RayRAF = (function () {
    const loops = new Set();
    let bound = false;

    function bind() {
      if (bound) return;
      bound = true;
      function updateLoops(shouldStop) {
        loops.forEach(function (l) {
          try { shouldStop ? l.stop() : l.start(); } catch (error) {
            console.error('[RayRAF] 动画回调执行失败：', error);
          }
        });
      }
      document.addEventListener('visibilitychange', function () {
        updateLoops(document.hidden);
      });
      window.addEventListener('pagehide', function () { updateLoops(true); });
      window.addEventListener('pageshow', function () {
        if (!document.hidden) updateLoops(false);
      });
    }

    return {
      register: function (loop) {
        if (!loop || typeof loop.start !== 'function' || typeof loop.stop !== 'function') return;
        loops.add(loop);
        bind();
      },
      unregister: function (loop) { loops.delete(loop); },
    };
  })();

  // ---- Shared scroll manager ----
  // A single passive scroll listener drives every registered handler, throttled
  // with requestAnimationFrame. Replaces the 4 separate scroll listeners that
  // site.js and nav.js used to attach (reading progress, back-to-top, nav
  // state, and article scroll-depth analytics).
  window.RayScroll = (function () {
    const handlers = new Set();
    let bound = false;
    let ticking = false;

    function flush() {
      ticking = false;
      handlers.forEach(function (fn) {
        try { fn(); } catch (error) {
          console.error('[RayScroll] 滚动回调执行失败：', error);
        }
      });
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(flush);
    }

    function bind() {
      if (bound) return;
      bound = true;
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    return {
      add: function (fn) {
        if (typeof fn !== 'function') return;
        handlers.add(fn);
        bind();
        // run once so the handler sets its initial state (e.g. on reload at a
        // scrolled position, or a restored scroll offset)
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(flush);
        }
      },
      remove: function (fn) { handlers.delete(fn); },
    };
  })();

  // 普通链接照常导航。每条历史记录只保存自己打开的入口和当时的阅读位置。
  function initPageTransition() {
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const current = location.pathname.split('/').pop() || 'index.html';
    const entrySelector = '.recent-entry, .page-essay .article-pagination-link';
    const handoffKey = 'ray:page-motion:v1';
    let clicked;

    document.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest('a[href]');
      if (!link || link.origin !== location.origin || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      if (link.pathname !== location.pathname) clicked = link;
      if (!link.matches(entrySelector)) return;
      const readingEntry = { to: link.pathname + link.hash, top: window.scrollY };
      try {
        history.replaceState({ ...history.state, readingEntry }, '');
      } catch (_) { /* 浏览器限制历史操作时保留普通链接。 */ }
    });

    // 部分 Safari 版本能播放跨页动画，但返回时没有 navigation.activation 和 referrer。
    // 仅传递站内路径，不写入查询参数。目标页只读取一次，避免刷新或新标签误用。
    function rememberRoute(to, back) {
      try {
        sessionStorage.setItem(handoffKey, JSON.stringify({
          from: location.pathname + location.hash, to: to && to.pathname + to.hash, back, time: Date.now()
        }));
      } catch (_) { /* 隐私模式下仍可使用浏览器提供的来源。 */ }
    }

    function takeRoute() {
      try {
        const route = JSON.parse(sessionStorage.getItem(handoffKey) || 'null');
        sessionStorage.removeItem(handoffKey);
        if (route && Date.now() - route.time < 10000 && (!route.to || route.to === location.pathname + location.hash)) return route;
      } catch (_) { /* 存储不可用。 */ }
    }

    function prepare(transition, other, incoming, back) {
      if (other.origin !== location.origin) return;
      const peer = other.pathname.split('/').pop() || 'index.html';
      const root = document.documentElement;
      let anchor;
      let name = 'chapter';
      let returning = current === 'notes.html' || current === 'essays.html';
      const homePair = current === 'index.html' || peer === 'index.html';
      const paging = current.startsWith('essay-') && peer.startsWith('essay-');

      if (current === 'index.html' && peer === 'photos.html') {
        const frame = document.querySelector('.recent-photo-frame:not([inert])');
        if (frame && frame.hash === other.hash) anchor = frame.querySelector('img');
        name = 'print';
      } else if (current === 'photos.html' && peer === 'index.html') {
        anchor = document.getElementById(location.hash.slice(1))?.querySelector('.gallery-image img');
        name = 'print';
      } else if (paging || homePair) {
        // 点击「上一篇」仍是打开新正文。只有历史后退才把标题送回文末。
        const atEntry = incoming === back;
        if (homePair && (current === 'index.html') !== atEntry) return;
        returning = back;
        if (atEntry) {
          const saved = history.state?.readingEntry;
          if (saved?.to !== other.pathname + other.hash) return;
          if (incoming && Number.isFinite(saved.top)) {
            window.scrollTo({ top: saved.top, behavior: 'instant' });
          }
          const link = Array.from(document.querySelectorAll(entrySelector))
            .find(el => el.pathname === other.pathname && el.hash === other.hash);
          anchor = link?.querySelector('.recent-title-text, .article-pagination-title');
        } else if (current === 'notes.html' && location.hash.startsWith('#note-')) {
          const card = document.getElementById(location.hash.slice(1));
          if (incoming) card?.scrollIntoView({ block: 'start', behavior: 'instant' });
          anchor = card?.querySelector('.note-book-name');
        } else {
          anchor = document.querySelector('.essay-hero-title, .note-title-text');
        }
      } else if (current === 'essays.html' && peer.startsWith('essay-')) {
        const entryId = peer.replace('essay-', 'entry-').replace(/\.html$/, '');
        anchor = document.getElementById(entryId)?.querySelector('[data-essay-title]');
      } else if (current.startsWith('essay-') && peer === 'essays.html') {
        anchor = document.querySelector('[data-essay-title]');
      } else if (current === 'notes.html' && peer.startsWith('note-')) {
        anchor = document.getElementById(peer.slice(0, -5))?.querySelector('.note-book-name');
      } else if (current.startsWith('note-') && peer === 'notes.html') {
        anchor = document.querySelector('.note-title-text');
      }

      if (reduceMotion.matches) {
        transition?.skipTransition();
        return;
      }
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) return;
      if (anchor instanceof HTMLImageElement && anchor.complete && !anchor.naturalWidth) return;

      function highlightExcerpt() {
        if (!incoming || !homePair || back) return;
        const note = anchor.closest('.note-card-excerpt');
        if (!note) return;
        note.classList.add('reached');
        setTimeout(() => note.classList.remove('reached'), 1400);
      }

      // 浏览器不支持跨页快照或放弃了快照时，仍给目标一个短暂的入场提示。
      function enter() {
        if (!incoming || !anchor.animate || reduceMotion.matches) return;
        const offset = returning ? -14 : 14;
        const animation = anchor.animate([
          { opacity: 0, transform: 'translateY(' + offset + 'px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 260, easing: 'cubic-bezier(.2,.76,.2,1)' });
        animation.onfinish = highlightExcerpt;
      }
      if (!transition) return enter();
      anchor.style.viewTransitionName = name;
      root.dataset.route = name === 'print' ? 'print' : returning ? 'return' : 'reading';
      transition.ready.then(() => transition.finished.then(highlightExcerpt), enter);
      transition.finished.finally(() => {
        anchor.style.removeProperty('view-transition-name');
        delete root.dataset.route;
      });
    }

    function isBack(activation) {
      if (activation?.navigationType !== 'traverse') return false;
      if (activation.entry.index >= 0 && activation.from?.index >= 0) {
        return activation.entry.index < activation.from.index;
      }
      // WebKit 在离开页面时可能将目标序号报为 -1。再次前进时仍能认出此前点击的链接。
      const target = new URL(activation.entry.url);
      return history.state?.readingEntry?.to !== target.pathname + target.hash;
    }

    function reveal(event) {
      clicked = null;
      const activation = window.navigation?.activation;
      const route = activation?.from?.url ? null : takeRoute();
      const from = activation?.from?.url || route?.from || document.referrer;
      if (!from || (!event.viewTransition && !route && !activation?.from)) return;
      prepare(event.viewTransition, new URL(from, location.origin), true, route?.back ?? isBack(activation));
    }

    if ('onpagereveal' in window) {
      window.addEventListener('pageswap', (event) => {
        const { activation, viewTransition } = event;
        const href = activation?.entry?.url || clicked?.href;
        if (!href) return;
        const to = new URL(href);
        if (to.origin !== location.origin) return;
        const back = isBack(activation);
        if (!window.navigation?.activation) rememberRoute(to, back);
        if (viewTransition) prepare(viewTransition, to, false, back);
      });
      window.addEventListener('pagereveal', reveal);
    } else {
      window.addEventListener('pagehide', () => rememberRoute(clicked, !clicked));
      window.addEventListener('pageshow', reveal);
    }
  }
  initPageTransition();

  // ---- Reading Progress logic ----
  function initReadingProgress() {
    const progressBar = document.getElementById('readingProgress');
    if (!progressBar) return;

    const content = document.querySelector('.essay-content')
      || document.querySelector('.essays-list')
      || document.querySelector('.notes-list')
      || document.querySelector('.note-body');
    if (!content) return;

    function updateProgress() {
      const scrollTop = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? scrollTop / docHeight : 0;
      progressBar.style.transform = 'scaleX(' + Math.max(0, Math.min(progress, 1)) + ')';
    }

    RayScroll.add(updateProgress);
  }

  // ---- Back to Top logic ----
  function initBackToTop() {
    const btn = document.getElementById('backToTop');
    if (!btn) return;

    const pagination = document.querySelector('.article-pagination');
    let overlaps = false;
    function updateButton() {
      btn.classList.toggle('visible', window.scrollY > 400 && !overlaps);
    }
    if (pagination && 'IntersectionObserver' in window) {
      // 翻篇区进入窄屏时让出完整触控区域，避免透明的按钮边缘截获标题点击。
      function checkPager() {
        const rect = pagination.getBoundingClientRect();
        overlaps = rect.top < innerHeight && rect.bottom > 0 && rect.right > btn.getBoundingClientRect().left;
        updateButton();
      }
      new IntersectionObserver(checkPager).observe(pagination);
      window.addEventListener('resize', checkPager, { passive: true });
    }
    RayScroll.add(updateButton);

    const reduceMotion = !!(window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    btn.addEventListener('click', function () {
      if (window.lenis && typeof window.lenis.scrollTo === 'function') {
        window.lenis.scrollTo(0, reduceMotion ? { immediate: true } : { duration: 0.8 });
      } else {
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    });
  }

  // ---- Analytics: Umami custom events (centralised, runs on every page) ----
  function initAnalytics() {
    if (document.documentElement.dataset.privatePage === 'true') return;
    var Q = [];

    function _send(name, data) {
      if (!window.umami || typeof window.umami.track !== 'function') return false;
      try {
        window.umami.track(name, data);
        return true;
      } catch (_) {
        return false;
      }
    }

    function _track(name, data) {
      data = data || {};
      if (!_send(name, data)) Q.push({ name: name, data: data });
    }

    function _flush() {
      if (!window.umami || typeof window.umami.track !== 'function') return;
      var queued = Q.splice(0, Q.length);
      for (var i = 0; i < queued.length; i++) {
        if (!_send(queued[i].name, queued[i].data)) {
          Q = queued.slice(i).concat(Q);
          break;
        }
      }
    }

    // BaseLayout 在页面 load 后才请求第三方脚本；显式监听完成事件，
    // 即使网络超过轮询窗口，之前排队的事件也不会永久滞留。
    window.addEventListener('ray:analytics-ready', _flush, { once: true });

    if (!window.umami) {
      var tries = 0, timer = setInterval(function () {
        if (window.umami) {
          clearInterval(timer);
          _flush();
        } else if (++tries > 40) {
          clearInterval(timer);
        }
      }, 150);
    }

    document.addEventListener('click', function (ev) {
      var a = ev.target.closest ? ev.target.closest('a') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      try {
        var url = new URL(href, window.location.href);
        if (/^https?:$/.test(url.protocol) && url.origin !== window.location.origin) {
          _track('outbound_link', { href: url.href });
        }
      } catch (_) {}
    }, true);

    var backBtn = document.querySelector('.note-back-fixed');
    if (backBtn) {
      backBtn.addEventListener('click', function () {
        _track('back_button', {});
      });
    }

    var isArticle = document.querySelector('.essay-hero-title, .note-title');
    if (isArticle) {
      var marks = [25, 50, 75, 100], fired = {};
      RayScroll.add(function () {
        var h = document.documentElement.scrollHeight - window.innerHeight;
        if (h <= 0) return;
        var pct = Math.round((window.scrollY / h) * 100);
        for (var i = 0; i < marks.length; i++) {
          var m = marks[i];
          if (!fired[m] && pct >= m) { fired[m] = true; _track('scroll_depth', { percent: m }); }
        }
      });
    }
  }

  // ---- Contact card click-to-copy + inline success hint ----
  function initContactCopy() {
    var cards = document.querySelectorAll('.contact-card[data-copy]');
    if (!cards.length) return;

    cards.forEach(function (card) {
      var hint = card.querySelector('.copy-hint');
      if (!hint) {
        hint = document.createElement('span');
        hint.className = 'copy-hint';
        hint.textContent = '点击复制';
        card.appendChild(hint);
      }
      // 当前联系卡标题使用 h3，同时兼容旧的 h4，避免标题层级调整后丢失辅助名称。
      var label = (card.querySelector('h3, h4') || {}).textContent || '内容';
      card.style.cursor = 'pointer';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', '复制' + label.trim());

      // Hover/focus reveals the "点击复制" hint — but never while the success
      // state is showing, so it can't flip back to "点击复制" mid-copy.
      function showHint() {
        if (card.classList.contains('copied')) return;
        hint.textContent = '点击复制';
        hint.classList.add('show');
      }
      function hideHint() {
        if (card.classList.contains('copied')) return;
        hint.classList.remove('show');
      }
      card.addEventListener('mouseenter', showHint);
      card.addEventListener('mouseleave', hideHint);
      card.addEventListener('focus', showHint);
      card.addEventListener('blur', hideHint);

      var trigger = function () {
        copyText(card, hint, card.getAttribute('data-copy'));
      };
      card.addEventListener('click', trigger);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger(); }
      });
    });

    function copyText(card, hint, text) {
      function ok() {
        hint.textContent = '复制成功';
        hint.classList.add('show', 'success');
        card.classList.add('copied');
        clearTimeout(card._copiedTimer);
        card._copiedTimer = setTimeout(function () {
          card.classList.remove('copied');
          hint.classList.remove('success');
          // Fade out cleanly — no hover-hint re-show; next hover re-reveals.
          hint.classList.remove('show');
        }, 2000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok).catch(function () { fallbackCopy(text, ok); });
      } else {
        fallbackCopy(text, ok);
      }
    }
    function fallbackCopy(text, ok) {
      var previousFocus = document.activeElement;
      var ta = document.createElement('textarea');
      var copied = false;
      try {
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.top = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        // Keep the deprecated API isolated behind a narrow local type: it is
        // only a fallback for browsers without the asynchronous Clipboard API.
        /** @type {{ execCommand(commandId: string): boolean }} */
        var legacyDocument = document;
        copied = legacyDocument.execCommand('copy');
      } catch (e) {
        copied = false;
      } finally {
        ta.remove();
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
          previousFocus.focus({ preventScroll: true });
        }
      }
      if (copied) ok();
      else showToast('复制失败，请手动复制');
    }
  }

  // ---- Toast (shared, lazy-created) ----
  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById('rayToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rayToast';
      el.className = 'ray-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    // force reflow so repeated toasts re-trigger the transition
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }

  // ---- Init ----
  function initAll() {
    initBackToTop();
    initReadingProgress();
    initAnalytics();
    initContactCopy();
  }

  function boot() { initAll(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
