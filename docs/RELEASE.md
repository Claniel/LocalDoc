# LocalDoc v1.6.2 · 社区贡献版 / Community Release

## [下载离线便携版 · Download LocalDoc-Portable.zip](https://github.com/liuguowei4/LocalDoc/releases/download/v1.6.2/LocalDoc-Portable.zip)

解压 ZIP，双击 **`LocalDoc.html`**，用新版桌面 Chrome 或 Edge 打开。无需安装、注册或联网。GitHub 的 Source code 是给开发者的源码包。

Extract the ZIP and open **`LocalDoc.html`** in a recent desktop version of Chrome or Edge. All seven tools work offline from the first launch. Choose the portable ZIP for the ready-to-use app.

[SHA-256 校验文件 / Checksum](https://github.com/liuguowei4/LocalDoc/releases/download/v1.6.2/LocalDoc-Portable.zip.sha256) · [中文指南](https://github.com/liuguowei4/LocalDoc/tree/v1.6.2#quick-start) · [English guide](https://github.com/liuguowei4/LocalDoc/tree/v1.6.2#english) · [反馈 / Issues](https://github.com/liuguowei4/LocalDoc/issues)

## 特别感谢 · Thank you, contributors

这版收录了四位社区贡献者的五个 PR。谢谢你们用真实的使用场景打磨 LocalDoc，也为这些容易忽略的细节补上了测试。

Four contributors brought five pull requests to this release. Thank you for taking the time to reproduce edge cases, improve the tools and test your changes.

- **[@monlex13](https://github.com/monlex13)** · 修复文件大小舍入后的单位进位。Fixed file size rounding across unit boundaries. [#1](https://github.com/liuguowei4/LocalDoc/pull/1)
- **[@nabeelbaghoor](https://github.com/nabeelbaghoor)** · 为历史记录加入不含文件名的 CSV 导出，为 JPG 和 WebP 加入长边上限。Added filename-free CSV exports and image resizing for JPG and WebP. [#12](https://github.com/liuguowei4/LocalDoc/pull/12) · [#14](https://github.com/liuguowei4/LocalDoc/pull/14)
- **[@Ankitkumar1141](https://github.com/Ankitkumar1141)** · 让 PDF 压缩提示精确到超出的字节数。Made PDF compression warnings show exactly how many bytes exceed the limit. [#13](https://github.com/liuguowei4/LocalDoc/pull/13)
- **[@chiragdhunna](https://github.com/chiragdhunna)** · 即使筛选结果为空，也能一键恢复完整列表。Added a keyboard-accessible way to reset both History filters, even when no entries match. [#15](https://github.com/liuguowei4/LocalDoc/pull/15)

## 新版怎么用

- **表单要求图片长边不超过 1280 px？** 在「图片与 PDF 压缩」中选 JPG 或 WebP，关闭「指定大小」，把「长边上限」设为 1280 px。3000 × 1500 的图片会缩到 1280 × 640，小图保留原尺寸。也可选 1920 或 2560 px。像素限制和文件大小限制分开使用。
- **明明显示 1 MB，为什么还超限？** 当上限为 1 MB（1,048,576 字节），结果是 1,048,577 字节时，提示会写明「超出 1 字节」。分别压缩时还能看到文件名和序号。整批暂停导出，调高上限或拆分后再试。文件大小显示也会在舍入到 1024 KB 时进位为 1 MB。
- **想统计处理量，又不想分享文件名？** 在「历史记录」中按工具和文件名筛选，点「导出 CSV」。每条任务一行，只含 UTC 时间、工具标识、文件数及输入、输出、节省字节数。导出不会新增历史。「重置筛选」同时清空两个条件，保留记录、顺序和统计。

## What changed

- **Resize a batch of images.** Turn off **Target size** and choose **Max long edge** for JPG or WebP. Choose 1280, 1920 or 2560 px. A 3000 × 1500 photo at 1280 px becomes 1280 × 640. Smaller images keep their dimensions. PNG and target-size compression work as before.
- **See why a PDF missed its limit.** A 1,048,577-byte PDF can display as 1 MB while exceeding a 1 MB limit by one byte. The warning shows that exact difference. In **Separate PDFs** mode it identifies the file and its position before stopping the batch. Rounded size labels now carry 1024 KB over to 1 MB.
- **Export filtered history.** **Export CSV** writes the visible tasks in order. Each row contains only UTC time, tool ID, file count and input, output and saved bytes. Filenames and search terms stay out of the file. Exporting adds no history entry. **Reset filters** restores the full list without changing records or totals.
