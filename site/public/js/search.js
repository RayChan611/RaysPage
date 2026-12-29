/* ============================================
   Search - client-side filtering with DOM reorder
   1) Relevance-scored sort (title > body, exact > partial)
   2) Stagger blur+dim unmatched cards (Phase 1)
   3) JS exact-height collapse hidden cards (Phase 2)
   4) Matched cards reordered to TOP; placeholder forced to bottom
   5) Clear: FLIP reverse — capture positions, restore order, then animate
   ============================================ */

(function () {
  'use strict';

  var DEBOUNCE = 120;
  var STAGGER = 38;          // ms between each card's fade start
  var FADE_MS = 280;          // phase-1 duration
  var COLLAPSE_AT = 160;      // ms after fade before height collapse begins
  var COLLAPSE_MS = 300;      // height collapse animation

  var reduceMotion = !!(window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---- Relevance scoring ---- */
  // Higher score = better match → appears earlier
  function scoreMatch(item, query) {
    var q = query.toLowerCase();
    var titleEl = item.querySelector('.essay-card-title, .note-book-name, h2, h3');
    var titleText = titleEl ? titleEl.textContent.toLowerCase() : '';
    var bodyText = item.textContent.toLowerCase();

    var score = 0;
    if (titleText.indexOf(q) !== -1) {
      score += 100;
      if (titleText.indexOf(q) === 0) score += 20;   // title starts with query
    } else if (bodyText.indexOf(q) !== -1) {
      score += 50;
      if (bodyText.indexOf(q) === 0) score += 10;
    }
    return score;
  }

  function cleanupCard(el) {
    el.style.display = '';
    el.style.height = '';
    el.style.marginTop = '';
    el.style.marginBottom = '';
    el.style.paddingTop = '';
    el.style.paddingBottom = '';
    el.style.overflow = '';
    el.style.transitionDelay = '';
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
    el.style.filter = '';
    el.style.pointerEvents = '';
    el._searchAnim = null;
    el.classList.remove('is-hidden', 'is-revealing', 'is-flipping');
    el.removeAttribute('aria-hidden');
    el.removeAttribute('inert');
  }

  function setSearchHidden(el, hidden) {
    if (!el) return;
    if (hidden) {
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('inert', '');
    } else {
      el.removeAttribute('aria-hidden');
      el.removeAttribute('inert');
    }
  }

  function initSearch(listId, itemSelector) {
    var input = document.getElementById('searchInput');
    var noResults = document.getElementById('searchNoResults');
    var list = document.getElementById(listId);
    if (!input || !list) return;

    var prevMatches = new Map();
    var debounceTimer = null;
    // Capture original DOM order ONCE so clearing search can restore it
    var originalOrder = Array.prototype.slice.call(list.children);

    const group = input.parentElement.querySelector('.essay-kinds');
    const categories = Array.from(group?.querySelectorAll('button') || []);
    const marker = group?.querySelector('.kind-marker');
    const count = group?.querySelector('.kind-total');
    function moveMarker() {
      const active = categories.find(button => button.getAttribute('aria-pressed') === 'true');
      if (active) {
        marker.style.transform = 'translateX(' + active.offsetLeft + 'px)';
        marker.style.width = active.offsetWidth + 'px';
      }
    }

    function showEssays(animate) {
      const kind = input.dataset.kind || 'all';
      const query = input.value.trim().toLowerCase();
      const results = originalOrder.filter(el => (!query || scoreMatch(el, query)) &&
        (kind === 'all' || el.dataset.presentation === kind));
      if (query) results.sort((a, b) => scoreMatch(b, query) - scoreMatch(a, query));
      categories.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.kind === kind)));
      moveMarker();
      const previous = new Map();
      if (animate && !reduceMotion) {
        originalOrder.forEach(el => {
          el._entryMotion?.cancel();
          if (el.style.display !== 'none') previous.set(el, el.getBoundingClientRect().top);
        });
      }
      originalOrder.forEach(el => {
        const show = results.includes(el);
        el.style.display = show ? '' : 'none';
        el.classList.toggle('is-hidden', !show);
        setSearchHidden(el, !show);
      });
      results.forEach((el,i) => {
        if (list.children[i] !== el) list.insertBefore(el, list.children[i]);
      });
      count.textContent = results.length + ' 篇';
      noResults.classList.toggle('visible', !results.length);
      noResults.textContent = results.length ? '' : (kind === 'all' ? '没有找到相符的随笔。' : '这个分类里没有匹配的内容，试试「全部」。');
      if (animate && !reduceMotion) {
        results.slice(0, 8).forEach((el,i) => {
          const y = el.getBoundingClientRect().top;
          const offset = previous.has(el) ? Math.min(40, Math.max(-40, previous.get(el) - y)) : 14;
          if (y >= innerHeight) return;
          el._entryMotion = el.animate([
            { transform: 'translateY(' + offset + 'px)', opacity: previous.has(el) ? .64 : 0 },
            { transform: 'translateY(0)', opacity: 1 }
          ], { duration: 270, delay: Math.min(i,4)*19, fill: 'backwards', easing: 'cubic-bezier(.2,.74,.2,1)' });
        });
      }
      window.lenis?.resize();
    }

    if (group) {
      categories.forEach(button => button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        clearTimeout(debounceTimer);
        input.dataset.kind = button.dataset.kind;
        showEssays(true);
      }));
      moveMarker();
      window.addEventListener('resize', moveMarker, { passive: true });
      document.fonts?.ready.then(moveMarker);
    }

    function restoreSearch() {
      clearTimeout(debounceTimer);
      if (group) return showEssays(false);
      runFilter(input.value.toLowerCase().trim(), list, itemSelector, noResults, prevMatches, originalOrder, true);
    }

    // 返回目录时先同步恢复布局，再让调用方恢复滚动位置与标题转场。
    input.addEventListener('ray:restore-search', restoreSearch);

    function revealHashTarget(hash) {
      var id;
      try { id = decodeURIComponent(hash.slice(1)); } catch (_) { return null; }
      var target = document.getElementById(id);
      var card = target && target.closest(itemSelector);
      if (!card || !list.contains(card) || !card.classList.contains('is-hidden')) return null;
      input.value = '';
      input.dataset.kind = 'all';
      restoreSearch();
      return target;
    }

    // 同页锚点不会重新载入页面，必须在浏览器定位前解除目标卡片的过滤。
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var anchor = event.target instanceof Element && event.target.closest('a[href]');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      var url;
      try { url = new URL(anchor.href, window.location.href); } catch (_) { return; }
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname || url.search !== window.location.search || !url.hash) return;
      revealHashTarget(url.hash);
    }, true);

    window.addEventListener('hashchange', function () {
      var target = revealHashTarget(window.location.hash);
      if (target) target.scrollIntoView({ block: 'start' });
    });

    input.addEventListener('input', function () {
      var query = this.value.toLowerCase().trim();
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        if (group) return showEssays(true);
        runFilter(query, list, itemSelector, noResults, prevMatches, originalOrder);
      }, DEBOUNCE);
    });
    // 原生跨页面转场可能早于 defer 脚本；监听器齐备后才允许恢复目录。
    input.dataset.searchReady = 'true';
    input.dispatchEvent(new Event('ray:search-ready', { bubbles: true }));
  }

  function runFilter(query, list, itemSelector, noResults, prevMatches, originalOrder, immediate) {
    var run = list._searchRun = (list._searchRun || 0) + 1;
    var items = Array.prototype.slice.call(list.querySelectorAll(itemSelector));
    // Exclude placeholder cards — they are NOT filterable results
    items = items.filter(function (el) {
      return !el.classList.contains('essay-card-placeholder') &&
             !el.classList.contains('note-card-placeholder');
    });

    var hasQuery = query.length > 0;
    var placeholder = list.querySelector('.essay-card-placeholder, .note-card-placeholder');
    if (placeholder) cleanupCard(placeholder);
    if (noResults) noResults.style.transition = immediate ? 'none' : '';

    // Snapshot hidden state BEFORE we touch any classes — the clear path needs
    // it to know which cards to float back in (cleanupCard below strips is-hidden).
    var hiddenSnapshot = new Map();
    items.forEach(function (el) {
      hiddenSnapshot.set(el, el.classList.contains('is-hidden'));
    });

    // Cancel any in-flight FLIP animation + clear residual inline styles so a
    // quick re-type mid-clear can't leave a card stuck invisible/blurred.
    items.forEach(function (el) {
      if (el._searchAnim) { el._searchAnim.cancel(); el._searchAnim = null; }
      cleanupCard(el);
      if (immediate) el.style.transition = 'none';
    });

    // Cancel pending timers from previous run
    if (list._timers) {
      list._timers.forEach(function (t) { clearTimeout(t); });
    }
    list._timers = [];  // always (re)initialise — first call has undefined

    // ====== CLEAR: WAAPI FLIP reverse animation (no height snapping, no stagger pause) ======
    if (!hasQuery) {
      if (noResults) {
        noResults.classList.remove('visible');
        noResults.textContent = '';
      }
      if (placeholder) {
        placeholder.classList.remove('is-hidden');
        setSearchHidden(placeholder, false);
      }

      // (timers + in-flight WAAPI already cancelled at the top of runFilter)

      if (immediate || reduceMotion || !Element.prototype.animate) {
        originalOrder.forEach(function (el) { list.appendChild(el); });
        prevMatches.clear();
        items.forEach(function (el) { prevMatches.set(el, true); });
        window.lenis?.resize();
        return;
      }

      // 1) Capture current positions of every card (visible + hidden)
      var firstRects = new Map();
      items.forEach(function (el) {
        firstRects.set(el, el.getBoundingClientRect());
      });

      // 2) Reveal hidden cards in the DOM but keep them visually identical to
      //    the .is-hidden state so there is zero flash while we measure.
      items.forEach(function (el) {
        if (!hiddenSnapshot.get(el)) return;
        el.classList.remove('is-hidden');
        el.style.opacity = '0';
        el.style.filter = 'blur(4px) brightness(0.3)';
        el.style.transform = 'translateY(-6px) scale(0.96)';
        el.style.pointerEvents = 'none';
        el.style.overflow = 'hidden';
      });

      // 3) Restore original order
      originalOrder.forEach(function (el) { list.appendChild(el); });

      // 4) Measure final layout with all cards at their natural height
      void list.offsetHeight;
      var lastRects = new Map();
      items.forEach(function (el) {
        lastRects.set(el, el.getBoundingClientRect());
      });

      // 5) Snap every card visually back to where it was before the DOM change
      items.forEach(function (el) {
        var f = firstRects.get(el);
        var l = lastRects.get(el);
        var dx = f.left - l.left;
        var dy = f.top - l.top;
        var hidden = hiddenSnapshot.get(el);

        if (hidden) {
          el.style.transform = 'translate(' + dx + 'px, ' + dy + 'px) translateY(-12px) scale(0.96)';
          el.style.opacity = '0';
          el.style.filter = 'blur(4px) brightness(0.3)';
        } else {
          el.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
          el.style.opacity = '';
          el.style.filter = '';
        }
        el.style.pointerEvents = 'none';
        el.style.transition = 'none';
        el.classList.add('is-flipping');
      });

      // 6) Play WAAPI animations on the compositor (smooth, no layout thrash)
      requestAnimationFrame(function () {
        if (list._searchRun !== run) return;
        requestAnimationFrame(function () {
          if (list._searchRun !== run) return;
          items.forEach(function (el, i) {
            var hidden = hiddenSnapshot.get(el);
            var f = firstRects.get(el);
            var l = lastRects.get(el);
            var dx = f.left - l.left;
            var dy = f.top - l.top;

            var keyframes;
            if (hidden) {
              keyframes = [
                {
                  transform: 'translate(' + dx + 'px, ' + dy + 'px) translateY(-12px) scale(0.96)',
                  opacity: '0',
                  filter: 'blur(4px) brightness(0.3)'
                },
                {
                  transform: 'translate(0, 0) scale(1)',
                  opacity: '1',
                  filter: 'blur(0px) brightness(1)'
                }
              ];
            } else {
              keyframes = [
                { transform: 'translate(' + dx + 'px, ' + dy + 'px)' },
                { transform: 'translate(0, 0)' }
              ];
            }

            var opts = {
              duration: hidden ? 720 : 760,
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
              fill: 'backwards'
            };
            if (hidden) {
              // Gentle stagger so hidden cards bloom rather than popping all at once
              opts.delay = Math.min(i * 26, 240);
            }

            var anim = el.animate(keyframes, opts);
            el._searchAnim = anim;

            anim.onfinish = function () {
              if (el._searchAnim !== anim) return;
              cleanupCard(el);
            };
          });

          // Safety net: clean up if onfinish ever fails to fire
          list._timers.push(setTimeout(function () {
            items.forEach(cleanupCard);
            window.lenis?.resize();
          }, 1300));
        });
      });

      items.forEach(function (el) { prevMatches.set(el, true); });
      window.lenis?.resize();
      return;
    }

    // ====== FILTER: normal search flow ======
    var visibleCount = 0;
    var hiding = [];
    var revealing = [];
    var matched = [];       // { el, score }

    items.forEach(function (item) {
      var match = item.textContent.toLowerCase().indexOf(query) !== -1;
      var wasMatch = prevMatches.get(item);

      if (match) {
        visibleCount++;
        var s = scoreMatch(item, query);
        matched.push({ el: item, score: s });
        if (wasMatch === false) revealing.push({ el: item });
        // Restore collapsed inline styles immediately
        item.style.height = '';
        item.style.marginTop = '';
        item.style.marginBottom = '';
        item.style.paddingTop = '';
        item.style.paddingBottom = '';
        item.style.overflow = '';
        item.classList.remove('is-hidden', 'is-revealing');
        setSearchHidden(item, false);
        prevMatches.set(item, true);
      } else {
        hiding.push({ el: item });
        item.classList.add('is-hidden');
        item.classList.remove('is-revealing');
        setSearchHidden(item, true);
        prevMatches.set(item, false);
      }
    });

    // No-results toggle
    if (noResults) {
      var hasNoMatches = visibleCount === 0 && hasQuery;
      noResults.classList.toggle('visible', hasNoMatches);
      noResults.textContent = hasNoMatches
        ? (noResults.getAttribute('data-no-results') || '没有找到相符的内容。')
        : '共找到 ' + visibleCount + ' 条结果。';
    }

    // Hide placeholder + push to very bottom (instant, always)
    if (placeholder) {
      placeholder.classList.add('is-hidden');
      setSearchHidden(placeholder, true);
      list.appendChild(placeholder);
    }

    // ====== Sort by relevance (desc). Stable sort keeps original order within same score ======
    matched.sort(function (a, b) {
      return b.score - a.score || originalOrder.indexOf(a.el) - originalOrder.indexOf(b.el);
    });

    // ====== Reorder DOM: matches FIRST (sorted), hidden cards keep slots, placeholder last ======
    matched.forEach(function (m, i) {
      var currentPos = -1;
      for (var c = 0; c < list.children.length; c++) {
        if (list.children[c] === m.el) { currentPos = c; break; }
      }
      if (currentPos !== i) {
        var ref = list.children[i];
        if (ref && ref !== m.el) {
          list.insertBefore(m.el, ref);
        } else if (!ref) {
          list.appendChild(m.el);
        }
      }
    });

    // 同步恢复必须真正移除占位；仅设透明度会让返回时的滚动位置失真。
    if (immediate || reduceMotion) {
      hiding.forEach(function (entry) { entry.el.style.display = 'none'; });
      if (placeholder) placeholder.style.display = 'none';
      window.lenis?.resize();
      return;
    }

    // --- Stagger OUT ---
    hiding.forEach(function (entry, i) {
      entry.el.style.transitionDelay = (i * STAGGER) + 'ms';
    });

    // --- Stagger IN ---
    revealing.forEach(function (entry, i) {
      entry.el.classList.add('is-revealing');
      entry.el.style.transitionDelay = (i * STAGGER + 16) + 'ms';
      (function (el, idx) {
        list._timers.push(setTimeout(function () {
          el.classList.remove('is-revealing');
          el.style.transitionDelay = '';
        }, FADE_MS + 80 + idx * STAGGER));
      })(entry.el, i);
    });

    // --- Phase 2: exact-height collapse for hidden cards ---
    hiding.forEach(function (entry, i) {
      list._timers.push(setTimeout(function () {
        var el = entry.el;
        var cs = getComputedStyle(el);
        var h = el.offsetHeight;
        var mt = parseFloat(cs.marginTop) || 0;
        var mb = parseFloat(cs.marginBottom) || 0;
        var pt = parseFloat(cs.paddingTop) || 0;
        var pb = parseFloat(cs.paddingBottom) || 0;

        // Set explicit FROM values
        el.style.height = h + 'px';
        el.style.marginTop = mt + 'px';
        el.style.marginBottom = mb + 'px';
        el.style.paddingTop = pt + 'px';
        el.style.paddingBottom = pb + 'px';

        /* force reflow */ void el.offsetHeight;

        // Collapse TO zero — CSS transition animates
        el.style.height = '0';
        el.style.marginTop = '0';
        el.style.marginBottom = '0';
        el.style.paddingTop = '0';
        el.style.paddingBottom = '0';
        el.style.overflow = 'hidden';
      }, COLLAPSE_AT + i * STAGGER));
    });

    // Cleanup after all animations settle
    var maxT = COLLAPSE_AT + hiding.length * STAGGER + COLLAPSE_MS + 60;
    list._timers.push(setTimeout(function () {
      hiding.forEach(function (e) { e.el.style.transitionDelay = ''; });
      window.lenis?.resize();
    }, maxT));
  }

  // ---- Auto-init ----
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      initSearch('notesList', '.note-card');
      initSearch('essaysList', '.essay-card');
    });
  } else {
    initSearch('notesList', '.note-card');
    initSearch('essaysList', '.essay-card');
  }
})();
