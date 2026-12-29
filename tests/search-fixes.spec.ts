import { expect, test } from '@playwright/test';

test('搜全站能找到首页自白和联系区', async ({ page }) => {
  await page.goto('/essays.html');
  await page.locator('#quickSearchTrigger').click();
  const input = page.locator('#quickSearchInput');
  const first = page.locator('.quick-search-result').first();
  for (const text of ['关于', '广州', '尚未完成的自己']) {
    await input.fill(text);
    await expect(first).toHaveAttribute('href', '/index.html#about');
  }
  await input.fill('联系');
  await expect(first).toHaveAttribute('href', '/index.html#contact');
  await first.click();
  await expect(page.locator('#contact h2')).toBeInViewport();
});

test('搜索显示准确总数，展开后可以打开末条并多次返回', async ({ page }) => {
  await page.goto('/photos.html');
  await page.locator('#quickSearchTrigger').click();
  const input = page.locator('#quickSearchInput');
  const status = page.locator('#quickSearchStatus');
  const links = page.locator('.quick-search-result');
  await input.fill('青岛');
  await expect(status).toContainText('共 19 条');
  await expect(links).toHaveCount(10);
  await page.getByRole('button', { name: /显示更多/ }).click();
  await expect(links).toHaveCount(19);
  await links.last().click();
  const lightbox = page.locator('#lightbox.active');
  await expect(lightbox).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('青岛');
    await expect(links).toHaveCount(19);
    await expect(links.last()).toBeInViewport();
    if (!i) {
      await page.goForward();
      await expect(lightbox).toBeVisible();
    }
  }
  await input.fill('摄影');
  await expect(status).toContainText('共 63 条');
  await expect(links).toHaveCount(10);
});

test('跨页重复后退保留搜索，主动关闭后不再弹出', async ({ page }) => {
  await page.goto('/essays.html');
  await page.locator('#quickSearchTrigger').click();
  const input = page.locator('#quickSearchInput');
  await input.fill('原则');
  await page.locator('.quick-search-result[href="/note-principles.html"]').click();
  await expect(page).toHaveURL(/note-principles\.html$/);
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('原则');
    if (!i) await page.goForward();
  }
  await page.locator('.quick-search-close').click();
  await expect(page.locator('#quickSearch')).toBeHidden();
  await page.goForward();
  await page.goBack();
  await expect(page.locator('#quickSearch')).toBeHidden();
});

test('横屏只剩 210 像素高度时，仍能点开第一条结果', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-webkit', '模拟手机横屏键盘占用空间');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/essays.html');
  await page.locator('#quickSearchTrigger').click();
  await page.locator('#quickSearchInput').fill('原则');
  await page.setViewportSize({ width: 844, height: 210 });
  await expect(page.locator('.quick-search-result').first()).toBeInViewport({ ratio: 0.9 });
});
