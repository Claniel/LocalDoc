# 参与 LocalDoc · Contributing to LocalDoc

[中文](#zh) · [English](#english) · [Issues](https://github.com/liuguowei4/LocalDoc/issues) · [Pull requests](https://github.com/liuguowei4/LocalDoc/pulls)

<a id="zh"></a>
## 中文

第一次提 PR？可以从 [新手任务][first] 里选一个，或看看 [需要帮助][help]、[文档][docs] 和 [翻译][translation]。欢迎用中文或英文交流。

标有 [design discussion][design] 的任务还在选方案。可以先留言分享兼容性测试、体积测量或界面草图，等大家明确范围后再写代码。

### 从一个小问题开始

- **想改代码**　看看 [PR #1](https://github.com/liuguowei4/LocalDoc/pull/1)。贡献者修正了文件大小进位时的单位显示，并用几个边界值写了[回归测试](./tests/history.test.ts)。动手前先看看 Issue 留言，说明你准备怎么做，方便大家避免重复工作。
- **想改文档或翻译**　可直接在 GitHub 编辑 [README](./README.md) 并预览链接。界面文字通常写在[工具组件](./src/features/)中，用 [`t('中文', 'English')`](./src/lib/i18n.ts) 配对。检查两种语言的按钮、提示和无障碍标签，留意窄屏换行。
- **想帮忙测试**　用[便携版](https://github.com/liuguowei4/LocalDoc/releases/latest/download/LocalDoc-Portable.zip)打开「智能打码脱敏」→「批量示例」。选中付款通知，翻到第 2 页，再移除另外两份文件。预览应加宽，页码和遮罩应保留。发现异常时，请在 [Issues](https://github.com/liuguowei4/LocalDoc/issues) 写明版本、浏览器、步骤、预期和实际结果。

**保护隐私。** 公开的截图、日志和测试文件请只用[内置示例](./src/lib/examples.ts)或虚构数据，检查文件名和元数据。请勿上传真实合同、证件或密钥。处理文件时保持本地离线运行。即使用户选择保留导出文件名，脱敏检查报告和新增脱敏历史仍应使用编号，避免写入原文件名、原文或字段值。

### 在本机运行

先 [Fork 仓库](https://github.com/liuguowei4/LocalDoc/fork)。使用 Node.js 22.13+ 和 npm，将下面的 `YOUR-USERNAME` 换成你的 GitHub 用户名。

```sh
git clone https://github.com/YOUR-USERNAME/LocalDoc.git
cd LocalDoc
git switch -c my-first-change
npm ci
npm run dev
```

首次安装会下载依赖并准备 OCR 和 PDF 资源。打开 [本地工作台](http://127.0.0.1:3000/)，点击「试用示例」。工具代码在 [src/features](./src/features/)，后台处理在 [src/workers](./src/workers/)。

### 验证并提交

1. 在另一个终端进入项目目录。代码改动可先跑相关测试，如 `npm test -- tests/history.test.ts`。PR 自动检查会运行 `npm test` 和 `npm run build`。只改文档时，预览排版并检查链接即可。
2. 改了界面交互，可在构建后运行 `npm run test:e2e -- tests/locale.spec.ts` 或用 `npm run test:e2e` 跑完整浏览器测试。Windows 默认使用 Chrome，其他平台先运行 `npx playwright install chromium`。改了离线打包，可依次运行 `npm run release` 和 `npm run test:portable` 验证本地 ZIP。
3. 用 `git status` 核对文件，只暂存本次改动。以下以修改 README 为例，请按实际情况替换文件和提交信息。

```sh
git add README.md
git diff --cached
git commit -m "docs: clarify how to open the portable edition"
git push -u origin my-first-change
```

在 GitHub 从你的分支向 `liuguowei4/LocalDoc` 的 `main` 发起 PR。说明改了什么、如何验证、还有哪些情况没测。有对应的 Issue 就附上链接。

## English

First pull request? Browse [good first issues][first], [help wanted][help], [documentation][docs] or [translation][translation]. English and Chinese are both welcome.

For [design discussions][design], start with a comment. A compatibility test, a size measurement or a sketch can help narrow the scope before anyone starts coding.

### Pick a small change

- **Code** · In [PR #1](https://github.com/liuguowei4/LocalDoc/pull/1), a contributor fixed a rounding issue in file size labels and added [boundary tests](./tests/history.test.ts). Check the issue discussion and share your plan to avoid duplicating work.
- **Docs or translation** · You can edit the [README](./README.md) on GitHub and preview the links there. Most UI strings live in [tool components](./src/features/) as [`t('中文', 'English')`](./src/lib/i18n.ts) pairs. Check buttons, messages and accessible labels in both languages, including on narrow screens.
- **Testing** · Open the [portable edition](https://github.com/liuguowei4/LocalDoc/releases/latest/download/LocalDoc-Portable.zip), then choose **Smart Redaction → Batch sample**. Select the invoice, go to page 2 and remove the other two files. The preview should expand and keep the page and masks. If it doesn't, report the app version, browser, steps, expected result and actual result in [Issues](https://github.com/liuguowei4/LocalDoc/issues).

**Protect privacy.** Use [built-in samples](./src/lib/examples.ts) or synthetic data in public screenshots, logs and tests. Check filenames and metadata. Never post real contracts, IDs or secrets. Keep file processing local and offline. Even when exports retain filenames, redaction reports and new redaction history entries should use numbers and omit original names, text and field values.

### Run locally

[Fork the repository](https://github.com/liuguowei4/LocalDoc/fork). Use Node.js 22.13+ and npm. Replace `YOUR-USERNAME` with your GitHub username.

```sh
git clone https://github.com/YOUR-USERNAME/LocalDoc.git
cd LocalDoc
git switch -c my-first-change
npm ci
npm run dev
```

The first install downloads dependencies and prepares OCR and PDF assets. Open [LocalDoc](http://127.0.0.1:3000/) and choose **Try sample**. Tools live in [src/features](./src/features/) and background workers in [src/workers](./src/workers/).

### Verify and submit

1. In a second terminal, open the project directory. For code changes, start with a focused test such as `npm test -- tests/history.test.ts`. PR checks run `npm test` and `npm run build`. For docs alone, preview the changes and check links.
2. For UI changes, build first, then run `npm run test:e2e -- tests/locale.spec.ts` or the full `npm run test:e2e`. Windows uses Chrome by default. On other platforms, run `npx playwright install chromium` first. For portable packaging changes, run `npm run release` followed by `npm run test:portable` to check the local ZIP.
3. Check `git status` and stage only your changes. For example, adapt the following README edit to your own files and commit message.

```sh
git add README.md
git diff --cached
git commit -m "docs: clarify how to open the portable edition"
git push -u origin my-first-change
```

On GitHub, open a PR from your branch into `liuguowei4/LocalDoc` on `main`. Describe what changed, how you verified it and anything you couldn't test. Link the issue if there is one.

[first]: https://github.com/liuguowei4/LocalDoc/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22
[help]: https://github.com/liuguowei4/LocalDoc/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22
[docs]: https://github.com/liuguowei4/LocalDoc/issues?q=is%3Aissue%20is%3Aopen%20label%3Adocumentation
[translation]: https://github.com/liuguowei4/LocalDoc/issues?q=is%3Aissue%20is%3Aopen%20label%3Atranslation
[design]: https://github.com/liuguowei4/LocalDoc/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22design%20discussion%22
