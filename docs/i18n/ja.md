# 日语界面译稿 · 日本語訳案

按首页卡片顺序列出标题和短说明。中英文保留原文，日语栏供校对。本文不改变界面语言或 OCR 识别范围。

## 首页工具

| 中文 | English | 日本語 | 使用场景 |
| --- | --- | --- | --- |
| 图片与 PDF 对比 | Image & PDF Compare | 画像・PDFの比較 | 对比卡片标题 |
| 逐字对比合同，复核金额、期限和条款 | Review contract changes and export a PDF report | 契約書を一字ずつ比較し、金額・期限・条項の変更を確認 | 对比卡片说明。英文还提到导出报告 |
| PDF 合并与拆分 | PDF Merge & Split | PDFの結合と分割 | 页面整理卡片标题 |
| 编排、旋转或删除页面 | Reorder, rotate or remove pages | ページの並べ替え・回転・削除 | 页面整理卡片说明 |
| 图片与 PDF 互转 | Image & PDF Converter | 画像とPDFの相互変換 | 转换卡片标题 |
| 多图合成 PDF，或将 PDF 逐页转为图片 | Combine images into a PDF or save pages as images | 複数の画像を1つのPDFにまとめるか、PDFの各ページを画像に変換 | 转换卡片说明。保留两个方向 |
| 图片与 PDF 压缩 | Image & PDF Compressor | 画像・PDFの圧縮 | 压缩卡片标题 |
| 按目标大小压缩，支持批量图片和 PDF | Compress photos or PDFs to a size limit | ファイルサイズの上限を指定し、画像やPDFを一括圧縮 | 压缩卡片说明。大小指文件容量 |
| OCR 文字提取 | Extract Text (OCR) | 文字の抽出（OCR） | 文字提取卡片标题 |
| 识别中英文，复制或导出 TXT | Copy text or export a TXT file | 中国語と英語の文字を読み取り、コピーまたはTXT形式で保存 | 文字提取卡片说明。界面译稿不代表支持日语识别 |
| 智能打码脱敏 | Smart Redaction | 機密情報の検出と墨消し | 脱敏卡片标题。检测结果仍需逐页复核 |
| 隐私检查、元数据清理与批量脱敏 | Check metadata and redact one or more files | 機密情報を確認し、メタデータの削除と墨消しを一括処理 | 脱敏卡片说明 |
| 图片与 PDF 水印 | Image & PDF Watermark | 画像・PDFの透かし | 水印卡片标题 |
| 标注用途和有效日期 | Add a purpose and expiry date | 用途と有効期限を透かしで表示 | 水印卡片说明。添加标记后原文仍可见 |

## 常用操作与隐私提示

| 中文 | English | 日本語 | 使用场景 |
| --- | --- | --- | --- |
| 试用示例 | Try sample | サンプルで試す | 工具页加载内置示例 |
| 追加 | Add more | ファイルを追加 | 脱敏页保留当前编辑，继续添加文件 |
| 导出 | Export | エクスポート | 动作词，按钮通常还写明导出对象 |
| 导出合并 PDF | Export merged PDF | 結合したPDFをエクスポート | 合并完成后的导出按钮 |
| 撤销 | Undo | 元に戻す | 撤销上一次编辑 |
| 脱敏并清理 | Redact & clean | 墨消しとメタデータの削除 | 导出时遮盖选定内容并清理元数据 |
| 仅清理元数据 | Metadata only | メタデータのみ削除 | 页面内容仍可见，不应用遮罩 |
| 100% 本地离线处理 | 100% Local & Offline | すべて端末内で処理（オフライン） | 顶栏隐私提示 |
| 文件不离开你的设备 | Files stay on your device | ファイルは端末の外に送信されません | 宽屏下的补充提示 |

原文可对照[首页](../../src/components/Home.tsx)、[工具分组和说明](../../src/components/tools.ts)、[工具名称](../../src/lib/history.ts)及[隐私提示](../../src/components/AppShell.tsx)。
