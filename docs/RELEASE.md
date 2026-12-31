# LocalDoc v1.7.0 · PDF 翻转、日语 OCR 与欧元脱敏 / PDF flipping, Japanese OCR & euro redaction

## [下载离线便携版 · Download LocalDoc-Portable.zip](https://github.com/liuguowei4/LocalDoc/releases/download/v1.7.0/LocalDoc-Portable.zip)

解压 ZIP，用新版桌面 Chrome 或 Edge 打开 **`LocalDoc.html`**。无需安装，首次打开即可离线使用。升级前请先导出未保存的结果。更换文件夹后，浏览器可能无法显示旧历史。

Extract the ZIP and open **`LocalDoc.html`** in a recent desktop version of Chrome or Edge. It works offline from the first launch. Save your work before upgrading. Moving the file to another folder may hide previous history.

[SHA-256 校验文件 · Checksum](https://github.com/liuguowei4/LocalDoc/releases/download/v1.7.0/LocalDoc-Portable.zip.sha256) · [中文常见问题](https://github.com/liuguowei4/LocalDoc/blob/v1.7.0/docs/FAQ.md#zh) · [English FAQ](https://github.com/liuguowei4/LocalDoc/blob/v1.7.0/docs/FAQ.md#english) · [反馈 · Issues](https://github.com/liuguowei4/LocalDoc/issues)

## 本次更新

- **纠正左右颠倒的扫描件。** 在「PDF 合并与拆分」中，点缩略图下的「水平翻转」，再点一次即可恢复。直接导出时，链接、批注和表单会留在原位。可将相应页面转为图片，让可见内容一起翻转，但文字将无法复制，链接和表单也会失效。
- **压缩前留意印章。** 维护者为普通压缩和「指定大小」补充了下载前确认。页面转成图片时，仅在打印时显示的印章和批注会丢失。LocalDoc 会列出检测到这类内容或无法核实的页面。需要保留印章时，点「返回」取消整次下载，使用未压缩的原件。
- **离线识别横排日语。** 按 [FAQ](https://github.com/liuguowei4/LocalDoc/blob/v1.7.0/docs/FAQ.md#zh) 单独保存 `tessdata_fast 88169441` 的 `jpn.traineddata` 或其 gzip 副本。在「OCR 文字提取」中打开文件，等首次识别结束或停止后，点「选择日语模型」。模型仅对当前文件生效。关闭或更换文件后恢复内置中英文。界面仍支持简体中文和英文。
- **完整遮盖欧洲格式的金额。** 支持 `1.234,56 €`、`€ 1.234,56` 和 `1 234,56 EUR`。修复多条规则重叠时漏遮后半段数字的问题。扫描件可能漏读数字，`10,12` 这样的列表也可能被当作金额。分享前请逐页复核并手动补框。

## What's new

- **Fix mirrored scans.** In **PDF Merge & Split**, select **Flip horizontally** below a thumbnail. Select it again to undo. Links, comments and form fields stay in their original positions on export. Export a page as an image to flip all visible content together. This removes selectable text and disables links and forms.
- **Check for print-only stamps.** The maintainer added a warning for standard and target-size compression. Converting a page to an image removes print-only stamps and annotations. Before download, LocalDoc lists affected pages and any it could not verify. If you need the stamps, choose **Back** to cancel the entire download and use the uncompressed original.
- **Read horizontal Japanese text offline.** Save the `tessdata_fast 88169441` version of `jpn.traineddata` or its gzip copy separately, as described in the [FAQ](https://github.com/liuguowei4/LocalDoc/blob/v1.7.0/docs/FAQ.md#english). Open a file in **Extract Text (OCR)**, let the first scan finish or stop it, then select **Choose Japanese model**. Closing or replacing the file restores the built-in English and Chinese models. The interface remains available in English and Simplified Chinese.
- **Redact European amounts.** Smart Redaction now covers amounts such as `1.234,56 €`, `€ 1.234,56` and `1 234,56 EUR`, including trailing digits previously missed when rules overlapped. OCR may miss digits, and a list like `10,12` can look like an amount. Review every page and draw any missing masks before sharing.

## 特别感谢 · Special thanks

- **[@nabeelbaghoor](https://github.com/nabeelbaghoor)** · [#20](https://github.com/liuguowei4/LocalDoc/pull/20)　感谢你实现逐页水平翻转，修复两类空白页问题，并让用户在导出前检查翻转页的批注。Thank you for adding per-page flipping, fixing two blank-page cases and making annotation choices visible at export.
- **[@TheCryGirl](https://github.com/TheCryGirl)** · [#21](https://github.com/liuguowei4/LocalDoc/pull/21) · [#23](https://github.com/liuguowei4/LocalDoc/pull/23)　感谢你从离线实验一路做到本地日语模型导入，还为七个工具整理了[日语译稿](https://github.com/liuguowei4/LocalDoc/blob/v1.7.0/docs/i18n/ja.md)。Thank you for turning the offline OCR experiment into an optional Japanese model import and drafting Japanese terminology for all seven tools.
- **[@Claniel](https://github.com/Claniel)** · [#22](https://github.com/liuguowei4/LocalDoc/pull/22)　感谢你补齐欧元金额识别，并为带符号的金额和印度数字分组补上回归测试。Thank you for improving euro redaction and adding tests for overlapping matches in signed amounts and Indian digit groups.
