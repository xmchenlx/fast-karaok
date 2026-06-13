# 项目背景

这是一个 Electron + 原生 renderer.js 的 ASS 卡拉 OK 打轴工具。

当前已经实现：

* 打开视频/音频
* 打开 ASS 字幕
* 自动拆分 token
* 手动按 K 打轴
* 自动生成 ASS `{\k}` 标签
* 自动保存 ASS

当前目标：

# 开始实现 AI 半自动打轴（Whisper / Faster-Whisper）

即：

```text
视频/音频
→ 提取 wav
→ Whisper 识别
→ 获取词级时间戳
→ 自动生成 ev._marks
→ rebuildKs()
→ 输出 ASS karaoke
```

---

# 当前项目结构（重要）

当前系统核心已经稳定：

```text
tokens（固定）
+
marks（变化）
+
rebuildKs（生成 ASS）
```

当前已经完成：

## token 缓存机制

每行字幕：

```js
ev._tokens
```

固定保存 token。

禁止再从：

```js
ev.fields.Text
```

反推 token。

因为之前已经出现：

* token 丢失
* NaN
* 最后一个词空白
* rebuild 后错位

等问题。

---

# 当前数据结构

每个 ASS Dialogue event：

```js
{
  fields: {
    Start,
    End,
    Text
  },

  _tokens: [],
  _marks: []
}
```

---

# 当前核心逻辑

## applyMark

```js
function applyMark(ev, tokenIndex, currentMs) {
	ev._marks = ev._marks || []

	ev._marks[tokenIndex] = currentMs

	ev._marks.length = tokenIndex + 1

	rebuildKs(ev)
}
```

---

## rebuildKs

负责：

```text
_tokens
+
_marks
↓
生成 {\k}
↓
写回 ev.fields.Text
```

当前 rebuildKs 已稳定。

不要大改。

---

# 当前 renderer.js 状态

已经实现：

* renderSubtitles
* renderSubtitleText
* selectSubtitle
* 手动 K 打轴
* ASS 读写

目前手动 K 功能已经正确。

---

# 当前 AI 分支目标

接下来要实现：

# 第一步

ffmpeg 音频提取。

当前准备：

```text
项目/
├─ ffmpeg/
│  └─ ffmpeg.exe
├─ src/
│  └─ audio.js
```

audio.js 使用：

```js
execFile(ffmpeg.exe)
```

提取：

```text
16k mono wav
```

因为 Whisper 最稳定输入是：

```text
pcm_s16le
16000hz
mono
wav
```

---

# 当前 extractAudio 代码

```js
const path = require('path')

const { execFile } = require('child_process')

const ffmpegPath = path.join(
	__dirname,
	'../ffmpeg/ffmpeg.exe',
)

function extractAudio(inputPath, outputPath) {
	return new Promise((resolve, reject) => {
		const args = [
			'-y',

			'-i',
			inputPath,

			'-vn',

			'-acodec',
			'pcm_s16le',

			'-ar',
			'16000',

			'-ac',
			'1',

			outputPath,
		]

		execFile(
			ffmpegPath,
			args,
			(error, stdout, stderr) => {
				if (error) {
					console.error(stderr)

					reject(error)

					return
				}

				resolve(outputPath)
			},
		)
	})
}

module.exports = {
	extractAudio,
}
```

---

# 当前需要继续做的事情

## 1. 测试 extractAudio()

目标：

```js
testExtractAudio()
```

生成：

```text
test.wav
```

---

## 2. 接入 Faster-Whisper

目标：

输出：

```json
[
  {
    "word": "do",
    "start": 12.31,
    "end": 12.56
  }
]
```

---

## 3. 自动生成 marks

例如：

```js
ev._marks = [
  12310,
  12560,
  12880
]
```

然后：

```js
rebuildKs(ev)
```

自动生成：

```ass
{\k25}do {\k23}n ...
```

---

# 技术要求

* 不要破坏现有 rebuildKs
* 不要重新设计 token 系统
* token 已经 immutable（固定）
* marks 是唯一变化数据
* AI 只负责生成 marks

---

# 当前技术栈

* Electron
* renderer.js（非 Vue）
* Node.js
* ASS 字幕
* ffmpeg
* 后续：Faster-Whisper

---

# 注意事项（非常重要）

之前已经踩过：

* token 与 rebuild 双向解析导致错位
* 最后一个 token 丢失
* NaN
* currentTokenIndex 错误
* markIndex 错位
* rebuild 后 token 数变化

现在系统已经稳定。

请保持：

```text
tokens 固定
marks 变化
rebuildKs 输出
```

这个架构不要改。
