/* ============================================
   Photos Page - Series Gallery + Lightbox
   With keyboard navigation + focus trap (a11y)
   ============================================ */

(function () {
  'use strict';

  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxCounter = document.getElementById('lightboxCounter');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxStatus = document.getElementById('lightboxStatus');
  const shareButton = document.querySelector('.lightbox-share');
  let shareTimer;
  let closingHistory = false;
  let pendingOpen = null;
  let previousRestoration = null;
  let galleryReturn = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let currentIndex = -1;
  let galleryItems = [];
  let lastFocused = null;
  let horizontalWheelDelta = 0;
  let horizontalWheelLocked = false;
  let horizontalWheelTimer = null;
  let lightboxHideTimer = null;
  let previousBodyOverflow = '';
  let imageRequest = 0;
  let imageAnimation = null;
  let touchGesture = null;
  let suppressClickUntil = 0;
  let previousLenisState = null;
  let hiddenGalleryImage = null;
  let closeSequence = 0;
  const backgroundAriaState = new Map();

  function cancelImageAnimation() {
    if (imageAnimation) imageAnimation.cancel();
    imageAnimation = null;
  }

  function animateImage(frames, duration, options = {}) {
    cancelImageAnimation();
    if (reducedMotion.matches || !lightboxImg || typeof lightboxImg.animate !== 'function') return;
    imageAnimation = lightboxImg.animate(frames, {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      ...options,
    });
    return imageAnimation;
  }

  function restoreGalleryImage() {
    if (hiddenGalleryImage) hiddenGalleryImage.classList.remove('is-lightbox-source');
    hiddenGalleryImage = null;
  }

  function hideGalleryImage(image) {
    restoreGalleryImage();
    if (!image) return;
    image.classList.add('is-lightbox-source');
    hiddenGalleryImage = image;
  }

  // 用已显示的缩略图建立连续构图，大图到达后再替换；失败时保留可读画面。
  function loadLightboxImage(item) {
    if (!lightboxImg) return;
    const request = ++imageRequest;
    const preview = item.querySelector('img');
    const source = lightboxSource(item);
    const thumbnail = preview && (preview.currentSrc || preview.src);
    lightboxImg.width = Number(item.dataset.width) || 800;
    lightboxImg.height = Number(item.dataset.height) || 1200;
    if (thumbnail) lightboxImg.src = thumbnail;
    if (lightboxStatus) lightboxStatus.textContent = '';
    if (!source) return;
    const loader = new Image();
    loader.onload = () => {
      if (request !== imageRequest || !lightbox.classList.contains('active')) return;
      lightboxImg.src = source;
    };
    loader.onerror = () => {
      if (request !== imageRequest || !lightbox.classList.contains('active')) return;
      if (lightboxStatus) lightboxStatus.textContent = thumbnail
        ? '大图暂时无法加载，已保留预览图。'
        : '照片暂时无法加载，请稍后重试。';
    };
    loader.src = source;
  }

  function photoTransform(from, to) {
    return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  }

  function networkPrefersLessData() {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return Boolean(
      window.__reducedData ||
      (connection && connection.saveData) ||
      (connection && /^(slow-2g|2g|3g)$/.test(connection.effectiveType || ''))
    );
  }

  function useMediumLightboxAsset() {
    return networkPrefersLessData() || window.innerWidth <= 768 || Boolean(
      window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches
    );
  }

  function lightboxSource(item) {
    const full = item.getAttribute('data-full');
    const medium = item.getAttribute('data-medium');
    return useMediumLightboxAsset() && medium ? medium : full;
  }

  function setBackgroundInert(enabled) {
    if (!lightbox) return;
    Array.from(document.body.children).forEach((element) => {
      if (element === lightbox || element.tagName === 'SCRIPT') return;
      if (enabled) {
        if (!backgroundAriaState.has(element)) {
          backgroundAriaState.set(element, {
            ariaHidden: element.getAttribute('aria-hidden'),
            inert: element.hasAttribute('inert'),
          });
        }
        element.setAttribute('inert', '');
        element.setAttribute('aria-hidden', 'true');
      } else if (backgroundAriaState.has(element)) {
        const previous = backgroundAriaState.get(element);
        if (previous.inert) element.setAttribute('inert', '');
        else element.removeAttribute('inert');
        if (previous.ariaHidden === null) element.removeAttribute('aria-hidden');
        else element.setAttribute('aria-hidden', previous.ariaHidden);
        backgroundAriaState.delete(element);
      }
    });
  }

  function initGallery() {
    galleryItems = Array.from(document.querySelectorAll('.gallery-item:not(.gallery-placeholder)'));
    galleryItems.forEach((item, idx) => {
      item.addEventListener('click', () => openLightbox(idx));
      // 键盘支持：Enter / Space 触发
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLightbox(idx);
        }
      });
    });
  }

  // 只在第一次放大时增加历史。切图直接替换同一条记录，后退一次即可退出灯箱。
  function writeViewerURL(item, replace) {
    const method = replace ? 'replaceState' : 'pushState';
    try {
      history[method]({ ...history.state, photoViewer: true }, '', '#view-' + item.id);
    } catch (_) { /* 浏览器限制历史操作时仍可直接关闭。 */ }
  }

  // WebKit 可能在收起动画后才恢复旧位置。相册保持手动恢复，下一次操作或离页时再交还。
  function releaseGalleryScroll() {
    if (previousRestoration === null || currentIndex !== -1 || closingHistory) return;
    history.scrollRestoration = previousRestoration;
    previousRestoration = null;
  }

  function fromViewerURL(initial = false) {
    closingHistory = false;
    const reopen = pendingOpen;
    pendingOpen = null;
    const idx = galleryItems.findIndex(item => location.hash === '#view-' + item.id);
    if (idx < 0) {
      if (!initial) closeLightbox(true);
      if (galleryReturn) {
        const { item, top, sequence } = galleryReturn;
        galleryReturn = null;
        delete lightbox.dataset.returning;
        const search = history.state?.quickSearch;
        if (!search && location.hash.startsWith('#photo-') && location.hash !== '#' + item.id) {
          history.replaceState(history.state, '', '#' + item.id);
        }
        // 旧锚点在后退事件末尾仍会抢焦点并滚动，等本次历史切换结束再校正。
        requestAnimationFrame(() => {
          if (sequence !== closeSequence) return;
          if (search || document.body.classList.contains('quick-search-open')) return;
          if (Math.abs(scrollY - top) > 1) {
            if (window.lenis) window.lenis.scrollTo(top, { immediate: true, force: true });
            else window.scrollTo({ top, behavior: 'instant' });
          }
          if (document.activeElement !== item) item.focus({ preventScroll: true });
        });
      }
      if (reopen !== null) openLightbox(reopen);
      return;
    }
    if (idx === currentIndex) return;
    const item = galleryItems[idx];
    if (!lightbox.classList.contains('active')) {
      item.classList.add('visible');
      item.querySelector('img').loading = 'eager';
      if (initial || !history.state?.photoViewer) {
        const seriesNav = document.getElementById('seriesNav');
        const navEl = document.getElementById('nav');
        const navHeight = navEl ? navEl.offsetHeight : 60;
        const stickyTop = seriesNav ? Number.parseFloat(getComputedStyle(seriesNav).top) : navHeight;
        const offset = (Number.isFinite(stickyTop) ? stickyTop : navHeight) + (seriesNav ? seriesNav.offsetHeight : 0);
        const gap = Math.max(16, (innerHeight - offset - item.offsetHeight) / 2);
        const top = item.getBoundingClientRect().top + window.scrollY - offset - gap;
        if (window.lenis) window.lenis.scrollTo(top, { immediate: true, force: true });
        else window.scrollTo({ top, behavior: 'instant' });
      }
      if (!history.state?.photoViewer) {
        // 初次打开分享链接时，补齐一层相册历史。同页搜索已有来源记录，不重复插入。
        if (initial) {
          try {
            history.replaceState(history.state, '', '#' + item.id);
          } catch (_) { /* 保留直达链接。 */ }
          // 和点缩略图相同，先锁定相册的滚动恢复，再压入大图记录。
          return openLightbox(idx);
        }
        writeViewerURL(item, true);
      }
    }
    openLightbox(idx, 0, true);
  }

  function resetShare() {
    clearTimeout(shareTimer);
    if (!shareButton) return;
    shareButton.classList.remove('is-copied');
    shareButton.querySelector('span').textContent = '分享';
  }

  async function sharePhoto() {
    const item = galleryItems[currentIndex];
    if (!item) return;
    const url = new URL(location.pathname + '#view-' + item.id, location.origin).href;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: item.dataset.title, url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      if (galleryItems[currentIndex] !== item) return;
      resetShare();
      shareButton.classList.add('is-copied');
      shareButton.querySelector('span').textContent = '已复制链接';
      shareTimer = setTimeout(resetShare, 1800);
    } catch (_) {
      window.prompt('请复制这张照片的链接', url);
    }
  }

  function openLightbox(idx, direction = 0, fromHistory = false) {
    if (!lightbox || !lightboxImg || !galleryItems[idx]) return;
    if (closingHistory && !fromHistory) {
      pendingOpen = idx;
      return;
    }
    const wasOpen = lightbox.classList.contains('active');
    ++closeSequence;
    if (lightboxHideTimer) {
      clearTimeout(lightboxHideTimer);
      lightboxHideTimer = null;
    }
    lightbox.classList.remove('is-closing');
    currentIndex = idx;
    cancelImageAnimation();
    resetTouchGesture();
    // 切换照片时不覆盖初始触发器，避免焦点返回已经隐藏的灯箱按钮。
    if (!wasOpen) lastFocused = document.activeElement;
    const item = galleryItems[idx];
    resetShare();
    if (!wasOpen) {
      if (previousRestoration === null) {
        previousRestoration = history.state?.photoViewer ? 'auto' : history.scrollRestoration;
      }
      history.scrollRestoration = 'manual';
    }
    if (!fromHistory) writeViewerURL(item, wasOpen);
    const thumbnail = item.querySelector('img');
    const origin = thumbnail && thumbnail.getBoundingClientRect();
    // 同一张照片只交给一个图层绘制，避免透明遮罩下的缩略图与大图重叠。
    hideGalleryImage(thumbnail);
    const title = item.getAttribute('data-title') || '';
    const alt = item.getAttribute('data-alt') || title || '照片';
    const series = item.getAttribute('data-series') || '';
    loadLightboxImage(item);
    lightboxImg.alt = alt;
    if (lightboxTitle) lightboxTitle.textContent = title;
    if (lightboxCounter) {
      const { seriesPosition, seriesSize } = item.dataset;
      lightboxCounter.textContent = `${series} · ${seriesPosition} / ${seriesSize}`;
    }

    if (!wasOpen) {
      previousBodyOverflow = document.body.style.overflow;
      // overflow:hidden 不能停止滚动库的插值，打开时一并冻结尚未结束的惯性。
      const smoothScroll = window.lenis;
      if (smoothScroll && typeof smoothScroll.stop === 'function') {
        previousLenisState = { instance: smoothScroll, stopped: smoothScroll.isStopped };
        smoothScroll.stop();
      }
      setBackgroundInert(true);
    }
    document.body.style.overflow = 'hidden';
    if (lightbox) {
      lightbox.hidden = false;
      lightbox.removeAttribute('inert');
      lightbox.getBoundingClientRect();
      lightbox.classList.add('active');
      syncZoomState();
      lightbox.setAttribute('aria-hidden', 'false');
      const closeBtn = lightbox.querySelector('.lightbox-close');
      if (!wasOpen && closeBtn) closeBtn.focus({ preventScroll: true });
    }
    const destination = lightboxImg.getBoundingClientRect();
    if (!wasOpen && origin && origin.width && destination.width && destination.height) {
      animateImage([
        { transform: photoTransform(origin, destination), transformOrigin: 'top left' },
        { transform: 'none', transformOrigin: 'top left' },
      ], 440);
    } else if (wasOpen && direction) {
      animateImage([
        { transform: `translateX(${direction * 38}px)`, opacity: 0.45 },
        { transform: 'none', opacity: 1 },
      ], 280);
    }

    // 只有网络条件允许时预取相邻照片。
    preloadAdjacent(idx);
  }

  // 只在网络条件允许时预取相邻照片。手机使用可用的中尺寸版本；
  // Save-Data、2G 与 3G 用户完全跳过相邻预取。
  function preloadAdjacent(idx) {
    if (networkPrefersLessData()) return;
    [idx + 1, idx - 1].forEach(function (i) {
      if (i >= 0 && i < galleryItems.length) {
        var source = lightboxSource(galleryItems[i]);
        if (source) {
          var pre = new Image();
          pre.src = source;
        }
      }
    });
  }

  function closeLightbox(fromHistory = false) {
    if (!lightbox || !lightbox.classList.contains('active')) return;
    if (fromHistory !== true && history.state?.photoViewer) {
      // 立即从当前画面收起，避免等待后退事件时展开或切图动画继续播放。
      closingHistory = true;
      lightbox.dataset.returning = '';
      history.back();
    }
    resetShare();
    const sequence = ++closeSequence;
    ++imageRequest;
    // 关闭发生在展开或切图中途时，从当前可见位置接续，不先跳回完整尺寸。
    const visibleFrame = lightboxImg && lightboxImg.getBoundingClientRect();
    const visibleOpacity = lightboxImg ? getComputedStyle(lightboxImg).opacity : '1';
    cancelImageAnimation();
    resetTouchGesture();
    const returnItem = galleryItems[currentIndex];
    const returnImage = returnItem && returnItem.querySelector('img');
    lightbox.classList.add('is-closing');
    lightbox.classList.remove('active', 'is-zoomed');
    lightbox.setAttribute('aria-hidden', 'true');
    lightbox.setAttribute('inert', '');
    document.body.style.overflow = previousBodyOverflow;
    setBackgroundInert(false);
    // 看过其他照片后回到当前照片；仍是原图时保留原有滚动位置。
    let closingFrames = null;
    if (returnImage) {
      const bounds = returnImage.getBoundingClientRect();
      const stickyNav = document.getElementById('seriesNav');
      const visibleTop = stickyNav ? stickyNav.getBoundingClientRect().bottom : 80;
      if (bounds.bottom <= visibleTop || bounds.top >= window.innerHeight) {
        returnItem.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
      // 目标可能刚从别的系列进入视口，先完成其入场，交接位置才不会继续漂移。
      returnItem.classList.add('visible');
      returnItem.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
      const destination = returnImage.getBoundingClientRect();
      // 恢复滚动条与目标位置后再测固定层，兼容实体滚动条改变视口宽度的浏览器。
      const start = lightboxImg && lightboxImg.getBoundingClientRect();
      if (start && start.width && start.height && destination.width && destination.height) {
        const coveredTop = Math.max(0, Math.min(100, (visibleTop - destination.top) / destination.height * 100));
        closingFrames = [
          { transform: photoTransform(visibleFrame || start, start), transformOrigin: 'top left', clipPath: 'inset(0% 0 0)', opacity: visibleOpacity },
          // 收回被吸顶导航遮住的照片时，末帧也遵守相同的遮挡关系。
          { transform: photoTransform(destination, start), transformOrigin: 'top left', clipPath: `inset(${coveredTop}% 0 0)`, opacity: 1 },
        ];
      }
    }
    currentIndex = -1;
    if (closingHistory || fromHistory === true) {
      galleryReturn = { item: returnItem, top: window.scrollY, sequence };
    } else {
      releaseGalleryScroll();
    }
    horizontalWheelDelta = 0;
    horizontalWheelLocked = false;
    if (horizontalWheelTimer) clearTimeout(horizontalWheelTimer);
    if (previousLenisState) {
      const { instance, stopped } = previousLenisState;
      // 返回其他照片时先同步实际位置，避免恢复运行后被打开前的旧目标拉走。
      instance.scrollTo(window.scrollY, { immediate: true, force: true });
      if (!stopped) instance.start();
      previousLenisState = null;
    }
    const focusTarget = returnItem || lastFocused;
    lastFocused = null;
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus({ preventScroll: true });
    }
    const finishClose = () => {
      if (sequence !== closeSequence || lightbox.classList.contains('active')) return;
      if (lightboxHideTimer) clearTimeout(lightboxHideTimer);
      lightboxHideTimer = null;
      // 先隐藏灯箱再交还缩略图，末帧与真实照片在同一帧切换。
      lightbox.hidden = true;
      cancelImageAnimation();
      restoreGalleryImage();
      lightbox.classList.remove('is-closing');
      if (lightboxImg) {
        lightboxImg.removeAttribute('src');
        lightboxImg.alt = '';
      }
    };
    const closingAnimation = closingFrames && animateImage(closingFrames, 300, { fill: 'forwards' });
    if (closingAnimation) {
      closingAnimation.onfinish = finishClose;
      // 保留末帧直到交接；超时只处理极端情况下漏掉的动画完成事件。
      lightboxHideTimer = setTimeout(finishClose, 380);
    } else {
      finishClose();
    }
  }

  function goNext() {
    if (galleryItems.length === 0) return;
    const next = currentIndex < galleryItems.length - 1 ? currentIndex + 1 : 0;
    openLightbox(next, 1);
  }

  function goPrev() {
    if (galleryItems.length === 0) return;
    const prev = currentIndex > 0 ? currentIndex - 1 : galleryItems.length - 1;
    openLightbox(prev, -1);
  }

  function resetTouchGesture() {
    touchGesture = null;
    if (lightbox) lightbox.classList.remove('is-dragging');
    if (lightboxImg) {
      lightboxImg.style.removeProperty('transform');
      lightboxImg.style.removeProperty('opacity');
    }
  }

  function syncZoomState() {
    if (!lightbox) return;
    const zoomed = Boolean(window.visualViewport && window.visualViewport.scale > 1.05);
    lightbox.classList.toggle('is-zoomed', zoomed && lightbox.classList.contains('active'));
    if (zoomed) resetTouchGesture();
  }

  function keepBackgroundStill() {
    // 全站动画管理器回到可见标签时会恢复 Lenis；灯箱仍打开则继续保持暂停。
    if (!document.hidden && lightbox && lightbox.classList.contains('active') && previousLenisState) {
      previousLenisState.instance.stop();
    }
  }

  function handleTouchStart(event) {
    if (!lightbox.classList.contains('active')) return;
    // 双指与放大后的单指交给浏览器，保留原生缩放及缩放后的平移。
    if (event.touches.length !== 1 || (window.visualViewport && window.visualViewport.scale > 1.05)) {
      resetTouchGesture();
      suppressClickUntil = Date.now() + 450;
      return;
    }
    if (!event.target.closest('#lightboxImg')) return;
    // 屏幕左右边缘让给系统返回与前进手势。
    const startX = event.touches[0].clientX;
    if (startX < 21 || startX > innerWidth - 21) return;
    cancelImageAnimation();
    const touch = event.touches[0];
    touchGesture = { x: touch.clientX, y: touch.clientY, dx: 0, started: performance.now(), axis: null };
  }

  function handleTouchMove(event) {
    if (!touchGesture) return;
    if (event.touches.length !== 1) {
      resetTouchGesture();
      suppressClickUntil = Date.now() + 450;
      return;
    }
    const dx = event.touches[0].clientX - touchGesture.x;
    const dy = event.touches[0].clientY - touchGesture.y;
    if (!touchGesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 10) {
      touchGesture.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    }
    if (touchGesture.axis !== 'x') return;
    if (event.cancelable) event.preventDefault();
    touchGesture.dx = dx;
    suppressClickUntil = Date.now() + 450;
    lightbox.classList.add('is-dragging');
    if (!reducedMotion.matches) {
      lightboxImg.style.transform = `translateX(${dx * 0.85}px)`;
      lightboxImg.style.opacity = String(Math.max(0.6, 1 - Math.abs(dx) / window.innerWidth * 0.35));
    }
  }

  function handleTouchEnd(event) {
    if (!touchGesture) return;
    const gesture = touchGesture;
    const movedTransform = lightboxImg.style.transform;
    const movedOpacity = lightboxImg.style.opacity;
    resetTouchGesture();
    if (event.touches.length || gesture.axis !== 'x') return;
    suppressClickUntil = Date.now() + 450;
    const speed = Math.abs(gesture.dx) / Math.max(1, performance.now() - gesture.started);
    const threshold = Math.min(85, window.innerWidth * 0.2);
    if (Math.abs(gesture.dx) >= threshold || (Math.abs(gesture.dx) > 28 && speed > 0.45)) {
      if (gesture.dx < 0) goNext();
      else goPrev();
    } else {
      animateImage([
        { transform: movedTransform || 'none', opacity: movedOpacity || 1 },
        { transform: 'none', opacity: 1 },
      ], 220);
    }
  }

  // 触控板惯性滚动锁定到本次手势结束，避免一次滑动跳过多张。
  function handleHorizontalWheel(e) {
    if (!lightbox || !lightbox.classList.contains('active')) return;
    if (e.ctrlKey || (window.visualViewport && window.visualViewport.scale > 1.05)) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 2) return;

    e.preventDefault();
    if (horizontalWheelTimer) clearTimeout(horizontalWheelTimer);
    horizontalWheelTimer = setTimeout(() => {
      horizontalWheelDelta = 0;
      horizontalWheelLocked = false;
    }, 220);

    if (horizontalWheelLocked) return;
    const deltaScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerWidth : 1;
    horizontalWheelDelta += e.deltaX * deltaScale;
    if (Math.abs(horizontalWheelDelta) < 44) return;

    horizontalWheelLocked = true;
    if (horizontalWheelDelta > 0) goNext();
    else goPrev();
    horizontalWheelDelta = 0;
  }

  // ---- Focus trap inside lightbox ----
  function trapFocus(e) {
    if (!lightbox || !lightbox.classList.contains('active')) return;
    const focusable = lightbox.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.key === 'Tab') {
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  // ---- Series nav: smooth scroll + active highlight ----
  function initSeriesNav() {
    const nav = document.getElementById('seriesNav');
    const scroller = nav && nav.querySelector('.container');
    if (!nav || !scroller) return;
    const navLinks = nav.querySelectorAll('a[data-target]');
    const sections = document.querySelectorAll('.series-section');
    const picker = nav.querySelector('.series-picker');
    const pickerSummary = picker && picker.querySelector('summary');

    function updateOverflow() {
      nav.dataset.overflowStart = String(scroller.scrollLeft > 2);
      nav.dataset.overflowEnd = String(scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2);
    }

    function revealActiveLink() {
      const activeLink = scroller.querySelector('[aria-current="location"]');
      if (!activeLink || scroller.scrollWidth <= scroller.clientWidth) return;
      const bounds = scroller.getBoundingClientRect();
      const linkBounds = activeLink.getBoundingClientRect();
      // 只滚动标签容器的横轴，避免把正在阅读的照片拉回系列标题。
      if (linkBounds.left < bounds.left + 20 || linkBounds.right > bounds.right - 20) {
        scroller.scrollTo({
          left: scroller.scrollLeft + linkBounds.left - bounds.left - (bounds.width - linkBounds.width) / 2,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }
    }

    scroller.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', () => { revealActiveLink(); updateOverflow(); });
    updateOverflow();

    if (picker && pickerSummary) {
      const list = picker.querySelector('.series-picker-list');
      function positionPicker() {
        if (!picker.open || !list) return;
        const bounds = pickerSummary.getBoundingClientRect();
        const top = document.getElementById('nav')?.getBoundingClientRect().bottom || 0;
        // 预留菜单与按钮之间的空隙和屏幕边距，不把被固定导航遮住的部分算进去。
        const above = bounds.top - top - 14;
        const below = window.innerHeight - bounds.bottom - 14;
        const up = below < list.scrollHeight + 2 && above > below;
        picker.classList.toggle('opens-up', up);
        list.style.maxHeight = Math.max(0, Math.min(320, up ? above : below)) + 'px';
      }
      picker.addEventListener('toggle', positionPicker);
      window.addEventListener('resize', positionPicker);
      window.RayScroll?.add(positionPicker);
      picker.addEventListener('click', (event) => {
        const link = event.target.closest('a[data-target]');
        if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        picker.open = false;
        document.getElementById(link.dataset.target)?.focus({ preventScroll: true });
      });
      document.addEventListener('click', (event) => {
        if (picker.open && !picker.contains(event.target)) picker.open = false;
      });
      picker.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !picker.open) return;
        event.preventDefault();
        event.stopPropagation();
        picker.open = false;
        pickerSummary.focus();
      });
    }

    if ('IntersectionObserver' in window && sections.length) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const id = entry.target.id;
            navLinks.forEach(l => {
              const active = l.getAttribute('data-target') === id;
              l.classList.toggle('active', active);
              if (active) l.setAttribute('aria-current', 'location');
              else l.removeAttribute('aria-current');
            });
            revealActiveLink();
          }
        });
      }, { rootMargin: '-40% 0px -50% 0px' });
      sections.forEach(s => observer.observe(s));
    }
  }

  function initSeriesCovers() {
    document.querySelectorAll('.series-cover').forEach((link) => {
      link.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const section = document.getElementById(link.hash.slice(1));
        const item = section?.querySelector('.gallery-item');
        const target = item?.querySelector('img');
        const source = link.querySelector('img');
        if (!section || !item || !target || !source) return;
        event.preventDefault();
        target.loading = 'eager';
        const show = () => {
          if (location.hash !== link.hash) history.pushState(null, '', link.hash);
          const nav = document.getElementById('seriesNav');
          const offset = parseFloat(getComputedStyle(nav).top) + nav.offsetHeight;
          const top = section.getBoundingClientRect().top + window.scrollY - offset;
          if (window.lenis) window.lenis.scrollTo(top, { immediate: true, force: true });
          else window.scrollTo({ top, behavior: 'instant' });
          section.querySelector('.series-header')?.classList.add('visible');
          item.classList.add('visible');
          item.getAnimations({ subtree: true }).forEach(animation => animation.finish());
          section.focus({ preventScroll: true });
        };
        if (!document.startViewTransition || reducedMotion.matches) {
          show();
          return;
        }
        source.style.viewTransitionName = 'print';
        const transition = document.startViewTransition(() => {
          source.style.removeProperty('view-transition-name');
          target.style.viewTransitionName = 'print';
          show();
        });
        transition.ready.catch(() => {});
        transition.finished.finally(() => {
          source.style.removeProperty('view-transition-name');
          target.style.removeProperty('view-transition-name');
        });
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initGallery();
    initSeriesNav();
    initSeriesCovers();
    fromViewerURL(true);
    window.addEventListener('popstate', () => fromViewerURL());
    window.addEventListener('hashchange', () => fromViewerURL());
    for (const event of ['pointerdown', 'wheel', 'keydown', 'pagehide']) {
      window.addEventListener(event, releaseGalleryScroll, { capture: true, passive: true });
    }
    shareButton?.addEventListener('click', sharePhoto);

    var closeBtn = document.querySelector('.lightbox-close');
    var prevBtn = document.querySelector('.lightbox-prev');
    var nextBtn = document.querySelector('.lightbox-next');

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (prevBtn) prevBtn.addEventListener('click', goPrev);
    if (nextBtn) nextBtn.addEventListener('click', goNext);

    // Keyboard
    document.addEventListener('keydown', (e) => {
      if (!lightbox || !lightbox.classList.contains('active')) return;
      switch(e.key) {
        case 'Escape': e.preventDefault(); closeLightbox(); break;
        case 'ArrowRight': e.preventDefault(); goNext(); break;
        case 'ArrowLeft': e.preventDefault(); goPrev(); break;
      }
    });

    // Focus trap
    document.addEventListener('keydown', trapFocus);

    // 空白处关闭；滑动后的合成点击不触发关闭。
    if (lightbox) {
      lightbox.addEventListener('click', (e) => {
        if (Date.now() < suppressClickUntil && !e.target.closest('button')) return;
        if (!e.target.closest('#lightboxImg, .lightbox-info, .lightbox-close, .lightbox-share, .lightbox-prev, .lightbox-next')) {
          closeLightbox();
        }
      });
      lightbox.addEventListener('wheel', handleHorizontalWheel, { passive: false });
      lightbox.addEventListener('touchstart', handleTouchStart, { passive: true });
      lightbox.addEventListener('touchmove', handleTouchMove, { passive: false });
      lightbox.addEventListener('touchend', handleTouchEnd, { passive: true });
      lightbox.addEventListener('touchcancel', resetTouchGesture, { passive: true });
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncZoomState, { passive: true });
      }
      document.addEventListener('visibilitychange', keepBackgroundStill);
      window.addEventListener('pageshow', keepBackgroundStill);
    }
  });

})();
