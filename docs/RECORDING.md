# 替换 LocalDoc 演示图

[返回 README](../README.md) · [English](#english)

**只用内置示例录屏。** 启动应用后，在干净的浏览器窗口打开 [智能打码脱敏](http://127.0.0.1:3000/#redact)，点击「试用示例」。录制前隐藏书签、通知和个人下载记录。

1. 用约 12 秒展示五类自动标记、切换马赛克、手动补框、导出 PDF。竖屏录制可放大合同与操作区，保留顶部本地处理徽章。
2. 用导出的 GIF 覆盖 `docs/demo.gif`。若使用静态截图，保存为 `docs/demo.png`，把根目录 README 里的 `./docs/demo.gif` 改成 `./docs/demo.png`。
3. 在 Markdown 预览中确认文字清晰、图片可见。原始录屏放在 `docs/raw/`，该目录已排除在 Git 和源码发布包之外。只提交检查过的公开成片。

**批量隐私检查截图**　在[智能打码脱敏](http://127.0.0.1:3000/#redact)空白工作台点「批量示例」。等 3 份检查完成，标记第一份已复核，跳到付款通知。确保文件列表、元数据标签、金额遮罩及「导出 ZIP」可见。用截图替换 `docs/demo-privacy.png`。

**展示自动布局**　选中付款通知后翻到第 2 页，再移除另外两份示例。录下列表收起、预览加宽的过程，保留当前页和邮箱遮罩入镜。点「适应整页」，展开「导出格式」展示四个选项。

## 自动生成

在仓库根目录安装好依赖和测试浏览器后运行以下命令。最后一步会用 6 张桌面测试截图**覆盖** `docs/demo.gif`，每帧停留 2.1 秒，并更新英文界面、合同对比、批量隐私检查和图片压缩截图。第 5 帧展示将三张示例图的长边限制为 1280 px，单独保存为 `docs/demo-compression.png`。如需保留手工录屏，先备份。

```sh
npm run build
npm run test:e2e
npm run demo
```

## English

Open the portable HTML or [Smart Redaction](http://127.0.0.1:3000/#redact) in a clean browser window. Switch to **English** in the top right, then click **Try sample**. Use only fictional data. Show the detected boxes, switch styles, draw a box and export. Hide notifications and personal file names. The English screenshot in `docs/demo-en.png` uses **Fit page** to show the full sample agreement.

For `docs/demo-privacy.png`, open an empty **Smart Redaction** workspace and choose **Batch sample**. Wait for all three files and mark the first one as reviewed. Select the invoice and capture the file list, metadata tags, redacted amount and **Export ZIP** button.

To show the layout adapting, open page 2 of the invoice and remove the other two samples. Capture the wider preview and the masked email on the same page. Choose **Fit page**, then expand **Export format** to show the four options.

Replace `docs/demo.gif`, or save `docs/demo.png` and update the [README](../README.md) image path. Preview the result before committing. Keep raw captures under `docs/raw/`, excluded from Git and the source ZIP. The commands above regenerate the GIF from six test screenshots and refresh the English, contract comparison, privacy and compression screenshots. Frame five shows three sample images with **Max long edge** set to 1280 px and doubles as `docs/demo-compression.png`. **Back up any custom images first.**
