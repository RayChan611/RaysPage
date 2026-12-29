import { expect, test } from '@playwright/test';

test('SEO 与隐私基线：JSON-LD、sitemap lastmod 与 robots 屏蔽规则', async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '静态输出只需验证一次');

  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /private/');
  expect(robots).toContain('Disallow: /resume.html');

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);

  for (const [path, expectedType] of [
    ['/index.html', '"@type":"Person"'],
    ['/essay-embers-remain.html', '"@type":"BlogPosting"'],
    ['/note-principles.html', '"@type":"Article"'],
  ]) {
    const html = await (await request.get(path)).text();
    expect(html, path).toContain('<script type="application/ld+json">');
    expect(html, path).toContain(expectedType);
  }

  const resumeHtml = await (await request.get('/resume.html')).text();
  expect(resumeHtml).not.toContain('application/ld+json');
  expect(resumeHtml).toContain('data-private-page="true"');
});

test('读书笔记搜索框使用 search 类型、中文提示并同步 Lenis 高度', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '桌面端启用 Lenis，验证高度同步');

  await page.goto('/notes.html', { waitUntil: 'domcontentloaded' });
  const input = page.locator('#searchInput');
  await expect(input).toHaveAttribute('type', 'search');

  await page.evaluate(() => {
    const scoped = window as Window & { lenis?: { resize: () => void }; __lenisResizes?: number };
    if (!scoped.lenis) return;
    scoped.__lenisResizes = 0;
    const orig = scoped.lenis.resize.bind(scoped.lenis);
    scoped.lenis.resize = () => {
      scoped.__lenisResizes = (scoped.__lenisResizes || 0) + 1;
      orig();
    };
  });

  await input.fill('原则');
  await expect(page.locator('#searchNoResults')).toHaveText('共找到 2 条结果。');
  await expect.poll(() => page.evaluate(() => (window as Window & { __lenisResizes?: number }).__lenisResizes || 0), { timeout: 3000 }).toBeGreaterThan(0);
});

test('简历提交按钮初始化后保留装饰箭头的 aria-hidden 语义', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '无障碍结构只需验证一次');
  await page.goto('/resume.html', { waitUntil: 'domcontentloaded' });
  const submit = page.locator('#resumeSubmit');
  await expect(submit).toBeEnabled();
  await expect(submit.locator('[data-resume-submit-label]')).toHaveText('查看简历');
  await expect(submit.locator('[aria-hidden="true"]')).toHaveText('↗');
});
