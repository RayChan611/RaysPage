# Ray's Page

Ray Chan 的个人网站，收录个人介绍、Soul-Searching 文章、阅读笔记与摄影作品。项目使用 Astro 生成静态 HTML，并由 EdgeOne 发布仓库中已构建的 `dist/` 目录。

## 技术栈

- Astro 7：静态站点生成器，负责页面、内容集合与构建。
- MDX：在 Markdown 内容中使用组件化结构。
- TypeScript：用于页面数据、内容模型与自动化测试。
- Playwright：在真实浏览器中检查桌面端、移动端、交互与无障碍问题。

## 本地运行

需要 Node.js 22.23.4 或更高版本；仓库的 `.nvmrc` 固定使用 24.18.0，本地开发和自动检查应使用这一版本。

```bash
npm ci
npm run dev
```

开发服务器默认地址为 `http://localhost:4321`。

## 常用命令

```bash
npm run check      # Astro 与 TypeScript 检查
npm run build      # 构建静态网站到 dist/
npm run photos:optimize # 生成并校验 400/600/800/1280px WebP（需要 cwebp 与 webpinfo）
npm run resume:pack -- --pdf /项目外/简历.pdf --profile /项目外/resume.json --code-file /项目外/访问码.txt
npm run validate   # 校验构建产物、链接、HTML 结构与安全响应头配置
npm test           # 依次执行检查、构建和产物校验
npm run test:e2e   # 执行桌面端和移动端浏览器回归测试
npm run audit      # 检查中危及以上依赖漏洞
npm run preview    # 本地预览 Astro 构建结果
```

首次执行端到端测试前，安装 Chromium 和 WebKit（用于接近 iPhone Safari 的核心浏览器验收）：

```bash
npx playwright install chromium webkit
```

## 项目结构

```text
site/src/content/   Soul-Searching 文章与阅读笔记（MDX）
site/src/data/      摄影作品等结构化数据
site/src/layouts/   全站共用页面骨架
site/src/pages/     页面与 JSON、RSS、Sitemap 输出入口
site/public/        样式、脚本、照片等静态资源
source-assets/       不随网站发布的旧图片原始素材
scripts/            构建产物校验和本地静态服务器
tests/              Playwright 浏览器回归测试
dist/               提交并用于线上发布的构建产物
```

## 内容维护

- 首页的 Recent Entries 从摄影目录读取兰圃系列照片，默认每 3 秒轮播一张。可在照片右下方暂停或继续轮播，系统开启减少动态效果时可用箭头手动切换。最新文章和阅读笔记固定展示，没有独立内页的摘录会链接到笔记列表中的对应位置。
- 首页手机端使用独立裁切的轻量背景图。更换背景时应同时准备桌面图与手机图；手机图片地址由 `site/src/pages/index.astro` 中的 `preloadPhotoMobile` 统一提供给图片与预加载，避免手机重复下载桌面原图。

- 新文章放入 `site/src/content/essays/`，并沿用现有文件的 frontmatter（文件顶部元数据）字段。
- 文章排版通过 `presentation` 显式选择：默认 `article` 是连续阅读的内页，`quote` 是短句扉页，`poem` 是保留诗句换行的扉页；不按字数或标签自动猜测。可参考 `no-belief.mdx`、`qingsimeng.mdx` 与 `embers-remain.mdx`。
- Soul-Searching 目录与文章保留普通链接，在支持跨页面视图转场的浏览器中共享标题动画；减少动态效果时关闭该动画。返回目录会恢复同标签页最近 30 分钟的筛选和阅读位置；禁用存储时退回普通导航。
- 新阅读笔记放入 `site/src/content/notes/`。
- 摄影系列与图片元数据维护在 `site/src/data/photos.ts`；每张图片都应提供能说明画面的 `alt` 替代文本。
- 新增摄影原图并补齐 `site/src/data/photos.ts` 元数据后，运行 `npm run photos:optimize` 生成并校验画廊使用的 400、600、800 与最高 1280px WebP；普通画廊不会加载原图，桌面灯箱按需加载原图，手机与省流量模式优先使用可用的中尺寸 WebP（最高 1280px）。命令需要本机可用的 `cwebp` 与 `webpinfo`，也可以分别通过 `CWEBP_PATH`、`WEBPINFO_PATH` 指定路径。替换原图并希望强制重建已有派生图时，执行 `npm run photos:optimize -- --force`。
- 内容日期相同时，网站会使用内容 ID 作为固定的第二排序条件，避免不同环境下顺序漂移。
- 不再展示但需要保留的旧图片放在 `source-assets/`，不要留在 `site/public/`；公开目录中的文件会原样进入 `dist/`。

## 受保护的简历

页脚署名链接至 `/resume.html`。此页不进入主导航、站内搜索、RSS 或站点地图，设置 `noindex`，并关闭第三方统计。解锁后显示网页版简历，可下载未经改动的原始 PDF；结束查看、刷新或离开页面时锁定，打开满 15 分钟也会锁定。

项目仍采用静态部署，没有新增服务器或依赖。`resume:pack` 使用浏览器和 Node.js 原生的 AES-256-GCM 加密，结合 PBKDF2-SHA256（600,000 次迭代）、随机盐和随机初始向量；公开目录中仅保存 `site/public/private/resume.enc` 密文。该目录名不代表服务器访问权限，资料的保密性来自加密和访问码的强度。默认生成的随机访问码具有 120 位随机性。页面不会保存访问码或已解密资料到浏览器存储，也不会将访问码放进 URL 或发送到服务器。

原始 PDF、`resume.json` 和访问码文件必须放在项目目录外。运行打包命令时，访问码文件不存在则生成随机访问码，并将文件权限设为仅当前用户可读写；已存在则复用，命令不会输出访问码。支持在该文件中设置 6–64 位英文字母或数字，不区分大小写，空格和连字符作为分隔符忽略。短码或含姓名、生日等常见模式的访问码容易被离线猜中；不应将这种设置视为可靠的私密资料保护。访问码不得提交到仓库。网页版资料结构由 `site/src/lib/resume-vault.ts` 的 `ResumeProfile` 定义，内容与 PDF 分别维护；更新后先重新打包，再运行 `npm test` 检查并构建。

静态加密适合持码查看，不能提供逐人授权或即时撤销。换码重新加密也不能让已保存的旧密文、旧访问码和已下载的 PDF 失效；需要这些控制时，应改为服务端授权和私有文件存储。不要把明文简历、联系方式或访问码写进公开页面、测试夹具或提交历史。

## 构建与发布

GitHub Actions 会在推送或 Pull Request（合并请求）时执行依赖审计、类型检查、构建、产物校验和浏览器测试。EdgeOne 直接发布仓库内的 `dist/`，因此修改源代码后必须重新执行 `npm test`，并将对应的 `dist/` 变化一同提交，否则 CI 会失败。

自动检查使用 Ubuntu 24.04，分步安装浏览器所需的系统依赖和 Chromium、WebKit。

EdgeOne 在发布静态产物前仍会读取 `.nvmrc` 并切换 Node.js；当前固定为平台预装且满足 Astro 要求的 24.18.0。调整此版本时，应先核对平台支持情况，并在相同版本下完成本地构建和浏览器测试，避免在上传产物前因运行环境切换失败而中断发布。

构建完成时，`scripts/version-static-assets.mjs` 会给 `public` 中的 CSS/JS 生成带内容哈希（由文件内容计算的版本标识）的同目录副本，并替换所有页面（包含 404）的资源引用。`dist/asset-manifest.json` 记录对应关系；原地址暂时保留以兼容旧页面。新页面会请求与其配套的新资源地址，避免缓存中的旧脚本或样式混入。产物校验会检查清单、内容哈希和页面引用。Astro 自己生成的 `/_astro/` 资源继续由 Astro 管理版本。

浏览器回归覆盖 Chromium 的桌面和三档手机尺寸，以及 WebKit 手机的首页动效、文章往返、横屏导航、搜索和照片浏览。WebKit 自动化无法代替 Safari 真机的软键盘、地址栏伸缩和双指缩放验收；发布交互变化前仍需在真实 iPhone 上抽查这些行为。

`main` 是受保护分支：改动应提交到 `codex/*` 等工作分支，通过 Pull Request 合并；名为 `validate` 的 CI 检查必须通过，但个人仓库不要求额外审批。Dependabot 每周检查 npm 依赖、每月检查 GitHub Actions 依赖，安全修复会以可审核的 Pull Request 提交。

项目当前不需要本地环境变量，也不要把令牌、密码或私钥写入仓库。
