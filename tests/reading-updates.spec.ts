import { expect, test } from '@playwright/test';

const chapter = '决策与责任';

test('《原则》目录定位章节，重新访问时可以接着读', async ({ page }, testInfo) => {
  const note = '/note-principles.html';
  await page.goto(note);
  const button = page.locator('#reading-toc button').filter({ hasText: chapter });
  const heading = page.getByRole('heading', { name: chapter, exact: true });
  if (testInfo.project.use.isMobile) {
    await page.locator('#reading-toggle').tap();
    await button.tap();
  } else {
    await button.click();
  }
  await expect(button).toHaveAttribute('aria-current', 'location');
  await expect(heading).toBeInViewport();

  await page.goto('/notes.html');
  await page.goto(note);
  const resume = page.locator('[data-reading-resume]');
  await expect(resume).toContainText(chapter);
  await resume.click();
  await expect(heading).toBeInViewport();
  await expect(button).toHaveAttribute('aria-current', 'location');
});

test('全站搜索定位正文与单张照片，后退恢复搜索词和结果', async ({ page }) => {
  await page.goto('/photos.html');
  await page.locator('#quickSearchTrigger').click();
  const input = page.locator('#quickSearchInput');
  await input.fill(chapter);
  await page.locator('.quick-search-result[href="/note-principles.html"]').click();
  const hit = page.locator('.note-body .search-hit');
  await expect(hit).toHaveText(chapter);
  await expect(hit).toBeInViewport();
  await page.goBack();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue(chapter);

  // 同页打开照片后，后退需要先关闭大图，再恢复原来的搜索结果。
  await input.fill('池塘');
  const photo = page.locator('.quick-search-result[href$="#view-photo-lanpu-1"]');
  await photo.click();
  await expect(page.locator('#lightbox.active #lightboxImg')).toHaveAttribute('alt', /池塘/);
  await page.goBack();
  await expect(page.locator('#lightbox')).toHaveAttribute('aria-hidden', 'true');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('池塘');
  await expect(photo).toBeInViewport();
});

test('按文体与关键词同时筛选，返回列表后保留两项选择', async ({ page }) => {
  await page.goto('/essays.html');
  const poems = page.getByRole('button', { name: '诗词' });
  const input = page.locator('#searchInput');
  const results = page.locator('.essay-card:visible');
  await poems.click();
  await expect(results).toHaveCount(2);
  await input.fill('轻似梦');
  await expect(results).toHaveCount(1);
  await results.first().click();
  await expect(page).toHaveURL(/essay-qingsimeng\.html$/);
  await page.goBack();
  await expect(poems).toHaveAttribute('aria-pressed', 'true');
  await expect(input).toHaveValue('轻似梦');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toBeInViewport();
});
