import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('影集保留全部照片、完整比例和图外题注', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const cards = page.locator('.gallery-item');
  await expect(cards).toHaveCount(55);
  const layouts = await cards.evaluateAll((items) => items.map((item) => {
    const frame = item.querySelector('.gallery-image')!;
    const image = item.querySelector('img')!;
    const caption = item.querySelector('.gallery-overlay')!;
    const bounds = frame.getBoundingClientRect();
    return {
      ratio: bounds.width / bounds.height,
      expectedRatio: Number(item.getAttribute('data-width')) / Number(item.getAttribute('data-height')),
      captionGap: caption.getBoundingClientRect().top - bounds.bottom,
      opacity: getComputedStyle(caption).opacity,
      cardOpacity: getComputedStyle(item).opacity,
      imageOpacity: getComputedStyle(frame).opacity,
      objectFit: getComputedStyle(image).objectFit,
    };
  }));
  for (const layout of layouts) {
    expect(layout.ratio).toBeCloseTo(layout.expectedRatio, 2);
    expect(layout.captionGap).toBeGreaterThanOrEqual(-1);
    expect(layout.opacity).toBe('1');
    expect(layout.cardOpacity).toBe('1');
    expect(layout.imageOpacity).toBe('1');
    expect(layout.objectFit).toBe('contain');
  }
  if (testInfo.project.use.isMobile) {
    // 先检查封面在首屏，再从封面进入原来的连续画廊。
    const cover = page.locator('.series-cover[href="#series-lanpu"]');
    await expect(cover).toBeInViewport();
    await cover.tap();
    await expect(page).toHaveURL(/#series-lanpu$/);
    await expect(cards.first()).toBeInViewport();
    const firstImage = await cards.first().locator('.gallery-image').boundingBox();
    expect(firstImage?.y).toBeLessThan(470);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('照片淡入的初始帧与中间帧均保持题注清晰，并保留图片和位移动画', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.gallery-item').first();
  await first.scrollIntoViewIfNeeded();
  await expect(first).toHaveClass(/visible/);
  const frames = await first.evaluate((card) => {
    const image = card.querySelector('.gallery-image')!;
    const caption = card.querySelector('.gallery-overlay')!;
    const snapshot = () => ({
      cardOpacity: getComputedStyle(card).opacity,
      captionOpacity: getComputedStyle(caption).opacity,
      imageOpacity: Number(getComputedStyle(image).opacity),
      transform: getComputedStyle(card).transform,
    });
    card.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
    // 首次进入已取消观察，可以重播并冻结真实的 CSS 过渡，不依赖机器速度。
    card.classList.remove('visible');
    card.getBoundingClientRect();
    card.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
    const initial = snapshot();
    card.classList.add('visible');
    card.getBoundingClientRect();
    const animations = card.getAnimations({ subtree: true });
    animations.forEach((animation) => {
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
    });
    return { initial, middle: snapshot() };
  });
  for (const frame of [frames.initial, frames.middle]) {
    expect(frame.cardOpacity).toBe('1');
    expect(frame.captionOpacity).toBe('1');
    expect(frame.transform).not.toBe('none');
  }
  expect(frames.initial.imageOpacity).toBe(0);
  expect(frames.middle.imageOpacity).toBeGreaterThan(0);
  expect(frames.middle.imageOpacity).toBeLessThan(1);
  const accessibility = await new AxeBuilder({ page })
    .include('.gallery-item:first-child')
    .withRules(['color-contrast'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test.describe('禁用脚本的摄影影集', () => {
  test.use({ javaScriptEnabled: false });

  test('所有照片和题注直接可见', async ({ page }) => {
    await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
    const cards = page.locator('.gallery-item');
    await expect(cards).toHaveCount(55);
    const opacities = await cards.evaluateAll((items) => items.flatMap((item) => [
      getComputedStyle(item).opacity,
      getComputedStyle(item.querySelector('.gallery-image')!).opacity,
      getComputedStyle(item.querySelector('.gallery-overlay')!).opacity,
    ]));
    expect(opacities.every((opacity) => opacity === '1')).toBe(true);
  });
});

test('关闭照片恢复原滚动位置，切图后焦点返回当前照片', async ({ page }) => {
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const cards = page.locator('.gallery-item');
  await cards.nth(9).scrollIntoViewIfNeeded();
  await cards.nth(9).click();
  const scrollBefore = await page.evaluate(() => scrollY);
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(cards.nth(9)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(scrollBefore, 0);
  await cards.nth(9).click();
  await page.getByRole('button', { name: 'Next image', exact: true }).click();
  await expect(page.locator('#lightboxCounter')).toHaveText('After Hours Til Dawn Tour · 1 / 9');
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(cards.nth(10)).toBeFocused();
  await expect(cards.nth(10)).toBeInViewport();
  await cards.first().click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#lightboxCounter')).toHaveText('Moments · 4 / 4');
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(cards.last()).toBeFocused();
  await expect(cards.last()).toBeInViewport();
});

test('手机单指横拖跟手切图，纵向及双指手势不误切', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, '触摸行为在手机项目验证');
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  const image = page.locator('#lightboxImg');
  await expect.poll(() => image.evaluate((element) => element.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0);
  const bounds = (await image.boundingBox())!;
  const x = bounds.x + bounds.width * 0.7;
  const y = bounds.y + bounds.height * 0.5;
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 30, y }] });
  await expect(image).not.toHaveCSS('transform', 'none');
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 105, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
  await expect(page.locator('#lightbox')).toHaveClass(/active/);
  await expect.poll(() => image.evaluate((element) => element.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0);
  const second = (await image.boundingBox())!;
  const center = { x: second.x + second.width / 2, y: second.y + second.height / 2 };
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: center.x + 3, y: center.y + 80 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { x: center.x - 30, y: center.y, id: 0 }, { x: center.x + 30, y: center.y, id: 1 },
  ] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
    { x: center.x - 80, y: center.y, id: 0 }, { x: center.x - 20, y: center.y, id: 1 },
  ] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
  await session.detach();
});

test('大图失败保留缩略图并如实提示，继续切图仍正常', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
  });
  await page.route('**/lanpu-1-medium.webp', (route) => route.abort());
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  await expect(page.locator('#lightboxStatus')).toContainText('大图暂时无法加载');
  await expect.poll(() => page.locator('#lightboxImg').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
  await expect(page.locator('#lightboxStatus')).toBeEmpty();
  await expect(page.locator('#lightboxImg')).toHaveAttribute('src', /lanpu-2-medium\.webp$/);
});

test('迟到的大图不会覆盖已经切换的照片', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '异步竞态只需在一个手机上下文验证');
  await page.route('**/lanpu-1-medium.webp', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#lightboxImg')).toHaveAttribute('src', /lanpu-2-medium\.webp$/);
  await page.waitForTimeout(1100);
  await expect(page.locator('#lightboxImg')).toHaveAttribute('src', /lanpu-2-medium\.webp$/);
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
});

test('减少动态效果时照片直接打开和关闭且保持可用', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.gallery-item').first();
  await first.click();
  await expect(page.locator('#lightbox')).toHaveClass(/active/);
  expect(await page.locator('#lightboxImg').evaluate((element) => element.getAnimations().length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(first).toBeFocused();
});

test('放大照片后支持原生横向平移，缩小后恢复切图手势', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '原生缩放只需在一个 Chromium 手机上下文验证');
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  const lightbox = page.locator('#lightbox');
  const image = page.locator('#lightboxImg');
  await expect.poll(() => image.evaluate((element) => element.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await expect(lightbox).toHaveClass(/is-zoomed/);
  await expect(image).toHaveCSS('touch-action', 'auto');
  await expect(page.locator('.lightbox-content')).toHaveCSS('touch-action', 'auto');
  const before = await page.evaluate(() => visualViewport!.offsetLeft);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 160, y: 300 }] });
  for (const x of [145, 120, 90, 60]) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 300 }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => visualViewport!.offsetLeft)).toBeGreaterThan(before + 30);
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 1 / 10');
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await expect(lightbox).not.toHaveClass(/is-zoomed/);
  await expect(image).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await expect(lightbox).toHaveClass(/is-zoomed/);
  await page.keyboard.press('Escape');
  await expect(lightbox).toBeHidden();
  await expect(lightbox).not.toHaveClass(/is-zoomed/);
  await session.detach();
});

test('桌面惯性滚动中打开照片会冻结背景，关闭保留位置及原运行状态', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '只有桌面启用 Lenis 滚动插值');
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.gallery-item').first();
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeInViewport();
  await page.waitForTimeout(800);
  await page.mouse.move(100, 700);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(80);
  // 惯性滚动中图片中心可能已被吸顶导航盖住，点击仍能看到的那部分。
  const point = await first.locator('.gallery-image').evaluate(image => {
    const rect = image.getBoundingClientRect();
    const top = Math.max(rect.top, document.getElementById('seriesNav')!.getBoundingClientRect().bottom, 0);
    const bottom = Math.min(rect.bottom, innerHeight);
    if (bottom <= top) throw new Error('首张照片没有可点击的区域');
    return { x: rect.left + rect.width / 2, y: (top + bottom) / 2 };
  });
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('#lightbox')).toHaveClass(/active/);
  const openedAt = await page.evaluate(() => scrollY);
  // 标签恢复时，全站管理器先启动动画，灯箱必须随后继续暂停背景。
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await page.evaluate(() => (window as Window & { lenis?: { isStopped: boolean } }).lenis?.isStopped)).toBe(true);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(openedAt, 0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(openedAt, 0);
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  expect(await page.evaluate(() => (window as Window & { lenis?: { isStopped: boolean } }).lenis?.isStopped)).toBe(false);
  await page.evaluate(() => (window as Window & { lenis?: { stop(): void } }).lenis?.stop());
  await first.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  expect(await page.evaluate(() => (window as Window & { lenis?: { isStopped: boolean } }).lenis?.isStopped)).toBe(true);
});

test('灯箱关闭的初中末帧只绘制一张清晰照片，末帧不跳回大图', async ({ page }) => {
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  const image = page.locator('#lightboxImg');
  await expect.poll(() => image.evaluate((element) => element.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0);
  const frames = await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('#lightbox')!;
    const image = document.querySelector<HTMLImageElement>('#lightboxImg')!;
    const thumbnail = document.querySelector<HTMLImageElement>('.gallery-item img')!;
    // 空白处触发同一关闭路径，冻结实际的 CSS/WAAPI 帧以免依赖测试机速度。
    box.click();
    box.getBoundingClientRect();
    const animations = box.getAnimations({ subtree: true });
    animations.forEach((animation) => animation.pause());
    return [0, 150, 330].map((time) => {
      animations.forEach((animation) => { animation.currentTime = time; });
      const displayed = image.getBoundingClientRect();
      const target = thumbnail.getBoundingClientRect();
      return {
        time,
        opacity: getComputedStyle(box).opacity,
        imageOpacity: getComputedStyle(image).opacity,
        blur: getComputedStyle(box).backdropFilter,
        filter: getComputedStyle(image).filter,
        thumbnail: getComputedStyle(thumbnail).visibility,
        error: Math.max(Math.abs(displayed.x - target.x), Math.abs(displayed.y - target.y), Math.abs(displayed.width - target.width), Math.abs(displayed.height - target.height)),
      };
    });
  });
  for (const frame of frames) {
    expect(frame.opacity).toBe('1');
    expect(frame.imageOpacity).toBe('1');
    expect(frame.blur).toBe('none');
    expect(frame.filter).toBe('none');
    expect(frame.thumbnail).toBe('hidden');
  }
  expect(frames[2].error).toBeLessThan(1);
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(page.locator('.is-lightbox-source')).toHaveCount(0);
  await expect(page.locator('.gallery-item img').first()).toHaveCSS('visibility', 'visible');
});

test('展开途中关闭保持当前画面位置，快速重开不被旧回调清空', async ({ page }) => {
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    const cards = document.querySelectorAll<HTMLElement>('.gallery-item');
    cards[0].click();
    const image = document.querySelector<HTMLElement>('#lightboxImg')!;
    const opening = image.getAnimations()[0];
    if (opening) { opening.pause(); opening.currentTime = 90; }
    const before = image.getBoundingClientRect();
    document.querySelector<HTMLElement>('.lightbox-close')!.click();
    const after = image.getBoundingClientRect();
    // 在上一次退场尚未结束时重新打开另一张，旧清理不能隐藏新的灯箱。
    cards[1].click();
    return Math.max(Math.abs(before.x - after.x), Math.abs(before.y - after.y), Math.abs(before.width - after.width), Math.abs(before.height - after.height));
  });
  expect(result).toBeLessThan(1);
  await page.waitForTimeout(450);
  await expect(page.locator('#lightbox')).toHaveClass(/active/);
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
  await expect(page.locator('#lightboxImg')).toHaveAttribute('src', /lanpu-2/);
  await expect(page.locator('.is-lightbox-source')).toHaveCount(1);
  await expect(page.locator('.gallery-item img').first()).toHaveCSS('visibility', 'visible');
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(page.locator('.is-lightbox-source')).toHaveCount(0);
  await expect(page.locator('.gallery-item').nth(1)).toBeFocused();
});

test('切图过程中关闭可返回远处照片且无隐藏图片残留', async ({ page }) => {
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#lightboxCounter')).toHaveText('Moments · 4 / 4');
  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(page.locator('.is-lightbox-source')).toHaveCount(0);
  const last = page.locator('.gallery-item').last();
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await expect(last.locator('img')).toHaveCSS('visibility', 'visible');
});

test('切图淡入尚未完成时关闭，不会突然闪亮', async ({ page }) => {
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const opacity = await page.evaluate(() => {
    document.querySelector<HTMLElement>('.gallery-item')!.click();
    document.querySelector<HTMLElement>('.lightbox-next')!.click();
    const image = document.querySelector<HTMLElement>('#lightboxImg')!;
    const changing = image.getAnimations()[0];
    changing.pause();
    changing.currentTime = 45;
    const before = Number(getComputedStyle(image).opacity);
    document.querySelector<HTMLElement>('.lightbox-close')!.click();
    return { before, after: Number(getComputedStyle(image).opacity) };
  });
  expect(opacity.before).toBeGreaterThan(0.45);
  expect(opacity.before).toBeLessThan(1);
  expect(opacity.after).toBeCloseTo(opacity.before, 3);
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(page.locator('.is-lightbox-source')).toHaveCount(0);
});
