import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { versionStaticAssets } from '../scripts/version-static-assets.mjs';

test('资源版本由内容决定，重复处理和嵌套页面保持正确', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '构建逻辑只需检查一次');
  const root = mkdtempSync(join(tmpdir(), 'rayspage-asset-version-'));
  try {
    for (const directory of ['css', 'js/vendor', 'nested']) mkdirSync(join(root, directory), { recursive: true });
    writeFileSync(join(root, 'css/site.css'), 'body { background: url(../images/paper.webp); }');
    writeFileSync(join(root, 'js/vendor/test.min.js'), 'window.assetVersion = 1;');
    writeFileSync(join(root, 'index.html'), '<link href="/css/site.css"><script src="/js/vendor/test.min.js"></script>');
    writeFileSync(join(root, '404.html'), '<link href="/css/site.css"><script src="https://example.org/script.js"></script>');
    writeFileSync(join(root, 'nested/page.html'), '<link href="../css/site.css"><script src="../js/vendor/test.min.js?v=1#ready"></script>');

    const initial = versionStaticAssets(root);
    expect(initial['/css/site.css']).toMatch(/^\/css\/site\.[a-f0-9]{12}\.css$/);
    expect(readFileSync(join(root, initial['/css/site.css']), 'utf8')).toContain('../images/paper.webp');
    expect(readFileSync(join(root, 'nested/page.html'), 'utf8')).toContain(`${initial['/js/vendor/test.min.js']}?v=1#ready`);
    expect(readFileSync(join(root, '404.html'), 'utf8')).toContain('https://example.org/script.js');
    const firstPage = readFileSync(join(root, 'index.html'), 'utf8');
    const firstManifest = readFileSync(join(root, 'asset-manifest.json'), 'utf8');
    expect(versionStaticAssets(root)).toEqual(initial);
    expect(readFileSync(join(root, 'index.html'), 'utf8')).toBe(firstPage);
    expect(readFileSync(join(root, 'asset-manifest.json'), 'utf8')).toBe(firstManifest);

    writeFileSync(join(root, 'css/site.css'), 'body { color: #eee; }');
    const changed = versionStaticAssets(root);
    expect(changed['/css/site.css']).not.toBe(initial['/css/site.css']);
    expect(changed['/js/vendor/test.min.js']).toBe(initial['/js/vendor/test.min.js']);
    expect(readFileSync(join(root, 'index.html'), 'utf8')).toContain(changed['/css/site.css']);
    expect(readFileSync(join(root, 'index.html'), 'utf8')).not.toContain(initial['/css/site.css']);
  } finally {
    // 只移除本测试通过 mkdtemp 创建的专用目录。
    rmSync(root, { recursive: true, force: true });
  }
});

test('产物缺失时校验器汇总错误而不抛文件读取异常', ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '构建逻辑只需检查一次');
  const root = mkdtempSync(join(tmpdir(), 'rayspage-validate-missing-'));
  try {
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, 'dist'));
    copyFileSync(new URL('../scripts/validate-dist.mjs', import.meta.url), join(root, 'scripts/validate-dist.mjs'));
    copyFileSync(new URL('../edgeone.json', import.meta.url), join(root, 'edgeone.json'));

    const result = spawnSync(process.execPath, [join(root, 'scripts/validate-dist.mjs')], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Validation failed:');
    expect(result.stderr).toContain('missing required output dist/404.html');
    for (const directory of ['assets', 'css', 'js']) {
      expect(result.stderr).toContain(`missing directory dist/${directory}/`);
    }
    expect(result.stderr).not.toContain('ENOENT');
    expect(result.stderr).not.toMatch(/^\s+at .+$/m);
  } finally {
    // 只移除本测试通过 mkdtemp 创建的专用目录。
    rmSync(root, { recursive: true, force: true });
  }
});

test('发布页面实际请求带内容版本号的样式与脚本，包含 404', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '所有产物资源只需检查一次');
  const response = await request.get('/asset-manifest.json');
  expect(response.ok()).toBe(true);
  const manifest = await response.json() as Record<string, string>;
  expect(Object.keys(manifest).length).toBeGreaterThan(10);
  for (const [original, versioned] of Object.entries(manifest)) {
    const asset = await request.get(versioned);
    expect(asset.ok(), versioned).toBe(true);
    const hash = createHash('sha256').update(await asset.body()).digest('hex').slice(0, 12);
    expect(versioned).toBe(original.replace(/\.(css|js)$/, `.${hash}.$1`));
  }
  for (const path of ['/index.html', '/essays.html', '/photos.html', '/essay-qingsimeng.html', '/404.html']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const references = await page.locator('script[src], link[rel="stylesheet"]').evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('src') || element.getAttribute('href') || '')
        .filter((url) => /^\/(css|js)\//.test(url))
    );
    expect(references.length).toBeGreaterThan(0);
    expect(references.every((url) => Object.values(manifest).includes(url)), path).toBe(true);
  }
});

test('WebKit 手机首页经历逐字阶段，并在减少动态效果时显示静态文案', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-webkit', 'Safari 类浏览器的手机核心验收');
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const tagline = page.locator('#hero-tagline');
  await expect.poll(() => tagline.evaluate((element) => ({
    active: element.classList.contains('typewriter-active'),
    complete: (element.textContent || '').includes('Capabilities. Mindset. Vision.'),
  }))).toEqual({ active: true, complete: false });
  await expect(tagline).toHaveText('Ground-up rebuild.Capabilities. Mindset. Vision.', { timeout: 10_000 });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(tagline).toHaveText('Ground-up rebuild.Capabilities. Mindset. Vision.');
  await expect(tagline).not.toHaveClass(/typewriter-pending|typewriter-active|typing/);
  await expect(tagline).toHaveCSS('opacity', '1');
});

test('WebKit 手机可使用横屏菜单、搜索、文章往返和照片浏览', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-webkit', 'Safari 类浏览器的手机核心验收');
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 667, height: 320 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#navMobileBtn').click();
  await page.locator('#navLinks a[href="/essays.html"]').click();
  await expect(page).toHaveURL(/essays\.html$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#quickSearchTrigger').click();
  await page.locator('#quickSearchInput').fill('秦观');
  await page.locator('#quickSearchResults a').first().click();
  await expect(page).toHaveURL((url) => url.pathname === '/essay-qingsimeng.html' && decodeURIComponent(url.hash) === '#find=秦观');
  await expect(page.locator('.essay-body .search-hit')).toHaveText('秦观');
  await page.locator('a.note-back-fixed').click();
  await expect(page).toHaveURL(/essays\.html$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery-item').first().click();
  await expect(page.locator('#lightbox')).toHaveClass(/active/);
  await expect(page.locator('#lightboxImg')).toBeVisible();
  await page.locator('#lightbox').click({ position: { x: 8, y: 8 } });
  await expect(page.locator('#lightbox')).toHaveAttribute('aria-hidden', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});


test('手机浏览后部摄影系列时当前标签可见，导航横移不改变照片位置', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, '仅检查会横向溢出的手机系列导航');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const scroller = page.locator('#seriesNav .container');
  await expect(page.locator('#seriesNav')).toHaveAttribute('data-overflow-end', 'true');
  for (const id of ['moments', 'lanpu']) {
    await page.locator(`#series-${id} .gallery-item`).first().scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => scrollY);
    const active = scroller.locator(`[data-target="series-${id}"]`);
    await expect(active).toHaveAttribute('aria-current', 'location');
    await expect.poll(() => active.evaluate((link) => {
      const bounds = link.getBoundingClientRect();
      const viewport = link.parentElement!.getBoundingClientRect();
      return bounds.left >= viewport.left - 1 && bounds.right <= viewport.right + 1;
    })).toBe(true);
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(scrollBefore, 0);
  }
});

test('用指针打开和关闭搜索后，焦点回到搜索按钮', async ({ page }) => {
  await page.goto('/essays.html', { waitUntil: 'domcontentloaded' });
  const trigger = page.locator('#quickSearchTrigger');
  await trigger.click();
  await expect(page.locator('#quickSearchInput')).toBeFocused();
  await page.getByRole('button', { name: '关闭搜索' }).click();
  await expect(trigger).toBeFocused();

  const directoryFilter = page.getByRole('searchbox', { name: '筛选随笔' });
  await directoryFilter.press('Control+k');
  await expect(page.locator('#quickSearchInput')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(directoryFilter).toBeFocused();
});

test('首页手机照片按住暂停、松手恢复，并可手动翻图', async ({ page }, testInfo) => {
  test.skip(!['mobile', 'mobile-webkit'].includes(testInfo.project.name), '在两种手机浏览器验证轮播控制');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/index.html#recent', { waitUntil: 'domcontentloaded' });
  const track = page.locator('#recent-track');
  const active = track.locator('a:not([inert]) img');
  await track.scrollIntoViewIfNeeded();
  await expect(track).toHaveAttribute('data-carousel-ready', '');
  await expect(page.locator('[data-recent-rotation]')).toHaveCount(0);
  const currentPhoto = await active.getAttribute('src');
  expect(currentPhoto).toBeTruthy();
  await track.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: 150, clientY: 300 }] });
  await page.waitForTimeout(3300);
  await expect(active).toHaveAttribute('src', currentPhoto!);
  await track.dispatchEvent('touchend', { touches: [] });
  await expect(active).not.toHaveAttribute('src', currentPhoto!, { timeout: 6500 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '上一张照片' }).tap();
  await expect(active).toHaveAttribute('src', currentPhoto!);
});

// 路由拦截会关闭浏览器缓存。只延迟返回页的恢复脚本，检查截图当下是否已有落点。
async function observeReturn(page: Page, script: RegExp) {
  await page.route(script, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 380));
    await route.continue();
  });
  await page.addInitScript(() => {
    window.addEventListener('pagereveal', (event) => {
      const transition = (event as PageRevealEvent).viewTransition;
      if (!transition) return;
      transition.ready.then(() => {
        const root = document.documentElement;
        const group = root.dataset.route === 'return' ? 'chapter' : 'print';
        const target = getComputedStyle(root, '::view-transition-new(' + group + ')');
        root.dataset.testReturn = target.width.endsWith('px') ? group : 'missing';
      });
    });
  });
}

test('点首页第二张照片进入对应画廊位置，后退还原照片和滚动位置', async ({ page }, testInfo) => {
  test.skip(!['desktop', 'mobile', 'mobile-webkit'].includes(testInfo.project.name), '覆盖桌面和两种手机浏览器');
  // 另用手机 Chromium 验证关闭动效时同样能准确定位。
  if (testInfo.project.name === 'mobile') await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.html#recent', { waitUntil: 'domcontentloaded' });
  const track = page.locator('#recent-track');
  const second = track.locator('a').nth(1);
  await expect(track).toHaveAttribute('data-carousel-ready', '');
  await track.scrollIntoViewIfNeeded();
  if (!testInfo.project.use.isMobile) await track.hover();
  await page.getByRole('button', { name: '下一张照片' }).click();
  await expect(second).not.toHaveAttribute('inert');
  await expect(second).toBeInViewport({ ratio: 0.99 });
  await expect(second).toHaveAttribute('href', /\/photos\.html#photo-[\w-]+-2$/);
  const target = new URL((await second.getAttribute('href'))!, page.url());
  const alt = await second.locator('img').getAttribute('alt');
  expect(alt).toBeTruthy();
  // 首页可能仍在平滑滚到 #recent，需对比真正点击时的位置。
  await second.evaluate((link) => {
    link.addEventListener('click', () => sessionStorage.setItem('test:photo-y', String(window.scrollY)), { once: true });
  });
  await second.click();

  await expect(page).toHaveURL(target.href);
  const before = await page.evaluate(() => Number(sessionStorage.getItem('test:photo-y')));
  expect(before).toBeGreaterThan(0);
  const photo = page.locator(`.gallery-item${target.hash}`);
  await expect(photo).toHaveAttribute('data-series-position', '2');
  await expect(photo.locator('img')).toHaveAttribute('alt', alt!);
  await expect(photo).toBeInViewport({ ratio: 0.5 });
  if (testInfo.project.name === 'desktop') {
    await observeReturn(page, /\/js\/recent-entries(?:\.[a-f0-9]{12})?\.js$/);
  }
  await page.goBack({ waitUntil: 'domcontentloaded' });
  if (testInfo.project.name === 'desktop') {
    await expect(page.locator('html')).toHaveAttribute('data-test-return', 'print');
  }
  await expect(page).toHaveURL(/\/index\.html#recent$/);
  await expect(track.locator('a:not([inert]) img')).toHaveAttribute('alt', alt!);
  await expect.poll(async () => Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(2);
  await expect(second).toBeInViewport({ ratio: 0.99 });
});

test('全部系列可用键盘关闭，并能跳到摄影系列', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos.html', { waitUntil: 'domcontentloaded' });
  const picker = page.locator('.series-picker');
  const summary = picker.locator('summary');
  await summary.click();
  await expect(picker.getByRole('link')).toHaveCount(6);
  const f1 = picker.getByRole('link', { name: /F1 2025 上海/ });
  await f1.focus();
  await f1.press('Escape');
  await expect(f1).toBeHidden();
  await expect(summary).toBeFocused();
  await summary.press('Enter');
  await f1.click();
  await expect(page).toHaveURL(/#series-f1-2025$/);
  await expect(f1).toBeHidden();
  const target = page.getByRole('region', { name: 'F1 2025 上海' });
  await expect(target).toBeFocused();
  await expect(target.getByRole('heading', { level: 2 })).toBeInViewport();
  await expect(page.locator('.series-nav-link[data-target="series-f1-2025"]')).toHaveAttribute('aria-current', 'location');
});

test('打开《原则》时目录书名与内页标题共享同一组原生转场', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '在支持跨文档转场的桌面浏览器验证标题快照');
  await page.addInitScript(() => {
    window.addEventListener('pagereveal', (event) => {
      const transition = (event as PageRevealEvent).viewTransition;
      if (!transition) return;
      transition.ready.then(() => {
        const sharedTitle = document.getAnimations().some(({ effect }) =>
          effect instanceof KeyframeEffect && effect.pseudoElement === '::view-transition-group(chapter)'
        );
        sessionStorage.setItem('test:note-title-transition', String(sharedTitle));
      });
    });
  });
  await page.goto('/notes.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#note-principles').click();
  await expect(page).toHaveURL(/\/note-principles\.html$/);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('test:note-title-transition'))).toBe('true');
});

for (const browserBack of [false, true]) {
  test(`读书笔记通过${browserBack ? '浏览器后退' : '页内返回'}恢复筛选结果和阅读位置`, async ({ page }, testInfo) => {
    await page.goto('/notes.html', { waitUntil: 'domcontentloaded' });
    const input = page.locator('#searchInput');
    const card = page.locator('#note-principles');
    const matches = page.locator('#notesList .note-card:not([inert])');
    await input.fill('原则');
    await expect(matches).toHaveCount(2);
    await card.evaluate((element) => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await card.click();
    await expect(page).toHaveURL(/\/note-principles\.html$/);
    if (testInfo.project.name === 'desktop') {
      await observeReturn(page, /\/js\/search(?:\.[a-f0-9]{12})?\.js$/);
    }
    if (browserBack) await page.goBack({ waitUntil: 'domcontentloaded' });
    else await page.locator('.note-back-fixed').click();

    await expect(page).toHaveURL(/\/notes\.html$/);
    if (testInfo.project.name === 'desktop') {
      await expect(page.locator('html')).toHaveAttribute('data-test-return', 'chapter');
    }
    await expect(input).toHaveValue('原则');
    await expect(matches).toHaveCount(2);
    await expect(matches.first()).toHaveAttribute('id', 'note-principles');
    await expect(page.locator('#note-extra-2')).toBeVisible();
    await expect.poll(async () => Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(2);
    await expect(card).toBeInViewport();

    await input.fill('');
    await expect(page.locator('#note-gift-of-the-magi [data-note-expand]')).toBeVisible();
  });
}

test('未筛选时键盘返回到原笔记，重新进目录或打开摘录链接时显示正常列表', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '验证键盘焦点与独立访问');
  await page.goto('/notes.html');
  const card = page.locator('#note-principles');
  await card.focus();
  await card.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/note-principles\.html$/);
  await page.locator('.note-back-fixed').press('Enter');
  await expect(card).toBeFocused();
  await expect.poll(async () => Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(2);

  const input = page.locator('#searchInput');
  await input.fill('原则');
  await expect(page.locator('#note-extra-1')).toHaveAttribute('inert', '');
  await card.click();
  await expect(page).toHaveURL(/\/note-principles\.html$/);
  await page.goto('/notes.html#note-extra-1');
  await expect(input).toHaveValue('');
  await expect(page.locator('#note-extra-1')).toBeInViewport();
  await page.goto('/notes.html');
  await expect(input).toHaveValue('');
  await expect(page.locator('#notesList .note-card[inert]')).toHaveCount(0);
});
