import { expect, test, type Locator, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('pagereveal', (event) => {
      const transition = (event as PageRevealEvent).viewTransition;
      const root = document.documentElement;
      if (!transition) {
        root.dataset.testChapter = '无动画';
        return;
      }
      // 只有两端都有快照且浏览器生成标题动画，才算完成一次共享标题转场。
      transition.ready.then(async () => {
        const hasPair = ['old', 'new'].every(side =>
          getComputedStyle(root, '::view-transition-' + side + '(chapter)').width.endsWith('px')
        );
        const moving = document.getAnimations().some(({ effect }) =>
          effect instanceof KeyframeEffect && effect.pseudoElement === '::view-transition-group(chapter)'
        );
        const title = document.querySelector('[style*="view-transition-name"]')?.textContent?.trim();
        const result = hasPair && moving ? root.dataset.route + ' ' + title : '缺少两端标题动画';
        await transition.finished;
        root.dataset.testChapter = result;
      });
    });
    document.addEventListener('animationstart', (event) => {
      if (event.target instanceof Element && event.target.matches('.note-card') && event.pseudoElement) {
        event.target.setAttribute('data-test-highlight', 'true');
      }
    });
  });
});

async function roundTrip(page: Page, link: Locator, destination: string, reduce = false) {
  const from = page.url();
  const title = (await link.locator('.recent-title, .article-pagination-title').innerText()).replace(/↗$/, '').trim();
  const url = await link.evaluate((element: HTMLAnchorElement) => element.href);
  await link.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const before = await page.evaluate(() => scrollY);
  if (test.info().project.use.hasTouch) await link.tap();
  else await link.click();
  await expect(page).toHaveURL(url);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-test-chapter', reduce ? '无动画' : 'reading ' + title);
  await expect(page.locator(destination)).toHaveText(title);
  await expect(page.locator(destination)).toBeInViewport();
  if (new URL(url).hash) {
    const highlighted = page.locator('.note-card[data-test-highlight]');
    if (reduce) await expect(highlighted).toHaveCount(0);
    else await expect(highlighted).toHaveAttribute('id', new URL(url).hash.slice(1));
  }
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(from);
  await expect(html).toHaveAttribute('data-test-chapter', reduce ? '无动画' : 'return ' + title);
  await expect.poll(() => page.evaluate(y => Math.abs(scrollY - y), before)).toBeLessThanOrEqual(2);
  await expect(link).toBeInViewport();
}

test('首页进入随笔后，标题随浏览器后退回到原来的位置', async ({ page }) => {
  await page.goto('/index.html');
  await roundTrip(page, page.locator('.recent-entry[href*="essay-"]'), '.essay-hero-title');
});

test('手机缺少导航来源接口时仍然能后退到标题，并再次前进', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-webkit', '模拟支持转场但缺少导航来源的 Safari');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', { value: undefined, configurable: true });
  });
  await page.goto('/index.html#recent');
  const link = page.locator('.recent-entry[href*="essay-"]');
  await roundTrip(page, link, '.essay-hero-title');
  await page.goForward({ waitUntil: 'domcontentloaded' });
  const title = await page.locator('.essay-hero-title').innerText();
  await expect(page.locator('html')).toHaveAttribute('data-test-chapter', 'reading ' + title);
});

test('随笔文末的上一篇和下一篇均能往返，并恢复到对应的翻篇入口', async ({ page }) => {
  await page.goto('/essay-yizhibanjie.html');
  for (const direction of ['previous', 'next']) {
    await roundTrip(page, page.locator('.article-pagination-link--' + direction), '.essay-hero-title');
  }
});

for (const reduce of [false, true]) {
  test(`首页阅读入口定位笔记并返回，${reduce ? '减少动态效果时不播放动画' : '仅高亮目标摘录'}`, async ({ page }) => {
    if (reduce) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/index.html#recent');
    const link = page.locator('.recent-entry[href*="/note"]');
    // 后续更新的书也可能有独立的笔记正文。
    const excerpt = (await link.getAttribute('href'))?.includes('#');
    await roundTrip(page, link, excerpt ? '.note-card:target .note-book-name' : '.note-title-text', reduce);
  });
}
