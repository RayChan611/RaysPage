/* 普通多页面链接保留浏览器的打开新标签、历史记录与无脚本退路。
 * 这里只记住目录的阅读位置；标题动画由浏览器原生视图转场承担。 */
(function () {
  'use strict';
  var isNote = /\/notes\.html$|\/note-[^/]+\.html$/.test(location.pathname);
  var section = isNote ? 'note' : 'essay';
  var stateKey = 'ray:' + section + '-position:v1';
  var returnKey = 'ray:' + section + '-return:v1';
  var indexPath = isNote ? '/notes.html' : '/essays.html';
  var isIndex = location.pathname.endsWith(indexPath);
  var linkAttribute = 'data-' + section + '-link';
  var restored = false;
  var fromCache = false;

  function validPosition(state) {
    return state && Date.now() - state.time < 30 * 60 * 1000 &&
      typeof state.id === 'string' && typeof state.query === 'string' && Number.isFinite(state.scroll);
  }

  function readState() {
    try {
      var state = JSON.parse(sessionStorage.getItem(stateKey) || 'null');
      return validPosition(state) ? state : null;
    } catch (_) { return null; }
  }

  // 每条浏览历史保留自己的筛选与位置。跨页时仅把它交给本次点击的那一篇。
  function savePosition(state) {
    try {
      history.replaceState({ ...history.state, listPosition: state }, '');
    } catch (_) { /* 历史记录不可写时仍可通过页内返回链接恢复。 */ }
  }

  var source = history.state?.listPosition;
  if (!isIndex && !source) {
    var pending = readState();
    if (pending?.to === location.pathname) {
      delete pending.to;
      source = pending;
      savePosition(source);
      try { sessionStorage.removeItem(stateKey); } catch (_) {}
    }
  }

  function rememberKeyboard(keyboard) {
    try {
      if (!validPosition(source) || source.keyboard === keyboard) return;
      source.keyboard = keyboard;
      sessionStorage.setItem(stateKey, JSON.stringify(source));
    } catch (_) { /* 禁用存储时不影响普通导航。 */ }
  }

  // 正文中切换输入方式时同步记录，浏览器后退也能沿用最近的操作方式。
  if (!isIndex) {
    document.addEventListener('keydown', function () { rememberKeyboard(true); });
    document.addEventListener('pointerdown', function () { rememberKeyboard(false); });
  }

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    var link = event.target.closest('a');
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
    var target = new URL(link.href, location.href);
    if (target.origin !== location.origin) return;
    try {
      if (isIndex && link.hasAttribute(linkAttribute)) {
        var input = document.getElementById('searchInput');
        var position = {
          id: link.getAttribute(linkAttribute),
          scroll: window.scrollY,
          category: document.querySelector('.essay-kinds [aria-pressed="true"]')?.dataset.kind || 'all',
          query: input instanceof HTMLInputElement ? input.value : '',
          keyboard: event.detail === 0,
          time: Date.now()
        };
        savePosition(position);
        sessionStorage.setItem(stateKey, JSON.stringify({ ...position, to: target.pathname }));
        sessionStorage.removeItem(returnKey);
      } else if (!isIndex && target.pathname === indexPath && !target.hash) {
        sessionStorage.removeItem(returnKey);
        if (!link.classList.contains('note-back-fixed') || !validPosition(source)) return;
        source.keyboard = event.detail === 0;
        sessionStorage.setItem(stateKey, JSON.stringify(source));
        sessionStorage.setItem(returnKey, 'true');
      }
    } catch (_) { /* 私密模式或禁用存储时，链接依旧正常导航。 */ }
  });

  function restoreIndex() {
    if (!isIndex || restored) return;
    var input = document.getElementById('searchInput');
    if (!(input instanceof HTMLInputElement)) return;
    // pagereveal 可能早于 defer 脚本初始化，不能提前消费恢复标记。
    if (input.dataset.searchReady !== 'true') return;
    var navigationEntry = performance.getEntriesByType('navigation')[0];
    var traversing = navigationEntry?.type === 'back_forward';
    var returning = false;
    try { returning = sessionStorage.getItem(returnKey) === 'true'; } catch (_) {}
    if (!traversing && !returning && !fromCache) return;
    var last = readState();
    var state = (traversing || fromCache) ? history.state?.listPosition : last;
    if (!validPosition(state)) return;
    restored = true;
    // 只同步同一次进入正文后的输入方式，不能拿另一条访问记录替换筛选。
    if (last && last.time === state.time) state.keyboard = last.keyboard;
    savePosition(state);
    try { sessionStorage.removeItem(returnKey); } catch (_) {}
    input.value = state.query;
    input.dataset.kind = state.category || 'all';
    // 列表同步恢复筛选，避免先展示全部卡片再收缩导致标题转场跳动。
    input.dispatchEvent(new Event('ray:restore-search'));
    var scrollPosition = Math.max(0, state.scroll);
    // 首帧恢复时字体可能还在加载，避免浏览器按行高变化再次挪动已恢复的位置。
    if (document.fonts) {
      var root = document.documentElement;
      root.style.overflowAnchor = 'none';
      document.fonts.ready.then(function () { root.style.removeProperty('overflow-anchor'); });
    }
    window.scrollTo({ top: scrollPosition, behavior: 'instant' });
    var card = document.getElementById((isNote ? 'note-' : 'entry-') + state.id);
    if (card && state.keyboard === true) card.focus({ preventScroll: true });
    // 历史缓存可能保留点击过的链接焦点，鼠标返回时一并释放。
    else if (card && document.activeElement === card) card.blur();
  }

  // pagereveal 在原生转场截图前恢复目录；其余浏览器在 DOM 就绪时退回普通导航。
  window.addEventListener('pagereveal', restoreIndex);
  document.addEventListener('ray:search-ready', restoreIndex);
  document.addEventListener('DOMContentLoaded', restoreIndex);
  window.addEventListener('pageshow', function (event) {
    fromCache = event.persisted;
    if (fromCache) restored = false;
    restoreIndex();
  });
})();
