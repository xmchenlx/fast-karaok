// --- Inline ASS utilities (previously in src/ass.js) ---
function parseASS(content) {
  const lines = content.split(/\r?\n/);
  const meta = [];
  const events = [];
  let inEvents = false;
  let formatKeys = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('[Events]')) {
      inEvents = true;
      continue;
    }
    if (!inEvents) {
      meta.push(raw);
      continue;
    }
    if (line.startsWith('Format:')) {
      formatKeys = line.replace(/^Format:\s*/i, '').split(',').map(s => s.trim());
      continue;
    }
    if (line.startsWith('Dialogue:')) {
      const payload = line.replace(/^Dialogue:\s*/i, '');
      const parts = payload.split(',');
      const fixed = [];
      const k = formatKeys.length;
      for (let i = 0; i < k - 1; i++) fixed.push(parts[i]);
      fixed.push(parts.slice(k - 1).join(','));

      const obj = {};
      for (let i = 0; i < formatKeys.length; i++) {
        obj[formatKeys[i]] = fixed[i] || '';
      }
      events.push({ raw: line, fields: obj });
    } else {
      meta.push(raw);
    }
  }

  return { meta, events, format: formatKeys };
}

function serializeASS(parsed) {
  const out = [];
  out.push(...parsed.meta);
  out.push('[Events]');
  if (parsed.format && parsed.format.length) {
    out.push('Format: ' + parsed.format.join(', '));
  }
  for (const ev of parsed.events) {
    const fields = parsed.format.map(k => ev.fields[k] ?? '');
    out.push('Dialogue: ' + fields.join(','));
  }
  return out.join('\r\n');
}

function msToTimestamp(ms) {
  const total = Math.max(0, ms);
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const cs = Math.floor((total % 1000) / 10);
  return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${String(cs).padStart(2,'0')}`;
}

function timestampToMs(ts) {
	const m = ts.match(/(\d+):(\d+):(\d+)\.(\d+)/)

	if (!m) return 0

	const h = parseInt(m[1], 10)
	const mm = parseInt(m[2], 10)
	const s = parseInt(m[3], 10)

	// ASS 的最后部分是 centisecond（百分秒）
	// 例如：
	// 0:01:23.45
	// = 45 * 10ms
	const cs = parseInt(m[4], 10)

	return h * 3600000 + mm * 60000 + s * 1000 + cs * 10
}

function calculateK(ms) {
  return Math.round(ms / 10);
}
// --- end inline ASS utilities ---

const openMediaBtn = document.getElementById('open-media');
const openAssBtn = document.getElementById('open-ass');
const saveAssBtn = document.getElementById('save-ass');
const splitBySpaceCheckbox = document.getElementById('split-by-space');
const videoEl = document.getElementById('video');
const subtitleList = document.getElementById('subtitle-list');
const playBtn = document.getElementById('play');
const markKBtn = document.getElementById('mark-k');
const currentTimeSpan = document.getElementById('current-time');

let assData = null;
let assFilePath = null;
let currentSubtitleIndex = -1;
let currentTokenIndex = 0;

function formatTime(ms) {
  const s = Math.floor(ms/1000);
  const cs = Math.floor((ms%1000)/10);
  return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}.${String(cs).padStart(2,'0')}`;
}

videoEl.addEventListener('timeupdate', () => {
  currentTimeSpan.textContent = formatTime(Math.floor(videoEl.currentTime*1000));
});

openMediaBtn.addEventListener('click', async () => {
  try {
    const res = await window.electronAPI.openFile({ properties: ['openFile'], filters: [ { name: 'Media', extensions: ['mp4','mkv','mp3','wav','webm'] } ] });
    if (!res || res.canceled) {
      // fallback to browser file input if dialog canceled or not available
      return fallbackFileInputForMedia();
    }
    const p = res.filePaths[0];
    console.log('Selected media path:', p);
    videoEl.src = toFileUrl(p);
    // try to auto-position when media chosen
    ensureInitialCursor();
  } catch (err) {
    console.error('openFile failed, falling back to file input', err);
    return fallbackFileInputForMedia();
  }
});

function toFileUrl(p) {
  if (!p) return p;
  // if already a URL
  if (/^(https?:|file:|blob:)/i.test(p)) return p;
  // Convert Windows backslashes to forward slashes and ensure file:/// prefix
  const normalized = p.replace(/\\/g, '/');
  if (normalized.startsWith('/')) return 'file://' + encodeURI(normalized);
  return 'file:///' + encodeURI(normalized);
}

function fallbackFileInputForMedia() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/*,video/*';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', (e) => {
    const file = input.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    videoEl.src = url;
    // clean up
    setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
    document.body.removeChild(input);
  });
  input.click();
}

// support drag-and-drop for media files onto the video element or the open media button
['dragenter','dragover'].forEach(ev => {
  videoEl.addEventListener(ev, (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  openMediaBtn.addEventListener(ev, (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
});
['dragleave','drop'].forEach(ev => {
  videoEl.addEventListener(ev, (e) => e.preventDefault());
  openMediaBtn.addEventListener(ev, (e) => e.preventDefault());
});

videoEl.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const path = file.path;
  videoEl.src = toFileUrl(path);
});
openMediaBtn.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const path = file.path;
  videoEl.src = toFileUrl(path);
});

openAssBtn.addEventListener('click', async () => {
  try {
    const res = await window.electronAPI.openFile({ properties: ['openFile'], filters: [ { name: 'Subtitles', extensions: ['ass'] } ] });
    if (!res || res.canceled) return;
    const p = res.filePaths[0];
    assFilePath = p;
    console.log('Selected ASS path:', p);
    const content = await window.electronAPI.readFile(p, 'utf8');
    assData = parseASS(content);
    renderSubtitles();
    ensureInitialCursor();
  } catch (err) {
    console.error('Failed to open ASS file', err);
    alert('打开字幕文件失败，请查看开发者工具控制台。');
  }
});

// support drag-and-drop for ass files onto subtitle list or the open ass button
['dragenter','dragover'].forEach(ev => {
  subtitleList.addEventListener(ev, (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  openAssBtn.addEventListener(ev, (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
});
['dragleave','drop'].forEach(ev => {
  subtitleList.addEventListener(ev, (e) => e.preventDefault());
  openAssBtn.addEventListener(ev, (e) => e.preventDefault());
});

subtitleList.addEventListener('drop', async (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const path = file.path;
  if (path.toLowerCase().endsWith('.ass')) {
    try {
      assFilePath = path;
      console.log('Dropped ASS path:', path);
      const content = await window.electronAPI.readFile(path, 'utf8');
      assData = parseASS(content);
      renderSubtitles();
    } catch (err) {
      console.error('Failed to read dropped ASS', err);
      alert('读取拖入的 ASS 失败，请查看控制台');
    }
  }
});
openAssBtn.addEventListener('drop', async (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const path = file.path;
  if (path.toLowerCase().endsWith('.ass')) {
    try {
      assFilePath = path;
      console.log('Dropped ASS path via button:', path);
      const content = await window.electronAPI.readFile(path, 'utf8');
      assData = parseASS(content);
      renderSubtitles();
    } catch (err) {
      console.error('Failed to read dropped ASS', err);
      alert('读取拖入的 ASS 失败，请查看控制台');
    }
  }
});

saveAssBtn.addEventListener('click', async () => {
  if (!assData) return alert('没有打开的字幕');
  const out = serializeASS(assData);
  // If we have original filepath, overwrite it
  if (assFilePath) {
    await window.electronAPI.writeFile(assFilePath, out, 'utf8');
    alert('保存成功：' + assFilePath);
  } else {
    const res = await window.electronAPI.saveFile({ title: '保存 ASS', defaultPath: 'output.ass' });
    if (res.canceled) return;
    await window.electronAPI.writeFile(res.filePath, out, 'utf8');
    alert('保存成功：' + res.filePath);
  }
});
function removeAllKTags(text) {
	return text.replace(/\{\\[kK][fo]?\d+\}/g, '')
}
function splitTokens(text) {
	if (!text)
		return []
if (splitBySpaceCheckbox.checked) {
	return text.trim().split(/\s+/)
}

return Array.from(text.replace(/\s+/g, ''))
}
function getPlainTokens(text) {
	return splitTokens(removeAllKTags(text))
}
subtitleList.addEventListener('click', (e) => {
	const token = e.target.closest('.k-token')

	if (!token) return

	const s = parseInt(token.dataset.sub, 10)
	const t = parseInt(token.dataset.token, 10)

	selectSubtitle(s, t)
})

function renderSubtitles() {
	subtitleList.innerHTML = ''

	assData.events.forEach((ev, idx) => {
		const el = document.createElement('div')
		el.className = 'subtitle-item'

		const meta = document.createElement('div')
		meta.innerHTML = `<strong>${ev.fields.Start} → ${ev.fields.End}</strong>`

		const text = document.createElement('div')
		text.className = 'text'

		const tokens = getPlainTokens(ev.fields.Text)

		text.innerHTML = tokens
			.map((t, i) => {
				return `
					<span
						class="k-token"
						data-sub="${idx}"
						data-token="${i}"
					>
						${t}
					</span>
				`
			})
			.join(splitBySpaceCheckbox.checked ? ' ' : '')

		el.appendChild(meta)
		el.appendChild(text)

		// 点击整行（非 token 区域）
		el.addEventListener('click', (e) => {
			// 如果点击的是 token，不处理
			if (e.target.closest('.k-token')) {
				return
			}

			selectSubtitle(idx, 0)

			const startMs = timestampToMs(ev.fields.Start)

			videoEl.currentTime = Math.max(0, (startMs - 5000) / 1000)
		})

		subtitleList.appendChild(el)
	})


}
 
function rebuildKs(ev) {
  const rawText = removeAllKTags(ev.fields.Text)

  const tokens = getPlainTokens(rawText)

  const startMs = timestampToMs(ev.fields.Start)

  const endMs = timestampToMs(ev.fields.End)

  const starts = ev._marks || []

  const result = []

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]

    // determine start time for this token
    const start = starts[i] != null ? starts[i] : i === 0 ? startMs : null

    if (start == null) {
      // cannot compute K for this token yet
      result.push(token)
      continue
    }

    // determine end time: prefer next token start, else for last token use dialogue end
    const nextStart = starts[i + 1]
    let end = null
    if (nextStart != null) end = nextStart
    else if (i === tokens.length - 1) end = endMs

    if (end == null) {
      // don't have an end yet; leave untagged
      result.push(token)
      continue
    }

    let k = calculateK(Math.max(0, end - start))
    if (k < 1) k = 1
    result.push(`{\\k${k}}${token}`)
  }

  ev.fields.Text = result.join(splitBySpaceCheckbox.checked ? ' ' : '')
}


function selectSubtitle(subIndex, tokenIndex) {
	currentSubtitleIndex = subIndex
	currentTokenIndex = tokenIndex

	document
		.querySelectorAll('.k-token')
		.forEach((el) => el.classList.remove('active'))

	const sel = document.querySelector(
		`.k-token[data-sub="${subIndex}"][data-token="${tokenIndex}"]`,
	)

	if (sel) {
		sel.classList.add('active')
	}
}

playBtn.addEventListener('click', () => {
  if (videoEl.paused) videoEl.play(); else videoEl.pause();
});

markKBtn.addEventListener('click', () => {
	if (!assData || currentSubtitleIndex < 0) {
		return alert('请先选择字幕')
	}

	const ev = assData.events[currentSubtitleIndex]

	const tokens = getPlainTokens(ev.fields.Text)

	if (!tokens.length) return

	ev._marks = ev._marks || []

	const currentMs = Math.floor(videoEl.currentTime * 1000)

	// record start time for the current token
	ev._marks[currentTokenIndex] = currentMs

  // ensure marks array matches token count (truncate or extend as needed)
  ev._marks.length = tokens.length

  rebuildKs(ev)

  console.log('当前 marks:', ev._marks)

  // next token index (attempt to move to next token)
  const nextTokenIndex = currentTokenIndex + 1

  renderSubtitleText(currentSubtitleIndex)

  const autoAdvance = document.getElementById('auto-advance')?.checked

  if (nextTokenIndex < tokens.length) {
    // move to next token within the same line
    selectSubtitle(currentSubtitleIndex, nextTokenIndex)
  } else {
    // reached end of this line
    if (autoAdvance && currentSubtitleIndex + 1 < assData.events.length) {
      const nextIdx = currentSubtitleIndex + 1
      // initialize next line marks[0] to its Dialogue start so first token can be computed
      assData.events[nextIdx]._marks = assData.events[nextIdx]._marks || []
      if (assData.events[nextIdx]._marks[0] == null) assData.events[nextIdx]._marks[0] = timestampToMs(assData.events[nextIdx].fields.Start)
      renderSubtitleText(nextIdx)
      selectSubtitle(nextIdx, 0)
    } else {
      // keep selection at the last token of current line
      selectSubtitle(currentSubtitleIndex, Math.max(0, tokens.length - 1))
    }
  }
})



function findFirstUnmarked() {
	
if (!assData) return null

for (let i = 0; i < assData.events.length; i++) {

	const ev = assData.events[i]

	const raw = ev.fields.Text

	const tokens = raw.match(
		/\{\\k\d+\}[^{}]+|[^{}]+/g
	)

	if (!tokens) continue

	for (let j = 0; j < tokens.length; j++) {

		if (!tokens[j].startsWith('{\\k')) {

			return {
				sub: i,
				token: j,
			}

		}
	}
}

return null
}


function ensureInitialCursor() {
	if (!assData) return

	const first = findFirstUnmarked()

	if (!first) return

	selectSubtitle(first.sub, first.token)

	const ev = assData.events[first.sub]

	const seekMs = timestampToMs(ev.fields.Start)

	videoEl.currentTime = Math.max(0, (seekMs - 5000) / 1000)
}

// seek initial cursor when video metadata loaded (duration etc available)
videoEl.addEventListener('loadedmetadata', () => {
  ensureInitialCursor();
});

function renderSubtitleText(idx) {
	const ev = assData.events[idx]

	const container = subtitleList.children[idx]

	if (!container) return

	const textDiv = container.querySelector('.text')

	const tokens = getPlainTokens(ev.fields.Text)

	textDiv.innerHTML = tokens
		.map((t, i) => {
			return `
      <span
        class="k-token"
        data-sub="${idx}"
        data-token="${i}"
      >
        ${t}
      </span>
    `
		})
		.join(splitBySpaceCheckbox.checked ? ' ' : '')

}

// Expose parse functions to renderer
window.parseASS = parseASS;
window.serializeASS = serializeASS;
window.timestampToMs = timestampToMs;
window.calculateK = calculateK;
