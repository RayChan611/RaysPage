/* 全站 Cmd/Ctrl+K 搜索：输入、真实焦点与结果导航保持一致。 */
(function () {
  'use strict';

  var root = document.getElementById('quickSearch');
  var trigger = document.getElementById('quickSearchTrigger');
  var input = document.getElementById('quickSearchInput');
  var results = document.getElementById('quickSearchResults');
  var status = document.getElementById('quickSearchStatus');
  if (!root || !trigger || !input || !results || !status) return;

  var firstBatch = 10;
  var searchIndex = null;
  var loadingPromise = null;
  var activeIndex = -1;
  var lastFocused = null;
  var closeTimer = null;
  var openFrame = null;
  var composing = false;
  var searchRequest = 0;
  var backgroundState = new Map();
  var isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
  var shortcut = document.querySelector('[data-search-shortcut]');
  if (shortcut) shortcut.textContent = isMac ? '\u2318K' : 'Ctrl K';

  var TYPE_LABELS = {
    page: '页面',
    essay: '随笔',
    note: '笔记',
    photo: '摄影',
    frame: '照片',
  };

  function setBackgroundInert(enabled) {
    Array.prototype.forEach.call(document.body.children, function (element) {
      if (element === root || element.id === 'pageTransitionOverlay' || element.tagName === 'SCRIPT') return;
      if (enabled) {
        if (!backgroundState.has(element)) {
          backgroundState.set(element, {
            ariaHidden: element.getAttribute('aria-hidden'),
            inert: element.hasAttribute('inert'),
          });
        }
        element.setAttribute('inert', '');
        element.setAttribute('aria-hidden', 'true');
      } else {
        var previous = backgroundState.get(element);
        if (!previous) return;
        if (previous.inert) element.setAttribute('inert', '');
        else element.removeAttribute('inert');
        if (previous.ariaHidden === null) element.removeAttribute('aria-hidden');
        else element.setAttribute('aria-hidden', previous.ariaHidden);
      }
    });
    if (!enabled) backgroundState.clear();
  }

  function normalise(value) {
    return String(value || '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
  }

  function loadIndex() {
    if (searchIndex) return Promise.resolve(searchIndex);
    if (loadingPromise) return loadingPromise;

    status.textContent = '正在载入搜索…';
    loadingPromise = fetch('/search-index.json', { headers: { Accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('Search index request failed');
        return response.json();
      })
      .then(function (items) {
        searchIndex = items.map(function (item) {
          item._haystack = normalise([item.title, item.description, item.summary, item.author, item.content, item.meta, (item.keywords || []).join(' ')].join(' '));
          item._title = normalise(item.title);
          return item;
        });
        return searchIndex;
      })
      .catch(function () {
        loadingPromise = null;
        status.textContent = '搜索暂时不可用。';
        renderEmpty('暂时无法载入搜索索引。');
        return null;
      });
    return loadingPromise;
  }

  function scoreItem(item, tokens, query) {
    if (!tokens.every(function (token) { return item._haystack.indexOf(token) !== -1; })) return -1;
    var score = item.featured ? 4 : 0;
    if (item._title === query) score += 120;
    else if (item._title.indexOf(query) === 0) score += 70;
    else if (item._title.indexOf(query) !== -1) score += 45;
    // 搜索系列名时，整组作品排在同名的单张照片前。
    if (item.type === 'photo' && item._title.includes(query)) score += 10;
    tokens.forEach(function (token) {
      if (item._title.indexOf(token) !== -1) score += 16;
      if (normalise(item.meta).indexOf(token) !== -1) score += 6;
    });
    return score;
  }

  function getMatches(query) {
    if (!searchIndex) return [];
    var cleaned = normalise(query);
    if (!cleaned) {
      return searchIndex.filter(function (item) { return item.featured; }).slice(0, 8);
    }
    var tokens = cleaned.split(' ').filter(Boolean);
    return searchIndex
      .map(function (item) { return { item: item, score: scoreItem(item, tokens, cleaned) }; })
      .filter(function (entry) { return entry.score >= 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .map(function (entry) { return entry.item; });
  }

  function renderEmpty(message) {
    results.textContent = '';
    var empty = document.createElement('div');
    empty.className = 'quick-search-empty';
    empty.textContent = message;
    results.appendChild(empty);
    activeIndex = -1;
  }

  function resultSnippet(item, query) {
    var fields = [item.description, item.summary, item.author, item.content].filter(Boolean);
    var tokens = normalise(query).split(' ').filter(Boolean);
    var text = fields[0] || '';
    var matchAt = -1;
    fields.some(function (field) {
      var cleaned = normalise(field);
      var positions = tokens.map(function (token) { return cleaned.indexOf(token); })
        .filter(function (position) { return position >= 0; });
      if (!positions.length) return false;
      text = String(field).replace(/\s+/g, ' ').trim();
      matchAt = Math.min.apply(Math, positions);
      return true;
    });
    // 命中词尽量靠前，窄屏单行截断后仍能看见匹配依据。
    var start = Math.max(0, matchAt - 12);
    var end = Math.min(text.length, start + 100);
    return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }

  // 结果保留原文大小写，所有命中内容都作为文本节点写入。
  function highlightText(target, value, query) {
    var words = normalise(query).split(' ').filter(Boolean);
    var plain = String(value || '');
    var lower = plain.toLocaleLowerCase();
    var cursor = 0;
    while (cursor < plain.length) {
      var first = plain.length;
      var size = 0;
      words.forEach(function (word) {
        var at = lower.indexOf(word, cursor);
        if (at !== -1 && (at < first || (at === first && word.length > size))) {
          first = at;
          size = word.length;
        }
      });
      target.append(plain.slice(cursor, first));
      if (!size) break;
      var mark = document.createElement('mark');
      mark.textContent = plain.slice(first, first + size);
      target.append(mark);
      cursor = first + size;
    }
  }

  function selectResult(event, item, query, index) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    var link = event.currentTarget;
    var samePage = link.pathname === location.pathname && link.search === location.search;
    var phrase = normalise(query);
    var content = normalise(item.content);
    // 按标题打开仍从页首阅读。仅在确实命中正文时附加文内定位。
    if (content && phrase && !link.hash && !item._title.includes(phrase)) {
      var word = [phrase].concat(phrase.split(' ')).find(function (term) {
        return term && content.includes(term) && !item._title.includes(term);
      });
      if (word) link.hash = 'find=' + encodeURIComponent(word);
    }
    var navigating = link.href !== location.href || link.hash.startsWith('#find=');
    if (navigating) {
      try {
        history.replaceState({ ...history.state, quickSearch: {
          query: input.value, index: index, scroll: results.scrollTop, y: window.scrollY,
          expanded: resultLinks().length > firstBatch
        } }, '');
      } catch (_) { /* 不支持历史记录写入时仍可正常打开结果。 */ }
    }
    closeSearch(navigating);
    if (samePage && link.hash.startsWith('#find=')) {
      // 重复打开同一个词不会触发 hashchange，主动执行一次定位。
      try { history.pushState(null, '', link.hash); } catch (_) { return; }
      event.preventDefault();
      revealHit();
    }
  }

  function render(items, query, expanded) {
    results.textContent = '';
    activeIndex = -1;
    var limited = !expanded && items.length > firstBatch;
    status.textContent = query ? `共 ${items.length} 条结果` : '推荐入口';
    if (limited) status.textContent += `，已显示 ${firstBatch} 条`;

    if (!items.length) {
      renderEmpty('没有找到相符的内容。');
      return;
    }

    var visible = limited ? items.slice(0, firstBatch) : items;
    visible.forEach(function (item, index) {
      var link = document.createElement('a');
      link.className = 'quick-search-result';
      if (typeof item.href !== 'string' || !/^\/(?![\\/])/.test(item.href)) return;
      link.href = item.href;
      if (link.origin !== location.origin) return;
      link.id = 'quick-search-result-' + index;
      link.dataset.resultIndex = String(index);

      var type = document.createElement('span');
      type.className = 'quick-search-result-type';
      if (item.type === 'frame' && /^\/photos\/[\w./-]+\.webp$/.test(item.thumbnail)) {
        var thumbnail = document.createElement('img');
        thumbnail.className = 'quick-search-thumb';
        thumbnail.alt = '';
        thumbnail.loading = 'lazy';
        thumbnail.decoding = 'async';
        thumbnail.src = item.thumbnail;
        type.appendChild(thumbnail);
      } else {
        type.textContent = TYPE_LABELS[item.type] || item.type;
      }

      var main = document.createElement('span');
      main.className = 'quick-search-result-main';
      var title = document.createElement('span');
      title.className = 'quick-search-result-title';
      highlightText(title, item.title, query);
      var description = document.createElement('span');
      description.className = 'quick-search-result-description';
      highlightText(description, resultSnippet(item, query), query);
      main.appendChild(title);
      main.appendChild(description);

      var meta = document.createElement('span');
      meta.className = 'quick-search-result-meta';
      meta.textContent = item.meta || '';

      link.appendChild(type);
      link.appendChild(main);
      link.appendChild(meta);
      link.addEventListener('click', function (event) { selectResult(event, item, query, index); });
      link.addEventListener('focus', function () { setActive(index); });
      results.appendChild(link);
    });
    if (limited) {
      var more = document.createElement('button');
      more.type = 'button';
      more.className = 'quick-search-more';
      more.textContent = `显示更多（还有 ${items.length - firstBatch} 条）`;
      more.addEventListener('click', function () {
        render(items, query, true);
        setActive(firstBatch, true);
      });
      results.appendChild(more);
    }
    setActive(0);
  }

  function resultLinks() {
    return Array.prototype.slice.call(results.querySelectorAll('.quick-search-result'));
  }

  function setActive(index, moveFocus) {
    var links = resultLinks();
    if (!links.length) return;
    activeIndex = (index + links.length) % links.length;
    links.forEach(function (link, linkIndex) {
      var active = linkIndex === activeIndex;
      link.classList.toggle('is-active', active);
    });
    if (moveFocus) links[activeIndex].focus({ preventScroll: true });
    links[activeIndex].scrollIntoView({ block: 'nearest' });
  }

  function updateResults(previous) {
    if (composing) return;
    var query = input.value;
    var request = ++searchRequest;
    loadIndex().then(function (loaded) {
      if (!loaded || request !== searchRequest || composing) return;
      render(getMatches(query), query.trim(), previous?.expanded);
      if (previous && Number.isInteger(previous.index) && resultLinks().length) {
        setActive(Math.min(previous.index, resultLinks().length - 1), true);
        results.scrollTop = previous.scroll;
      }
    });
  }

  function openSearch(opener, previous) {
    clearTimeout(closeTimer);
    closeTimer = null;
    if (root.classList.contains('is-active') || openFrame !== null) {
      if (previous) {
        input.value = previous.query;
        updateResults(previous);
      }
      return;
    }
    if (document.querySelector('.lightbox.active')) return;
    lastFocused = opener instanceof HTMLElement && opener !== document.body ? opener : trigger;
    root.hidden = false;
    if (previous) input.value = previous.query;
    sizePanel();
    root.removeAttribute('inert');
    root.setAttribute('aria-hidden', 'false');
    trigger.setAttribute('aria-expanded', 'true');
    document.body.classList.add('quick-search-open');
    setBackgroundInert(true);
    // 在触摸事件内聚焦，便于手机浏览器直接调起键盘。
    if (!previous) input.focus({ preventScroll: true });
    root.getBoundingClientRect();
    openFrame = requestAnimationFrame(function () {
      openFrame = null;
      if (root.hidden || root.getAttribute('aria-hidden') === 'true') return;
      root.classList.add('is-active');
      if (document.activeElement !== input && (!previous || !resultLinks().length)) input.focus({ preventScroll: true });
    });
    updateResults(previous);
  }

  function closeSearch(keepHistory) {
    if (root.hidden || root.getAttribute('aria-hidden') === 'true') return;
    // 后退恢复时继续保留这条记录，只有主动关闭面板才放弃本次搜索。
    if (keepHistory !== true && history.state?.quickSearch) {
      var next = { ...history.state };
      delete next.quickSearch;
      try { history.replaceState(next, ''); } catch (_) { /* 关闭操作不依赖写入历史。 */ }
    }
    ++searchRequest;
    if (openFrame !== null) {
      cancelAnimationFrame(openFrame);
      openFrame = null;
    }
    root.classList.remove('is-active');
    root.setAttribute('aria-hidden', 'true');
    // 淡出开始即移出焦点和无障碍树；动画结束后再设置 hidden。
    root.setAttribute('inert', '');
    trigger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('quick-search-open');
    setBackgroundInert(false);
    closeTimer = setTimeout(function () {
      if (root.getAttribute('aria-hidden') === 'true') root.hidden = true;
      closeTimer = null;
    }, 380);
    var returnTarget = lastFocused?.isConnected ? lastFocused : trigger;
    returnTarget.focus({ preventScroll: true });
  }

  function sizePanel() {
    if (root.hidden || !window.visualViewport) return;
    root.classList.toggle('is-compact', window.visualViewport.height <= 400);
    root.style.setProperty('--search-window-height', window.visualViewport.height + 'px');
    root.style.setProperty('--search-window-offset', window.visualViewport.offsetTop + 'px');
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', sizePanel);
    window.visualViewport.addEventListener('scroll', sizePanel);
  }

  function positionPage(top) {
    document.dispatchEvent(new Event('ray:search-position'));
    if (window.lenis) {
      window.lenis.resize();
      window.lenis.scrollTo(top, { force: true, immediate: true });
    } else {
      window.scrollTo({ top: top, behavior: 'instant' });
    }
  }

  var activeHit = null;
  var hitTimer;
  function clearHit() {
    clearTimeout(hitTimer);
    if (!activeHit) return;
    var parent = activeHit.parentNode;
    activeHit.replaceWith(activeHit.textContent);
    if (parent) parent.normalize();
    activeHit = null;
  }

  function revealHit() {
    clearHit();
    if (!location.hash.startsWith('#find=')) return;
    var body = document.querySelector('.essay-body, .note-body');
    if (!body) return;
    var phrase;
    try { phrase = normalise(decodeURIComponent(location.hash.slice(6))); } catch (_) { return; }
    if (!phrase) return;

    // 在真实文本中查找，不将搜索词拼接到选择器或 HTML 中。
    var walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var index = node.data.toLocaleLowerCase().indexOf(phrase);
      if (index === -1 || index + phrase.length > node.length) continue;
      var range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + phrase.length);
      activeHit = document.createElement('mark');
      activeHit.className = 'search-hit';
      range.surroundContents(activeHit);
      var top = activeHit.getBoundingClientRect().top + window.scrollY;
      positionPage(top - Math.min(136, innerHeight * .28));
      hitTimer = setTimeout(clearHit, 1900);
      return;
    }
    // 英文词组可能被粗体等行内标签隔开，此时保留原排版并提示整段。
    var target = Array.from(body.querySelectorAll('h2,h3,p,li')).find(function (entry) {
      return normalise(entry.textContent).includes(phrase);
    });
    if (target) {
      positionPage(target.getBoundingClientRect().top + scrollY - 136);
      target.classList.add('search-passage');
      setTimeout(function () { target.classList.remove('search-passage'); }, 1900);
    }
  }

  function restoreSearch() {
    var saved = history.state?.quickSearch;
    if (!saved || typeof saved.query !== 'string') return false;
    clearHit();
    if (Number.isFinite(saved.y)) positionPage(saved.y);
    openSearch(trigger, saved);
    return true;
  }

  // 只在返回到选中结果的那一条历史记录时恢复，普通刷新不会弹出面板。
  window.addEventListener('pageshow', function (event) {
    var navigation = performance.getEntriesByType('navigation')[0];
    if (event.persisted || navigation?.type === 'back_forward') {
      if (!restoreSearch() && event.persisted) revealHit();
    }
  });
  window.addEventListener('popstate', function () {
    // 同页搜索照片时，等相册先结束大图模式，再恢复搜索和原有滚动位置。
    if (history.state?.quickSearch && document.querySelector('.lightbox.active')) {
      requestAnimationFrame(restoreSearch);
      return;
    }
    if (restoreSearch()) return;
    if (root.classList.contains('is-active')) closeSearch(true);
    revealHit();
  });
  if (location.hash.startsWith('#find=') && !history.state?.quickSearch) {
    var initialHash = location.hash;
    Promise.race([document.fonts.ready, new Promise(function (done) { setTimeout(done, 280); })])
      .then(function () { if (initialHash === location.hash) revealHit(); });
  }

  // Safari 点击按钮时可能仍把焦点留在页面上，显式记录搜索按钮。
  trigger.addEventListener('click', function () { openSearch(trigger); });
  Array.prototype.forEach.call(root.querySelectorAll('[data-search-close]'), function (button) {
    button.addEventListener('click', function () { closeSearch(); });
  });
  input.addEventListener('input', function () { updateResults(); });
  input.addEventListener('compositionstart', function () { composing = true; });
  input.addEventListener('compositionend', function () {
    composing = false;
    updateResults();
  });
  input.addEventListener('focus', function () { setActive(0); });

  document.addEventListener('keydown', function (event) {
    // 组合输入期间，回车、方向键与 Esc 属于输入法；229 兼容部分 Safari。
    if (composing || event.isComposing || Reflect.get(event, 'keyCode') === 229) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!root.hidden && root.getAttribute('aria-hidden') !== 'true') closeSearch();
      else openSearch(document.activeElement);
      return;
    }
    if (root.hidden || root.getAttribute('aria-hidden') === 'true') return;
    var focused = document.activeElement;
    var links = resultLinks();
    var focusedIndex = links.indexOf(focused);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSearch();
    } else if (event.key === 'ArrowDown' && (focused === input || focusedIndex !== -1)) {
      event.preventDefault();
      var more = results.querySelector('.quick-search-more');
      if (more && focusedIndex >= 0 && focusedIndex === links.length - 1) more.focus();
      else setActive(focusedIndex === -1 ? 0 : focusedIndex + 1, true);
    } else if (event.key === 'ArrowUp' && (focused === input || focusedIndex !== -1 || focused?.classList.contains('quick-search-more'))) {
      event.preventDefault();
      setActive(focusedIndex === -1 ? links.length - 1 : focusedIndex - 1, true);
    } else if (event.key === 'Enter' && focused === input) {
      if (links[activeIndex]) {
        event.preventDefault();
        links[activeIndex].click();
      }
    } else if (event.key === 'Tab') {
      // 按实际 DOM 顺序循环，末项 Tab 能回到位于输入框之前的关闭按钮。
      var focusable = Array.prototype.slice.call(root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]'))
        .filter(function (element) { return element.offsetParent !== null; });
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
})();
