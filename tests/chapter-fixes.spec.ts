import { expect, test, type Page } from '@playwright/test';

async function selectChapter(page: Page, title: string) {
  const toggle = page.locator('#reading-toggle');
  if (await toggle.isVisible()) await toggle.click();
  await page.locator('#reading-toc button').filter({ hasText: title }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeInViewport();
}

test('查阅正文不替换原有续读位置，主动切换章节后才更新', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const note = '/note-principles.html';
  await page.goto(note);
  await selectChapter(page, '决策与责任');
  await expect(page.locator('#reading-toc [aria-current]')).toHaveText('决策与责任');
  await page.goto('/notes.html');

  await page.goto(note + '#find=' + encodeURIComponent('从失败到成功'));
  await expect(page.locator('.note-body .search-hit')).toBeInViewport();
  await page.goto('/notes.html');
  await page.goto(note);
  await expect(page.locator('[data-reading-resume]')).toContainText('决策与责任');

  // 普通阅读页中直接搜索同一篇，也必须保护旧位置，包括立即离页时的最后一次保存。
  await page.locator('#quickSearchTrigger').click();
  await page.locator('#quickSearchInput').fill('我的低谷');
  await page.locator('.quick-search-result[href="/note-principles.html"]').click();
  await expect(page.locator('.note-body .search-hit')).toHaveText('我的低谷');
  await page.goto('/notes.html');
  await page.goto(note);
  await expect(page.locator('[data-reading-resume]')).toContainText('决策与责任');

  await page.goto(note + '#find=' + encodeURIComponent('我的低谷'));
  await expect(page.locator('.note-body .search-hit')).toBeInViewport();
  await selectChapter(page, '人生原则');
  await page.goto('/notes.html');
  await page.goto(note);
  await expect(page.locator('[data-reading-resume]')).toContainText('人生原则');
});

test('正文末尾可见时，目录仍标记主动选择的倒数第二节', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/essay-choice.html');
  await selectChapter(page, '知道自己的价位');
  await expect(page.locator('#reading-toc [aria-current]')).toHaveText('知道自己的价位');
  await expect(page.locator('#reading-toggle .reading-count')).toHaveText('04 / 05');
  await selectChapter(page, '相变的潜热');
  await expect(page.locator('#reading-toc [aria-current]')).toHaveText('相变的潜热');
});
