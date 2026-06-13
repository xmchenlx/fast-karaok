// Utilities for K-timing and ASS token handling
function removeAllKTags(text) {
  return text.replace(/\{\\[kK][fo]?\d+\}/g, '')
}

function splitTokens(text, splitBySpace = true) {
  if (!text) return []
  if (splitBySpace) return text.trim().split(/\s+/)
  return Array.from(text.replace(/\s+/g, ''))
}

function getPlainTokens(text, splitBySpace = true) {
  return splitTokens(removeAllKTags(text), splitBySpace)
}

function timestampToMs(ts) {
  const m = ts.match(/(\d+):(\d+):(\d+)\.(\d+)/)

  if (!m) return 0

  const h = parseInt(m[1], 10)
  const mm = parseInt(m[2], 10)
  const s = parseInt(m[3], 10)
  const cs = parseInt(m[4], 10)

  return h * 3600000 + mm * 60000 + s * 1000 + cs * 10
}

function calculateK(ms) {
  return Math.round(ms / 10)
}

function rebuildKs(ev, splitBySpace = true) {
const tokens =
	ev._tokens ||
        (ev._tokens = getPlainTokens(ev.fields.Text))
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

  ev.fields.Text = result.join(splitBySpace ? ' ' : '')
}

export {
  removeAllKTags,
  splitTokens,
  getPlainTokens,
  rebuildKs,
  calculateK,
  timestampToMs,
}
