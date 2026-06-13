import {
	removeAllKTags,
	splitTokens,
	getPlainTokens,
	rebuildKs,
	calculateK,
	timestampToMs,
} from './k-timing.js'

function parseASS(content) {
	const lines = content.split(/\r?\n/)
	const meta = []
	const events = []
	let inEvents = false
	let formatKeys = []

	for (const raw of lines) {
		const line = raw.trim()
		if (line.startsWith('[Events]')) {
			inEvents = true
			continue
		}
		if (!inEvents) {
			meta.push(raw)
			continue
		}
		if (line.startsWith('Format:')) {
			formatKeys = line.replace(/^Format:\s*/i, '').split(',').map((s) => s.trim())
			continue
		}
		if (line.startsWith('Dialogue:')) {
			const payload = line.replace(/^Dialogue:\s*/i, '')
			const parts = payload.split(',')
			const fixed = []
			for (let i = 0; i < formatKeys.length - 1; i++) fixed.push(parts[i])
			fixed.push(parts.slice(formatKeys.length - 1).join(','))

			const fields = {}
			for (let i = 0; i < formatKeys.length; i++) fields[formatKeys[i]] = fixed[i] || ''
			events.push({ raw: line, fields })
		} else {
			meta.push(raw)
		}
	}

	return { meta, events, format: formatKeys }
}

function serializeASS(parsed) {
	const out = []
	out.push(...parsed.meta)
	out.push('[Events]')
	if (parsed.format && parsed.format.length) out.push('Format: ' + parsed.format.join(', '))
	for (const ev of parsed.events) {
		out.push('Dialogue: ' + parsed.format.map((key) => ev.fields[key] ?? '').join(','))
	}
	return out.join('\r\n')
}

const openMediaBtn = document.getElementById('open-media')
const openAssBtn = document.getElementById('open-ass')
const saveAssBtn = document.getElementById('save-ass')
const saveCopyCheckbox = document.getElementById('save-copy')
const splitBySpaceCheckbox = document.getElementById('split-by-space')
const autoAdvanceCheckbox = document.getElementById('auto-advance')
const videoEl = document.getElementById('video')
const subtitleList = document.getElementById('subtitle-list')
const playBtn = document.getElementById('play')
const markKBtn = document.getElementById('mark-k')
const testExtractBtn = document.getElementById('test-extract')
const aiKBtn = document.getElementById('ai-k')
const currentTimeSpan = document.getElementById('current-time')
const appNotify = document.getElementById('app-notify')

let assData = null
let assFilePath = null
let currentSubtitleIndex = -1
let currentTokenIndex = 0

function notify(message, ms = 5000) {
	if (!appNotify) {
		alert(message)
		return
	}
	appNotify.textContent = message
	appNotify.style.display = 'block'
	clearTimeout(notify.timer)
	notify.timer = setTimeout(() => {
		appNotify.style.display = 'none'
	}, ms)
}

function escapeHtml(value) {
	return String(value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function formatTime(ms) {
	const s = Math.floor(ms / 1000)
	const cs = Math.floor((ms % 1000) / 10)
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

function getSplitBySpace() {
	return Boolean(splitBySpaceCheckbox && splitBySpaceCheckbox.checked)
}

function shouldSaveCopy() {
	return !saveCopyCheckbox || saveCopyCheckbox.checked
}

function getKDurations(text) {
	return Array.from(String(text || '').matchAll(/\{\\[kK][fo]?(\d+)\}/g), (match) => parseInt(match[1], 10))
		.filter(Number.isFinite)
}

function normalizeTimingText(text) {
	return String(text || '').toLowerCase().replace(/[，。！？、,.!?'"“”‘’\s]/g, '')
}

function initializeEventTiming(ev) {
	ev._tokens = getPlainTokens(ev.fields.Text, getSplitBySpace())
	ev._marks = []

	const durations = getKDurations(ev.fields.Text)
	let cursor = timestampToMs(ev.fields.Start)
	for (let i = 0; i < Math.min(ev._tokens.length, durations.length); i++) {
		ev._marks[i] = cursor
		cursor += durations[i] * 10
	}
}

function initializeAssTiming(parsed) {
	parsed.events.forEach(initializeEventTiming)
}

function toFileUrl(filePath) {
	if (!filePath) return filePath
	if (/^(https?:|file:|blob:)/i.test(filePath)) return filePath
	const normalized = filePath.replace(/\\/g, '/')
	return normalized.startsWith('/') ? 'file://' + encodeURI(normalized) : 'file:///' + encodeURI(normalized)
}

function getMediaPath() {
	const src = videoEl.src || ''
	if (src.startsWith('file:///')) return decodeURI(src.replace('file:///', ''))
	if (src.startsWith('file://')) return decodeURI(src.replace('file://', ''))
	return ''
}

function getDroppedFilePath(event) {
	const files = event && event.dataTransfer && event.dataTransfer.files
	return files && files.length ? files[0].path || '' : ''
}

function getTokenKValue(ev, tokenIndex) {
	const tokens = ev._tokens || []
	const starts = ev._marks || []
	const lineStartMs = timestampToMs(ev.fields.Start)
	const lineEndMs = timestampToMs(ev.fields.End)
	const start = starts[tokenIndex] != null ? starts[tokenIndex] : tokenIndex === 0 ? lineStartMs : null
	const end = starts[tokenIndex + 1] != null
		? starts[tokenIndex + 1]
		: tokenIndex === tokens.length - 1
			? lineEndMs
			: null
	if (start == null || end == null) return null
	return Math.max(1, calculateK(Math.max(0, end - start)))
}

function renderTokenHtml(ev, subIndex) {
	return (ev._tokens || []).map((token, tokenIndex) => {
		const kValue = getTokenKValue(ev, tokenIndex)
		const markedClass = kValue == null ? '' : ' marked'
		const badge = kValue == null ? '' : `<span class="k-value">k${kValue}</span>`
		return `
			<span class="k-token${markedClass}" data-sub="${subIndex}" data-token="${tokenIndex}">
				${badge}${escapeHtml(token)}
			</span>
		`
	}).join(getSplitBySpace() ? ' ' : '')
}

function renderSubtitles() {
	if (!assData) return
	subtitleList.innerHTML = ''

	assData.events.forEach((ev, index) => {
		if (!ev._tokens) initializeEventTiming(ev)

		const item = document.createElement('div')
		item.className = 'subtitle-item'

		const meta = document.createElement('div')
		meta.className = 'meta'
		meta.innerHTML = `<strong>${escapeHtml(ev.fields.Start)} -> ${escapeHtml(ev.fields.End)}</strong>`

		const text = document.createElement('div')
		text.className = 'text'
		text.innerHTML = renderTokenHtml(ev, index)

		const assText = document.createElement('div')
		assText.className = 'ass-text'
		assText.textContent = ev.fields.Text

		item.appendChild(meta)
		item.appendChild(text)
		item.appendChild(assText)
		item.addEventListener('click', (event) => {
			if (event.target.closest('.k-token')) return
			selectSubtitle(index, 0)
			videoEl.currentTime = Math.max(0, (timestampToMs(ev.fields.Start) - 5000) / 1000)
		})

		subtitleList.appendChild(item)
	})
}

function renderSubtitleText(index) {
	const item = subtitleList.children[index]
	const ev = assData && assData.events[index]
	if (!item || !ev) return
	const text = item.querySelector('.text')
	const assText = item.querySelector('.ass-text')
	if (text) text.innerHTML = renderTokenHtml(ev, index)
	if (assText) assText.textContent = ev.fields.Text
}

function selectSubtitle(subIndex, tokenIndex) {
	currentSubtitleIndex = subIndex
	currentTokenIndex = tokenIndex
	document.querySelectorAll('.k-token').forEach((el) => el.classList.remove('active'))
	const selected = document.querySelector(`.k-token[data-sub="${subIndex}"][data-token="${tokenIndex}"]`)
	if (selected) selected.classList.add('active')
	const item = subtitleList.children[subIndex]
	if (item) item.scrollIntoView({ block: 'nearest' })
}

function findFirstUnmarked() {
	if (!assData) return null
	for (let i = 0; i < assData.events.length; i++) {
		const ev = assData.events[i]
		const tokens = ev._tokens || []
		const marks = ev._marks || []
		for (let j = 0; j < tokens.length; j++) {
			if (marks[j] == null) return { sub: i, token: j }
		}
	}
	return null
}

function ensureInitialCursor() {
	const first = findFirstUnmarked()
	if (!first) return
	selectSubtitle(first.sub, first.token)
	const ev = assData.events[first.sub]
	videoEl.currentTime = Math.max(0, (timestampToMs(ev.fields.Start) - 5000) / 1000)
}

function normalizeMarks(marks, lineStartMs, lineEndMs) {
	const normalized = marks.map((mark) => Math.max(lineStartMs, Math.min(lineEndMs, mark)))
	if (normalized.length) normalized[0] = lineStartMs
	for (let i = 1; i < normalized.length; i++) {
		if (normalized[i] <= normalized[i - 1]) normalized[i] = Math.min(lineEndMs, normalized[i - 1] + 10)
	}
	return normalized
}

function buildEvenMarks(tokenCount, lineStartMs, lineEndMs) {
	if (tokenCount <= 0) return []
	if (tokenCount === 1) return [lineStartMs]

	const duration = Math.max(10, lineEndMs - lineStartMs)
	const step = duration / tokenCount
	const marks = []
	for (let i = 0; i < tokenCount; i++) marks.push(Math.round(lineStartMs + step * i))
	return normalizeMarks(marks, lineStartMs, lineEndMs)
}

function buildAiMarks(tokens, wordMs, lineStartMs, lineEndMs) {
	if (!tokens.length) return []
	if (!wordMs.length) return buildEvenMarks(tokens.length, lineStartMs, lineEndMs)

	if (tokens.length === wordMs.length) {
		return normalizeMarks(wordMs.map((word) => word.start), lineStartMs, lineEndMs)
	}

	const tokenTexts = tokens.map(normalizeTimingText)
	const wordTexts = wordMs.map((word) => normalizeTimingText(word.word))
	const tokenConcat = tokenTexts.join('')
	const wordConcat = wordTexts.join('')

	if (tokenConcat && wordConcat && Math.abs(tokenConcat.length - wordConcat.length) <= Math.max(2, Math.ceil(tokenConcat.length * 0.25))) {
		const wordStarts = []
		const wordEnds = []
		let offset = 0
		for (let i = 0; i < wordTexts.length; i++) {
			wordStarts.push(offset)
			offset += Math.max(1, wordTexts[i].length)
			wordEnds.push(offset)
		}

		offset = 0
		const marks = tokenTexts.map((token) => {
			const tokenStart = offset
			const tokenLength = Math.max(1, token.length)
			const tokenMid = tokenStart + tokenLength / 2
			let wordIndex = 0
			for (let i = 0; i < wordStarts.length; i++) {
				if (wordStarts[i] <= tokenMid && tokenMid <= wordEnds[i]) {
					wordIndex = i
					break
				}
				if (wordStarts[i] <= tokenMid) wordIndex = i
			}
			const wordTextLength = Math.max(1, wordTexts[wordIndex].length)
			const ratio = Math.max(0, Math.min(1, (tokenStart - wordStarts[wordIndex]) / wordTextLength))
			offset += tokenLength
			return Math.round(wordMs[wordIndex].start + (wordMs[wordIndex].end - wordMs[wordIndex].start) * ratio)
		})
		return normalizeMarks(marks, lineStartMs, lineEndMs)
	}

	const marks = tokens.map((_, tokenIndex) => {
		const wordIndex = Math.min(wordMs.length - 1, Math.floor((tokenIndex * wordMs.length) / tokens.length))
		return wordMs[wordIndex].start
	})
	return normalizeMarks(marks, lineStartMs, lineEndMs)
}

async function runAiForAllLines() {
	if (!assData || !assData.events.length) return notify('请先打开 ASS 字幕文件', 5000)
	const src = getMediaPath()
	if (!src) return notify('请先打开媒体文件（视频或音频）', 5000)

	aiKBtn.disabled = true
	aiKBtn.textContent = 'AI 自动打K中...'

	let successCount = 0
	let failedCount = 0
	let skippedCount = 0
	let firstSuccessIndex = -1
	const failedMessages = []

	try {
		for (let index = 0; index < assData.events.length; index++) {
			const ev = assData.events[index]
			const tokens = ev._tokens || (ev._tokens = getPlainTokens(ev.fields.Text, getSplitBySpace()))
			const lineStartMs = timestampToMs(ev.fields.Start)
			const lineEndMs = timestampToMs(ev.fields.End)

			if (!tokens.length || lineEndMs <= lineStartMs) {
				skippedCount++
				continue
			}

			notify(`AI 自动打K中：${index + 1}/${assData.events.length}`, 3000)
			const res = await window.electronAPI.transcribeAudio(src, {
				startMs: Math.max(0, lineStartMs - 250),
				endMs: lineEndMs + 250,
			})

			if (!res || !res.ok) {
				failedCount++
				failedMessages.push(`第 ${index + 1} 行：${res && res.error ? res.error : '未收到转写结果'}`)
				continue
			}

			const wordMs = (res.words || [])
				.map((word) => ({
					word: String(word.word || '').trim(),
					start: Math.round(Number(word.start || 0) * 1000),
					end: Math.round(Number(word.end || 0) * 1000),
				}))
				.filter((word) => word.word && word.end >= lineStartMs - 300 && word.start <= lineEndMs + 300)

			const marks = buildAiMarks(tokens, wordMs, lineStartMs, lineEndMs)
			if (marks.length !== tokens.length) {
				failedCount++
				failedMessages.push(`第 ${index + 1} 行：时间点数量与词元数量不匹配`)
				continue
			}

			ev._marks = marks
			rebuildKs(ev, getSplitBySpace())
			successCount++
			if (!wordMs.length) failedMessages.push(`第 ${index + 1} 行：未识别到词，已按行时长均匀补齐`)
			if (firstSuccessIndex < 0) firstSuccessIndex = index
			try { window.electronAPI.log('ai-k-all applied line=' + index + ' marks=' + JSON.stringify(marks)) } catch (e) {}
		}

		renderSubtitles()
		if (firstSuccessIndex >= 0) selectSubtitle(firstSuccessIndex, 0)
		const summary = `AI 自动打K完成：成功 ${successCount} 行，失败 ${failedCount} 行，跳过 ${skippedCount} 行`
		notify(summary, 10000)
		if (failedMessages.length) {
			console.warn('AI 自动打K失败明细：', failedMessages)
			try { window.electronAPI.log('ai-k-all failed details: ' + failedMessages.slice(0, 30).join('\n')) } catch (e) {}
		}
		alert(summary)
	} finally {
		aiKBtn.disabled = false
		aiKBtn.textContent = 'AI 自动打K（所有行）'
	}
}

async function saveSubtitles() {
	if (!assData) {
		notify('没有打开的字幕', 8000)
		return
	}
	if (!assFilePath) {
		notify('请先打开一个 ASS 字幕文件，再保存到同目录', 8000)
		return
	}
	if (!window.electronAPI.saveAssContent) {
		notify('保存接口未加载，请完全关闭应用后重新 npm run start', 10000)
		return
	}

	try {
		const res = await window.electronAPI.saveAssContent({
			originalPath: assFilePath,
			data: serializeASS(assData),
			saveCopy: shouldSaveCopy(),
		})
		if (!res || !res.ok) {
			const message = res && res.error ? res.error : '未知错误'
			notify('保存失败：' + message, 10000)
			return
		}
		const message = res.copy ? '副本保存成功：' : '保存成功：'
		notify(message + res.path, 10000)
	} catch (err) {
		const message = err && err.message ? err.message : String(err)
		notify('保存异常：' + message, 10000)
	}
}

videoEl.addEventListener('timeupdate', () => {
	currentTimeSpan.textContent = formatTime(Math.floor(videoEl.currentTime * 1000))
})

videoEl.addEventListener('loadedmetadata', ensureInitialCursor)

openMediaBtn.addEventListener('click', async () => {
	const res = await window.electronAPI.openFile({
		properties: ['openFile'],
		filters: [{ name: 'Media', extensions: ['mp4', 'mkv', 'mp3', 'wav', 'webm'] }],
	})
	if (!res || res.canceled) return
	videoEl.src = toFileUrl(res.filePaths[0])
	ensureInitialCursor()
})

for (const eventName of ['dragenter', 'dragover']) {
	videoEl.addEventListener(eventName, (event) => {
		event.preventDefault()
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
	})
	openMediaBtn.addEventListener(eventName, (event) => {
		event.preventDefault()
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
	})
}

for (const eventName of ['dragleave', 'drop']) {
	videoEl.addEventListener(eventName, (event) => event.preventDefault())
	openMediaBtn.addEventListener(eventName, (event) => event.preventDefault())
}

videoEl.addEventListener('drop', (event) => {
	const filePath = getDroppedFilePath(event)
	if (filePath) videoEl.src = toFileUrl(filePath)
})

openMediaBtn.addEventListener('drop', (event) => {
	const filePath = getDroppedFilePath(event)
	if (filePath) videoEl.src = toFileUrl(filePath)
})

openAssBtn.addEventListener('click', async () => {
	const res = await window.electronAPI.openFile({
		properties: ['openFile'],
		filters: [{ name: 'Subtitles', extensions: ['ass'] }],
	})
	if (!res || res.canceled) return
	assFilePath = res.filePaths[0]
	const content = await window.electronAPI.readFile(assFilePath, 'utf8')
	assData = parseASS(content)
	initializeAssTiming(assData)
	renderSubtitles()
	ensureInitialCursor()
})

for (const target of [subtitleList, openAssBtn]) {
	for (const eventName of ['dragenter', 'dragover']) {
		target.addEventListener(eventName, (event) => {
			event.preventDefault()
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
		})
	}
	target.addEventListener('drop', async (event) => {
		event.preventDefault()
		const filePath = getDroppedFilePath(event)
		if (!filePath || !filePath.toLowerCase().endsWith('.ass')) return
		assFilePath = filePath
		const content = await window.electronAPI.readFile(assFilePath, 'utf8')
		assData = parseASS(content)
		initializeAssTiming(assData)
		renderSubtitles()
		ensureInitialCursor()
	})
}

saveAssBtn.addEventListener('click', saveSubtitles)
aiKBtn.addEventListener('click', runAiForAllLines)

testExtractBtn && testExtractBtn.addEventListener('click', async () => {
	const src = getMediaPath()
	if (!src) return notify('请先打开媒体文件（视频或音频）', 5000)
	const res = await window.electronAPI.extractAudio(src)
	if (res && res.ok) notify('已生成 wav: ' + res.path, 8000)
	else notify('提取失败：' + (res && res.error ? res.error : '未知错误'), 8000)
})

playBtn.addEventListener('click', () => {
	if (videoEl.paused) videoEl.play()
	else videoEl.pause()
})

markKBtn.addEventListener('click', () => {
	if (!assData || currentSubtitleIndex < 0) return notify('请先选择字幕', 5000)
	const ev = assData.events[currentSubtitleIndex]
	const tokens = ev._tokens || (ev._tokens = getPlainTokens(ev.fields.Text, getSplitBySpace()))
	if (!tokens.length) return

	ev._marks = ev._marks || []
	const startMs = timestampToMs(ev.fields.Start)
	const currentMs = Math.floor(videoEl.currentTime * 1000)
	const fixedCurrentMs = currentTokenIndex === 0 ? currentMs + 120 : currentMs
	ev._marks[currentTokenIndex] = fixedCurrentMs
	ev._marks.length = currentTokenIndex + 1
	rebuildKs(ev, getSplitBySpace())
	renderSubtitleText(currentSubtitleIndex)

	const nextTokenIndex = currentTokenIndex < tokens.length - 1 ? currentTokenIndex + 1 : currentTokenIndex
	if (
		currentTokenIndex >= tokens.length - 1 &&
		autoAdvanceCheckbox &&
		autoAdvanceCheckbox.checked &&
		currentSubtitleIndex < assData.events.length - 1
	) {
		const nextSubIndex = currentSubtitleIndex + 1
		selectSubtitle(nextSubIndex, 0)
		videoEl.currentTime = Math.max(0, (timestampToMs(assData.events[nextSubIndex].fields.Start) - 5000) / 1000)
	} else {
		selectSubtitle(currentSubtitleIndex, nextTokenIndex)
	}
})

subtitleList.addEventListener('click', (event) => {
	const token = event.target.closest('.k-token')
	if (!token) return
	selectSubtitle(parseInt(token.dataset.sub, 10), parseInt(token.dataset.token, 10))
})

window.parseASS = parseASS
window.serializeASS = serializeASS
window.removeAllKTags = removeAllKTags
window.splitTokens = splitTokens
window.getPlainTokens = getPlainTokens
window.rebuildKs = rebuildKs
window.timestampToMs = timestampToMs
window.calculateK = calculateK
