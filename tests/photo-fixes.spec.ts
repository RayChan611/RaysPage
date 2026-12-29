import { expect, test } from '@playwright/test';

test('从系列封面进入画廊，关闭第九张后保持原位', async ({ page }) => {
  await page.goto('/photos.html');
  await page.locator('.series-cover[href="#series-lanpu"]').click();
  await expect(page).toHaveURL(/#series-lanpu$/);
  const photo = page.locator('#photo-lanpu-9');
  await photo.evaluate((item) => item.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await photo.click();
  const top = await page.evaluate(() => scrollY);
  await page.locator('.lightbox-close').click();
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(photo).toBeFocused();
  await expect(photo).toBeInViewport();
  // WebKit 对居中滚动取整时可能相差 1 像素，和相册实际纠偏的阈值保持一致。
  expect(Math.abs(await page.evaluate(() => scrollY) - top)).toBeLessThanOrEqual(1);
});

test('打开分享链接切到第五张后，后退回到第五张并允许前进', async ({ page }) => {
  await page.goto('/photos.html#view-photo-lanpu-1');
  for (let i = 0; i < 4; i++) await page.locator('.lightbox-next').click();
  await expect(page).toHaveURL(/#view-photo-lanpu-5$/);
  await page.goBack();
  const fifth = page.locator('#photo-lanpu-5');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(fifth).toBeInViewport();
  await expect(fifth).toBeFocused();
  await page.goForward();
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 5 / 10');
  await page.locator('.lightbox-close').click();
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(fifth).toBeInViewport();
  await expect(fifth).toBeFocused();
});

test('全部系列按钮贴近屏幕底部时菜单完整可见', async ({ page }, testInfo) => {
  const width = testInfo.project.use.isMobile ? 390 : 1440;
  await page.setViewportSize({ width, height: 896 });
  await page.goto('/photos.html');
  const button = page.locator('.series-picker summary');
  const bottom = await button.evaluate((el) => el.getBoundingClientRect().bottom);
  await page.setViewportSize({ width, height: Math.ceil(bottom) + 2 });
  await button.click();
  await expect(page.locator('.series-picker-list a').first()).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.series-picker-list a').last()).toBeInViewport({ ratio: 1 });
});

test('手机横屏看竖幅照片时给照片留足高度，翻图按钮位于两侧', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, '仅检查手机横屏');
  await page.setViewportSize({ width: 667, height: 320 });
  await page.goto('/photos.html#view-photo-lanpu-1');
  const image = page.locator('#lightboxImg');
  await expect.poll(() => image.evaluate((img) => img.clientHeight)).toBeGreaterThan(230);
  await expect(page.locator('.lightbox-prev')).toBeInViewport({ ratio: 1 });
  await page.locator('.lightbox-next').tap();
  await expect(page.locator('#lightboxCounter')).toHaveText('兰圃 · 2 / 10');
});
