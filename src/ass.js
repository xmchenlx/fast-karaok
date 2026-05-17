// Minimal ASS parser and serializer tailored for Dialogue lines and karaoke tags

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
      // parse format keys
      formatKeys = line.replace(/^Format:\s*/i, '').split(',').map(s => s.trim());
      continue;
    }
    if (line.startsWith('Dialogue:')) {
      // Dialogue: Marked,Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
      const payload = line.replace(/^Dialogue:\s*/i, '');
      // Split first N fields by comma according to formatKeys, last field is Text which may contain commas
      const parts = payload.split(',');
      // Reconstruct based on formatKeys count
      const fixed = [];
      const k = formatKeys.length;
      for (let i = 0; i < k - 1; i++) fixed.push(parts[i]);
      // remainder is Text
      fixed.push(parts.slice(k - 1).join(','));

      const obj = {};
      for (let i = 0; i < formatKeys.length; i++) {
        obj[formatKeys[i]] = fixed[i] || '';
      }
      events.push({ raw: line, fields: obj });
    } else {
      // other event lines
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
  // format H:MM:SS.CS or H:MM:SS.CC
  const m = ts.match(/(\d+):(\d+):(\d+)\.(\d+)/);
  if (!m) return 0;
  const h = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const s = parseInt(m[3], 10);
  const cs = parseInt(m[4].padEnd(3,'0').slice(0,3), 10); // cs maybe centiseconds or milliseconds
  // m[4] might be centiseconds (2 digits) or milliseconds (3 digits). We'll treat as centiseconds if length<=2
  let ms = 0;
  if (m[4].length <= 2) {
    ms = cs * 10;
  } else {
    ms = cs;
  }
  return h*3600000 + mm*60000 + s*1000 + ms;
}

function calculateK(ms) {
  return Math.round(ms / 10);
}

module.exports = { parseASS, serializeASS, timestampToMs, msToTimestamp, calculateK };
