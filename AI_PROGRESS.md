## AI 半自动打轴（进度与说明）

本文档记录在 `dev_ai` 分支上为实现 AI 半自动打轴所做的工作、当前进度、已知问题与下一步计划，便于排查与协作。

---

## 目标概述

实现一个半自动的卡拉OK 打轴流程（面向 Aegisub）：

- 从视频/音频提取 16k mono wav（供 Whisper/Faster-Whisper 使用）
- 调用本地 Python（faster-whisper）做识别并产出词级时间戳
- 根据识别结果自动生成 `ev._marks`（以毫秒为单位）
- 调用现有的 `rebuildKs(ev)` 生成 `{\k}` 标签并写回 `ev.fields.Text`

架构原则：

- 不改变 token 系统（token 固定、immutable）
- marks 是唯一的可变数据
- 不改动已稳定的 `rebuildKs` 逻辑，仅生成 marks 并调用它

---

## 已实现（工作项）

- audio 提取：使用 `ffmpeg/ffmpeg.exe`，实现 `src/audio.js::extractAudio`（输出 pcm_s16le, 16k, mono wav）。
- 渲染进程 UI：新增按钮
  - `测试提取音频 (生成 wav)`（`#test-extract`）用于测试 extractAudio
  - `AI 自动打K（当前行）`（`#ai-k`）触发端到端 AI 打轴流程（当前行）
- 主/渲染进程桥接：
  - 在 `src/preload.js` 暴露 `extractAudio`、`transcribeAudio`、`log` 给渲染器
  - 在 `src/main.js` 实现 IPC handlers：`extract-audio`、`transcribe-audio`、`write-log`
- Python 转写脚本：`scripts/transcribe.py`（调用 `faster-whisper`，输出词级 JSON）
- 渲染器实现：`src/renderer.js` 增加端到端逻辑：
  - 调用 `extractAudio`（如需）→ 调用 `transcribeAudio`（主进程调用 Python）→ 把词时间映射到 tokens 并写入 `ev._marks` → 调用 `rebuildKs(ev)` → 更新界面
- 增加调试与用户提示：在 UI 中增加通知区（右下角），以及在主进程写日志到用户数据目录的能力（`fast-karaok.log`）以便在 DevTools 没有输出时排查问题。

修改/新增的主要文件：

- 新增：`scripts/transcribe.py`（Python 脚本，使用 faster-whisper）
- 新增：`AI_PROGRESS.md`（本文件）
- 修改：`src/preload.js`（暴露 IPC）
- 修改：`src/main.js`（实现 extract/transcribe/log IPC）
- 修改：`src/renderer.js`（UI 事件、AI 映射、通知与日志调用）
- 修改：`src/index.html`（新增按钮与通知区域）

---

## 如何本地测试（快速）

1. 启动应用：

```powershell
cd /d k:\fast-karaok
npm run start
```

2. 打开媒体与字幕：
- 点击“打开媒体”载入本地视频/音频文件
- 点击“打开字幕 (.ass)”载入对应的 .ass

3. 测试音频提取：
- 点击“测试提取音频 (生成 wav)”，预期弹出通知并在系统临时目录生成 `*-extract.wav`。

4. 测试 AI 打轴（当前行）：
- 选中右侧字幕列表的一行（单击 token）
- 点击“AI 自动打K（当前行）”
- 成功时会在右下角通知提示“AI 打轴已应用到当前行（请检查并保存）”，并在字幕文本中看到 `{\k...}` 标签

---

## 当前进度与已知问题（需要解决）

已完成：UI 按钮、IPC、音频提取、基础的 Python 转写脚本、词→token 的若干映射策略（1:1、字符对齐、首 N 映射）已实现。

待解决/观察到的问题：

1. AI 点击时曾出现“系统错误提示音但无弹框”的情况（用户反馈）。当前已继续增强：
   - 渲染器通知区（右下）用于显示错误/成功信息
   - 主进程日志写入：`fast-karaok.log`（位于 Electron 的 `app.getPath('userData')` 下，Windows 常在 `%APPDATA%\fast-karaok\fast-karaok.log`）
   - Python 调用不再从 Electron 可执行文件推导路径，而是依次尝试 `py -3`、`python`、`python3`
   - Python stderr / 无效 JSON / ffmpeg 失败都会写入日志并回传到 UI
   请在复现操作后打开该日志文件并贴出内容（或复制其中最近几行），以便定位主进程 / Python 的错误输出。

2. 运行时在渲染器控制台曾报若干 TypeError（与 drag/drop 事件处理相关）。当前已统一通过 `getDroppedFilePath()` 读取拖入文件，并对 `e.dataTransfer` 做 guard。

3. Python 环境与依赖：
   - `scripts/transcribe.py` 依赖 `faster-whisper`（以及可能的 `torch`），在部分环境需要按平台安装合适的 torch 版本。若转写失败，请在终端中尝试：

```powershell
pip install -r requirements.txt
python -c "import faster_whisper; print('ok')"
```

4. 映射精度：当前 AI 打轴会先截取当前字幕行附近的音频片段再转写，并将词时间偏移回全局时间；词→token 映射仍使用较简单的策略（1:1 或基于字符长度对齐），对中/日/英混合或断词不一致的情况可能产生偏差。后续需要改进匹配逻辑并在 UI 中提供人工微调界面。

---

## 下一步计划（优先级）

1. 优化词→token 映射算法（支持更鲁棒的字符/子词对齐、融合空格/标点策略）（优先级：中）
2. 在 UI 上增加“AI 打轴预览与确认”面板，允许用户在保存前调整/接受识别的 marks（优先级：中）
3. 增加单元测试 / 小样例脚本以便 CI 校验（优先级：低）

---

## 联系方式与调试建议

- 若要快速定位问题，请在操作后：
  1. 打开 DevTools（右键 -> Inspect Element 或菜单 View -> Toggle DevTools），查看 Console 的红色错误信息并粘贴。
  2. 在文件资源管理器中打开：
     `%APPDATA%\fast-karaok\fast-karaok.log`（Windows）并粘贴最新日志内容。

- 我可以代为：
  - 进一步增强主进程日志（把 Python stderr 全部记录到 log），
  - 或者把 `transcribe.py` 的错误输出保存到专门的 `.err` 文件以便回传。

---

如果你同意，我接下来会：

1. 请你在本地复现一次“AI 自动打K（当前行）”，然后把 `fast-karaok.log`（用户数据目录）和渲染器 DevTools Console 输出发给我；
2. 我根据日志修复剩余异常并完善错误提示与回退逻辑。

谢谢，已将工作进展记录在上面。如果要我现在继续修复某一项（例如优先修复 TypeError 或完善 Python 调用失败的输出），请直接指定。 
