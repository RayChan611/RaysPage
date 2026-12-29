import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function openPoem(page: Page) {
  await page.goto('/essays.html');
  await page.getByRole('button', { name: '诗词' }).click();
  await page.locator('#searchInput').fill('轻似梦');
  await expect(page.locator('.essay-card:visible')).toHaveCount(1);
  await page.locator('#entry-qingsimeng').click();
  await expect(page).toHaveURL(/essay-qingsimeng\.html$/);
}

test('首页进入另一篇随笔时不套用旧列表筛选', async ({ page }) => {
  await openPoem(page);
  await page.locator('.nav-logo').click();
  const entry = page.locator('#recent a[href*="/essay-"]');
  const target = await entry.getAttribute('href');
  await entry.click();
  await expect(page.locator('.note-back-fixed')).toBeVisible();
  await page.locator('.note-back-fixed').click();
  await expect(page.locator('#searchInput')).toHaveValue('');
  await expect(page.locator('button[data-kind=all]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.essay-card[href="' + target!.slice(1) + '"]')).toBeVisible();
});

test('两次列表记录各自保留筛选，连续后退还原较早的一条', async ({ page }) => {
  await openPoem(page);
  await page.locator('.note-back-fixed').click();
  const field = page.locator('#searchInput');
  await expect(field).toHaveValue('轻似梦');
  await field.fill('');
  await page.getByRole('button', { name: '短句' }).click();
  await page.locator('#entry-correct-answer').click();
  await expect(page).toHaveURL(/essay-correct-answer\.html$/);
  await page.goBack();
  await expect(page.locator('button[data-kind=quote]')).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/essay-qingsimeng\.html$/);
  await page.goBack();
  await expect(page.locator('button[data-kind=poem]')).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toHaveValue('轻似梦');
  await expect(page.locator('.essay-card:visible')).toHaveCount(1);
});

test('手机翻篇标题左右两端和中间都能点击，回顶按钮不遮挡', async ({ page }, info) => {
  test.skip(!info.project.use.isMobile, '只检查触屏布局');
  await page.goto('/essay-choice.html');
  const next = page.locator('.article-pagination-link--next');
  await next.evaluate(element => {
    const top = element.getBoundingClientRect().bottom + scrollY - innerHeight + 30;
    window.scrollTo({ top, behavior: 'instant' });
  });
  await expect(next).toBeInViewport();
  const hits = () => next.evaluate(link => {
    const rect = link.querySelector('.article-pagination-title')!.getBoundingClientRect();
    return [.08, .5, .92].map(ratio => link.contains(document.elementFromPoint(
      rect.left + rect.width * ratio, rect.top + rect.height / 2)));
  });
  await expect.poll(hits).toEqual([true, true, true]);
  const title = await next.locator('.article-pagination-title').boundingBox();
  await page.touchscreen.tap(title!.x + title!.width * .92, title!.y + title!.height / 2);
  await expect(page).toHaveURL(/essay-trial\.html$/);
});

test('无效地址返回中文 404，数字清晰且能返回首页', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '静态错误页检查一次');
  const response = await page.goto('/no-such-article.html');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('有些路，走过才知道不通。');
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  expect(results.violations).toEqual([]);
  await page.getByRole('link', { name: '返回首页' }).click();
  await expect(page).toHaveURL(/\/$/);
});
