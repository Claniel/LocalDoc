# LocalDoc v1.6.3 · 卢比金额脱敏与多页 OCR / Rupee redaction & multi-page OCR

## [下载离线便携版 · Download LocalDoc-Portable.zip](https://github.com/liuguowei4/LocalDoc/releases/download/v1.6.3/LocalDoc-Portable.zip)

解压 ZIP，用新版桌面 Chrome 或 Edge 打开 **`LocalDoc.html`**。无需安装或联网。升级前请先导出未保存的结果。换文件夹后，浏览器可能无法显示旧历史。GitHub 的 Source code 压缩包只含源码。

Extract the portable ZIP and open **`LocalDoc.html`** in a recent desktop version of Chrome or Edge. It works offline from the first launch. Save any work in progress before upgrading. Opening the file from a different folder may hide previous history.

[SHA-256 校验文件 · Checksum](https://github.com/liuguowei4/LocalDoc/releases/download/v1.6.3/LocalDoc-Portable.zip.sha256) · [中文常见问题](https://github.com/liuguowei4/LocalDoc/blob/v1.6.3/docs/FAQ.md#zh) · [English FAQ](https://github.com/liuguowei4/LocalDoc/blob/v1.6.3/docs/FAQ.md#english) · [反馈 · Issues](https://github.com/liuguowei4/LocalDoc/issues)

## 特别感谢 · Special thanks

**Yash Parmar**，感谢你在 LinkedIn 上指出印度卢比金额可能只遮住一部分，甚至整笔漏掉。你提供的 `₹12,34,567.00` 和 `₹1,50,000` 帮助我们复现了 [#17](https://github.com/liuguowei4/LocalDoc/issues/17)。我们把两笔金额放进可选中文字的 PDF，重新打开脱敏导出件，确认从 ₹ 到最后一位数字都已遮住。

**Thank you, Yash Parmar**, for reporting incomplete rupee redactions on LinkedIn. Your examples, `₹12,34,567.00` and `₹1,50,000`, helped us reproduce [#17](https://github.com/liuguowei4/LocalDoc/issues/17). We put both in a selectable-text PDF, exported a redacted copy and reopened it to verify that each mask covered everything from the rupee sign to the last digit.

### 欢迎三位新贡献者 · Welcome to our three new contributors

- **[@therajchhetri](https://github.com/therajchhetri)** · [#18](https://github.com/liuguowei4/LocalDoc/pull/18)　感谢你修复卢比金额识别，并为印度分组和三位分组补上回归测试。Thank you for fixing rupee detection and testing both Indian and three-digit grouping.
- **[@kritagyagour19](https://github.com/kritagyagour19)** · [#16](https://github.com/liuguowei4/LocalDoc/pull/16)　感谢你让用户在扫描和校对时都能看到字符合计。Thank you for making character totals update as pages finish scanning and users edit the text.
- **[@Elsa-is-My-Muse](https://github.com/Elsa-is-My-Muse)** · [#19](https://github.com/liuguowei4/LocalDoc/pull/19)　感谢你编写双语便携版常见问题，并把指南放进源码包。Thank you for writing the bilingual FAQ and including it in the source ZIP.

## 本次更新

- **智能打码脱敏**　修复印度数字分组的金额被截断或漏检的问题。有无小数均可识别，`USD 1,234,567.00` 等原有格式仍然适用。扫描件的 OCR 可能漏读符号或数字，请逐页复核，手动补框后再分享。
- **多页 OCR 文字提取**　同时查看本页和已处理页面的字符数。扫描中或中途停止时会标明已处理页数。编辑后立即重算，翻页不会重复计数，导出 TXT 时添加的分页空行不计入合计。
- **便携版常见问题**　[中文指南](https://github.com/liuguowei4/LocalDoc/blob/v1.6.3/docs/FAQ.md#zh)介绍如何选对 ZIP、用浏览器打开 HTML、刷新前保存结果，以及复核 OCR 漏识别的内容。

## What's new

- **Smart Redaction** now matches rupee amounts with Indian digit grouping, with or without decimals. Existing formats such as `USD 1,234,567.00` still work. OCR can miss symbols or digits on scans. Review every page and draw any missing masks before sharing.
- **Multi-page OCR** shows the current page’s character count and a running total across processed pages. While scanning or after stopping, you can see how many pages contributed. Edits update the total, changing pages never counts them twice, and blank lines added for TXT export are excluded.
- **Portable edition FAQ** covers choosing the ZIP, opening the HTML file in a browser, saving work before reloading and checking missed text. [Read the English guide](https://github.com/liuguowei4/LocalDoc/blob/v1.6.3/docs/FAQ.md#english).
