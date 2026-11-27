# 昼夜双生猫咪资源来源

- 黑猫 Hijiki、白猫 Tororo：Live2D Inc. 官方原版角色；不是 MIT 模型。
- 角色授权：[Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html)（核验时为 1.6，2025-02-03）以及 [Cubism Sample Data Terms](https://www.live2d.com/en/learn/sample/model-terms/)。Tororo & Hijiki 明确列于 Live2D Original Characters。个人/小规模使用范围及禁止事项以官方条款为准。
- 官方模型页：https://www.live2d.com/en/learn/sample/tororo-hijiki/
- 官方 ZIP：https://cubism.live2d.com/sample-data/bin/tororo_hijiki/tororo_hijiki_ja.zip
- 两张 `texture.webp` 直接来自官方 ZIP 中的原生黑白贴图，采用 WebP lossless + exact 编码；解码后的 RGBA 像素逐字节一致，均为 2048×2048。不使用 CSS invert、重绘或重新生成皮肤。
- `shared/cat.moc`、`*.mtn`、`cat.pose.json` 复用原有 Hijiki 的 Cubism 2 运行资源；版本固定于原先同一资源库 hacxy/l2d-models 的提交 `09e0df14ac8e7b29d170a57f4ce939f68d66197b`：https://github.com/hacxy/l2d-models/tree/09e0df14ac8e7b29d170a57f4ce939f68d66197b/models/cat-black 。核对黑白旧模型、姿态和所有动作内容完全一致后共用一份，不引入第二套骨架。该镜像的说明不是授权依据；授权来自 Live2D 官方角色条款。
- 官方 ZIP ReadMe 明确说明这些模型由 Cubism 2.1 数据转换；本地实际测试发现当前内置 Cubism 6 加载该 `.moc3` 报错，因此保留已经使用的 Cubism 2 骨架，搭配同一角色的官方纹理。模型自身带眼睛、尾巴和身体参数，包含9.73秒待机和8个动作，无独立表情文件、无命名点击区域。
- `hijiki/model.json`、`tororo/model.json`：本站路径配置，只引用共享骨架、姿态、动作及各自贴图。
- 组件沿用 l2d-widget 0.1.2（Copyright (c) 2026 Hacxy，MIT），附同目录 MIT 文本。内置 Live2D Cubism SDK/Core 有独立许可： https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html 、https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html 。原组件/SDK未作修改，不能以组件 MIT 替代模型或 SDK 的许可。
- 不包含编辑源文件、音频、额外人物模型或官方不兼容的 `.moc3`。本资源目录仅用于本站中的衍生互动展示，不作为独立素材下载站。

版权声明（同时在互动菜单的“模型版权”入口提供）：

This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.
