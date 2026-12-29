(() => {
  const body = document.querySelector('.note-body, .page-essay--article .essay-body');
  const meta = document.querySelector('.note-meta-row, .essay-meta');
  if (!body || !meta) return;

  // 中英文混排时分别按每分钟约 320 个汉字和 200 个单词估算。
  const text = body.textContent;
  const minutes = (text.match(/[\u3400-\u9fff]/g) || []).length / 320 +
    (text.match(/[\da-z]+(?:['’-][a-z]+)*/gi) || []).length / 200;
  if (minutes < .85) return;
  const time = document.createElement('span');
  time.className = 'reading-time';
  time.textContent = '约 ' + Math.round(minutes) + ' 分钟阅读';
  meta.append(time);

  const heading = Array.from(body.querySelectorAll('h2'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 1199px), (max-height: 620px)');
  const key = 'ray:read:' + location.pathname;
  let points = [];
  let end = 0;
  let active = -1;
  let selected;
  let preview = location.hash.startsWith('#find=');
  let saved;
  let prompt;
  let timer;
  let toc;
  let items;
  const offset = () => Math.min(innerHeight * .2, 108);
  const number = n => String(n).padStart(2, '0');

  function goTo(top, target) {
    preview = false;
    // 文章较短时，目标章节未必能滚到顶部。记录实际可达的位置，兼容连续点选同一屏内的章节。
    selected = target && {
      index: heading.indexOf(target),
      y: Math.max(0, Math.min(top, document.documentElement.scrollHeight - innerHeight))
    };
    // 目录是当前文章里的阅读工具，切换章节不占用浏览器后退历史。
    if (window.lenis) {
      window.lenis.resize();
      window.lenis.scrollTo(top, { immediate: reduced.matches, duration: .58 });
    } else {
      window.scrollTo({ top, behavior: reduced.matches ? 'instant' : 'smooth' });
    }
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
    follow();
  }

  function createContents() {
    const panel = document.createElement('aside');
    panel.className = 'reading-guide';
    panel.setAttribute('aria-label', '阅读导航');
    panel.innerHTML = `
      <button type="button" id="reading-toggle" aria-expanded="false" aria-controls="reading-toc">
        <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M1 4h2m3 0h11M1 9h2m3 0h11M1 14h2m3 0h11" stroke="currentColor" stroke-width="1.4"/></svg>
        目录 <span class="reading-count"></span>
      </button>
      <nav id="reading-toc" aria-label="文章目录" data-lenis-prevent>
        <div class="reading-cap">目录 <span class="reading-count"></span></div>
        <div class="reading-list"><i class="reading-indicator" aria-hidden="true"></i></div>
      </nav>`;
    const toggle = panel.querySelector('#reading-toggle');
    toc = panel.querySelector('#reading-toc');
    const list = toc.querySelector('.reading-list');
    const close = () => {
      toggle.setAttribute('aria-expanded', 'false');
      if (compact.matches) toc.inert = true;
    };
    items = heading.map((h, i) => {
      if (!h.id) h.id = 'chapter-' + (i + 1);
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = h.textContent.trim();
      item.addEventListener('click', () => {
        close();
        goTo(points[i] - offset(), h);
      });
      list.append(item);
      return item;
    });
    toggle.addEventListener('click', () => {
      if (toggle.getAttribute('aria-expanded') === 'true') return close();
      toggle.setAttribute('aria-expanded', 'true');
      toc.inert = false;
      items[Math.max(active, 0)].focus({ preventScroll: true });
      markActive();
    });
    document.addEventListener('pointerdown', e => {
      if (!panel.contains(e.target)) close();
    });
    panel.addEventListener('focusout', e => {
      // Safari 点按钮时先失焦，下一焦点可能为空；此时让按钮完成点击。
      if (e.relatedTarget && !panel.contains(e.relatedTarget)) close();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        close();
        toggle.focus({ preventScroll: true });
      }
    });
    compact.addEventListener('change', () => {
      close();
      toc.inert = compact.matches;
    });
    toc.inert = compact.matches;
    document.body.append(panel);
  }

  function markActive() {
    const item = items[active];
    if (!item) return;
    items.forEach(el => el.removeAttribute('aria-current'));
    item.setAttribute('aria-current', 'location');
    toc.parentElement.querySelectorAll('.reading-count').forEach(el => {
      el.textContent = number(active + 1) + ' / ' + number(items.length);
    });
    const middle = item.offsetTop + item.offsetHeight / 2;
    toc.style.setProperty('--reader-y', (middle - 10) + 'px');
    if (toc.scrollHeight > toc.clientHeight) {
      const pos = middle + item.parentElement.offsetTop;
      if (pos < toc.scrollTop + 64 || pos > toc.scrollTop + toc.clientHeight - 24) {
        toc.scrollTop = pos - toc.clientHeight / 2;
      }
    }
  }

  function follow() {
    if (!toc) return;
    let next = 0;
    while (next + 1 < points.length && points[next + 1] <= scrollY + 162) next++;
    if (selected && Math.abs(scrollY - selected.y) < 2) next = selected.index;
    else if (scrollY > 100 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2) next = points.length - 1;
    if (active !== next) {
      active = next;
      markActive();
    }
  }

  function measure() {
    points = heading.map(h => h.getBoundingClientRect().top + scrollY);
    end = body.getBoundingClientRect().bottom + scrollY;
    active = -1;
    follow();
  }

  // 按小节内的相对位置保存。换屏和字体大小变化后仍从同一小节继续。
  function remember() {
    if (preview || minutes < 3 || scrollY < 180) return;
    try {
      if (scrollY + innerHeight >= end - 16) {
        localStorage.removeItem(key);
        return;
      }
      const start = points[active] ?? 0;
      const stop = points[active + 1] ?? end;
      const fraction = (scrollY + offset() - start) / Math.max(1, stop - start);
      localStorage.setItem(key, JSON.stringify({
        title: heading[active]?.textContent.trim() || '',
        fraction: Math.min(1, Math.max(0, fraction)),
        percent: Math.round(scrollY * 100 / end)
      }));
    } catch (_) { /* 禁用本机存储时仍可使用目录。 */ }
  }

  function showResume() {
    if (minutes < 3 || location.hash || scrollY > 150 ||
        performance.getEntriesByType('navigation')[0]?.type === 'back_forward') return;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return; }
    if (!saved || !Number.isFinite(saved.fraction) || saved.fraction < 0 || saved.fraction > 1) return;
    const i = heading.findIndex(h => h.textContent.trim() === saved.title);
    if (saved.title && i < 0) return;
    prompt = document.createElement('div');
    prompt.className = 'reading-resume';
    prompt.innerHTML = `<button type="button" data-reading-resume><span></span><strong>继续阅读
      <svg width="16" height="12" viewBox="0 0 16 12" fill="none" aria-hidden="true"><path d="M0 6h14m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.3"/></svg></strong></button>
      <button type="button" aria-label="忽略上次阅读进度" data-reading-dismiss>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m2 2 10 10m0-10L2 12" stroke="currentColor" stroke-width="1.4"/></svg></button>`;
    prompt.querySelector('span').textContent = '上次读到' +
      (saved.title ? '「' + saved.title + '」' : ' ' + saved.percent + '%');
    prompt.querySelector('[data-reading-resume]').addEventListener('click', () => {
      prompt.remove();
      measure();
      const start = points[i] ?? 0;
      const stop = points[i + 1] ?? end;
      goTo(start + saved.fraction * (stop - start) - offset(), heading[i]);
    });
    prompt.querySelector('[data-reading-dismiss]').addEventListener('click', () => {
      prompt.remove();
      measure();
      try { localStorage.removeItem(key); } catch (_) {}
    });
    meta.after(prompt);
  }

  // 查阅、重复搜索和返回搜索结果都会自动滚动，退出时也不能覆盖原书签。
  document.addEventListener('ray:search-position', () => {
    clearTimeout(timer);
    preview = true;
    selected = null;
  });
  function resumeOnScroll(event) {
    if ((!preview && !selected) || event.target.closest?.('.quick-search, .reading-guide, input, textarea')) return;
    if (event.type === 'wheel' && (!event.deltaY || event.ctrlKey)) return;
    if (event.type === 'touchmove' && event.touches.length !== 1) return;
    if (event.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
    selected = null;
    preview = false;
  }
  window.addEventListener('wheel', resumeOnScroll, { passive: true });
  window.addEventListener('touchmove', resumeOnScroll, { passive: true });
  window.addEventListener('keydown', resumeOnScroll);

  if (heading.length >= 2) createContents();
  showResume();
  measure();
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(body);
  window.addEventListener('resize', measure, { passive: true });
  window.RayScroll?.add(follow);
  window.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(remember, 350);
  }, { passive: true });
  window.addEventListener('pagehide', () => {
    clearTimeout(timer);
    remember();
  });
})();
