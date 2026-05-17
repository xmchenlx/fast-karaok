const { parseASS, serializeASS, timestampToMs, msToTimestamp, calculateK } = require('./ass');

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
  const res = await window.electronAPI.openFile({ properties: ['openFile'], filters: [ { name: 'Media', extensions: ['mp4','mkv','mp3','wav','webm'] } ] });
  if (res.canceled) return;
  const p = res.filePaths[0];
  videoEl.src = p;
});

openAssBtn.addEventListener('click', async () => {
  const res = await window.electronAPI.openFile({ properties: ['openFile'], filters: [ { name: 'Subtitles', extensions: ['ass'] } ] });
  if (res.canceled) return;
  const p = res.filePaths[0];
  assFilePath = p;
  const content = await window.electronAPI.readFile(p, 'utf8');
  assData = parseASS(content);
  renderSubtitles();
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

function splitTokens(text) {
  if (!text) return [];
  const cleaned = text.replace(/^{.*?}/, ''); // remove override block at start
  if (splitBySpaceCheckbox.checked) {
    return cleaned.split(/\s+/).filter(Boolean);
  }
  // fallback: per character
  return Array.from(cleaned);
}

function renderSubtitles() {
  subtitleList.innerHTML = '';
  assData.events.forEach((ev, idx) => {
    const el = document.createElement('div');
    el.className = 'subtitle-item';
    const meta = document.createElement('div');
    meta.innerHTML = `<strong>${ev.fields.Start} → ${ev.fields.End}</strong>`;
    const text = document.createElement('div');
    text.className = 'text';
    const tokens = splitTokens(ev.fields.Text);
    text.innerHTML = tokens.map((t,i) => `<span class="k-token" data-sub="${idx}" data-token="${i}">${t}</span>`).join('');
    el.appendChild(meta);
    el.appendChild(text);
    el.addEventListener('click', () => {
      selectSubtitle(idx, 0);
      // move video to start time - 5s (or earliest)
      const startMs = timestampToMs(ev.fields.Start);
      const goto = Math.max(0, (startMs - 5000) / 1000);
      videoEl.currentTime = goto;
    });
    subtitleList.appendChild(el);
  });

  // Attach token click
  document.querySelectorAll('.k-token').forEach(el => {
    el.addEventListener('click', (e) => {
      const s = parseInt(el.dataset.sub,10);
      const t = parseInt(el.dataset.token,10);
      selectSubtitle(s,t);
    });
  });
}

function selectSubtitle(subIndex, tokenIndex) {
  currentSubtitleIndex = subIndex;
  currentTokenIndex = tokenIndex;
  document.querySelectorAll('.k-token').forEach(el => el.classList.remove('active'));
  const sel = document.querySelector(`.k-token[data-sub="${subIndex}"][data-token="${tokenIndex}"]`);
  if (sel) sel.classList.add('active');
}

playBtn.addEventListener('click', () => {
  if (videoEl.paused) videoEl.play(); else videoEl.pause();
});

markKBtn.addEventListener('click', () => {
  if (!assData || currentSubtitleIndex < 0) return alert('请先选择字幕行与词元');
  const ev = assData.events[currentSubtitleIndex];
  const nextTokenIndex = currentTokenIndex + 1;
  // compute K by difference between next token's start time and current token's start time
  // We will approximate: current token start = video currentTime (ms). next token start = either next token time (if exists) else dialogue end.
  const currentMs = Math.floor(videoEl.currentTime * 1000);
  let nextMs = timestampToMs(ev.fields.End);

  // If we have next subtitle in same line (another token), we do not know its start; so we just use current time when user marks next token later.
  // To approximate like Aegisub: when user marks at each token, the K for previous token is next_mark - prev_mark
  // We'll store marks per event
  ev._marks = ev._marks || [];
  ev._marks[currentTokenIndex] = currentMs;

  // If previous token has mark and current token has mark, compute K for previous token
  if (currentTokenIndex > 0 && ev._marks[currentTokenIndex - 1] != null) {
    const prevMark = ev._marks[currentTokenIndex - 1];
    const k = calculateK(currentMs - prevMark);
    applyKToToken(ev, currentTokenIndex - 1, k);
  }

  // If this is not the first token, also try to compute K for token before
  // Advance selection to next token
  const tokens = splitTokens(ev.fields.Text);
  if (nextTokenIndex < tokens.length) {
    selectSubtitle(currentSubtitleIndex, nextTokenIndex);
  } else {
    // end of tokens in this line -> compute K for last token using dialogue End
    if (ev._marks && ev._marks[tokens.length - 1] != null) {
      const lastMark = ev._marks[tokens.length - 1];
      const endMs = timestampToMs(ev.fields.End);
      const k = calculateK(endMs - lastMark);
      applyKToToken(ev, tokens.length - 1, k);
    }
    // move to next subtitle line
    if (currentSubtitleIndex + 1 < assData.events.length) {
      selectSubtitle(currentSubtitleIndex + 1, 0);
      // move video to next start -5s
      const nextStart = timestampToMs(assData.events[currentSubtitleIndex+1].fields.Start);
      videoEl.currentTime = Math.max(0, (nextStart - 5000) / 1000);
    }
  }

  // re-render text of current subtitle
  renderSubtitleText(currentSubtitleIndex);
});

function applyKToToken(ev, tokenIndex, k) {
  const tokens = splitTokens(ev.fields.Text);
  // rebuild Text by inserting {\\kN} before token
  // Remove existing overrides for simplicity
  const raw = ev.fields.Text.replace(/^\{.*?\}/, '');
  const parts = splitTokens(raw);
  parts[tokenIndex] = `{\\k${k}}` + parts[tokenIndex];
  ev.fields.Text = parts.join(splitBySpaceCheckbox.checked ? ' ' : '');
}

function renderSubtitleText(idx) {
  const ev = assData.events[idx];
  const container = subtitleList.children[idx];
  if (!container) return;
  const textDiv = container.querySelector('.text');
  const tokens = splitTokens(ev.fields.Text);
  textDiv.innerHTML = tokens.map((t,i) => `<span class="k-token" data-sub="${idx}" data-token="${i}">${t}</span>`).join('');
  // rebind clicks
  textDiv.querySelectorAll('.k-token').forEach(el => el.addEventListener('click', (e)=>{
    const s = parseInt(el.dataset.sub,10);
    const t = parseInt(el.dataset.token,10);
    selectSubtitle(s,t);
  }));
}

// Expose parse functions to renderer
window.parseASS = parseASS;
window.serializeASS = serializeASS;
window.timestampToMs = timestampToMs;
window.calculateK = calculateK;
