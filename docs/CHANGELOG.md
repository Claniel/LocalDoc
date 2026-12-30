# LocalDoc 更新日志 · Changelog

[已发布版本与下载 · Releases and downloads](https://github.com/liuguowei4/LocalDoc/releases)

## [v1.6.3 · 卢比金额脱敏与多页 OCR / Rupee redaction & multi-page OCR](https://github.com/liuguowei4/LocalDoc/releases/tag/v1.6.3)

[下载离线便携版 · Portable ZIP](https://github.com/liuguowei4/LocalDoc/releases/download/v1.6.3/LocalDoc-Portable.zip) · [中文常见问题](./FAQ.md#zh) · [English FAQ](./FAQ.md#english)

### 特别感谢 · Special thanks

感谢 **Yash Parmar** 在 LinkedIn 上反馈印度卢比金额打码不完整的问题，并提供 `₹12,34,567.00` 和 `₹1,50,000` 两个示例。我们用这两个示例复现了[问题 #17](https://github.com/liuguowei4/LocalDoc/issues/17)，也用它们验证了导出的 PDF，确认两笔金额从卢比符号到最后一位数字都已遮住。

Thank you, **Yash Parmar**, for reporting incomplete rupee redactions on LinkedIn. Your examples, `₹12,34,567.00` and `₹1,50,000`, helped us reproduce [#17](https://github.com/liuguowei4/LocalDoc/issues/17) and verify that the exported PDF covers both amounts from the rupee sign to the last digit.

### 本次改进 · What changed

- **智能打码脱敏 · Smart Redaction**　[@therajchhetri](https://github.com/therajchhetri) 在 [#18](https://github.com/liuguowei4/LocalDoc/pull/18) 中修复了印度数字分组的金额识别。带小数和不带小数的卢比金额都能整笔框选，原有的三位分组仍然有效。<br/>
  Smart Redaction now matches the full rupee amount with Indian digit grouping, with or without decimals. Three-digit grouping still works.
- **多页文字提取 · Multi-page OCR**　[@kritagyagour19](https://github.com/kritagyagour19) 在 [#16](https://github.com/liuguowei4/LocalDoc/pull/16) 中加入了已处理页面的字符总数。扫描中途停止时也能看到已处理页数，编辑文字后总数随之更新。<br/>
  See the current page’s character count and the total across processed pages. The total updates as you edit, and a partial count shows how many pages finished if you stop the scan.
- **便携版常见问题 · Portable edition FAQ**　[@Elsa-is-My-Muse](https://github.com/Elsa-is-My-Muse) 在 [#19](https://github.com/liuguowei4/LocalDoc/pull/19) 中编写了[双语常见问题](./FAQ.md#zh)，介绍如何选对 ZIP、打开 HTML、刷新前保存结果，以及逐页复核 OCR 漏识别的内容。<br/>
  The [English FAQ](./FAQ.md#english) explains which ZIP to download, how to open the HTML file, when to export your work and how to check for missed OCR text.
