# Fast Karaoke - Aegisub 打K 工具 (Electron)

这是一个最小原型的 Electron 应用，用于演示基于 Aegisub 的卡拉OK 打K 功能：

- 打开媒体（视频/音频）并播放
- 打开 .ass 字幕文件并显示 Dialogue 行
- 以空格分词（可切换），用户可以逐个词元点击“打K”以记录时间并生成 {\kN}
- 保存回原始 .ass 文件或导出新文件

快速开始（Windows PowerShell）:

1. 安装依赖:

```powershell
npm install
```

2. 启动应用:

```powershell
npm run start
```

限制与说明:

- 当前是最小可运行原型，波形显示与更精细的打K体验（按键绑定、时间微调、自动差值）还未实现。
- ASS 解析器是轻量实现，仅解析 [Events] 中的 Format/Dialogue 行并序列化回去，可能不保留注释或其他行顺序的精确性。

下一步建议:

- 增加波形显示（如 wavesurfer.js）以便精确定位
- 增加更准确的时间标记（支持回退与微调）
- 添加导出不同类型的 K 标签（\k, \kf, \ko）
