import type { Word } from '../types'

/** Words to plain text. A word with join=true sticks to the word before it. */
export function wordsToText(words: Word[]): string {
  let out = ''
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text
      continue
    }
    const needSpace = i > 0 && !w.join && out !== '' && !out.endsWith('\n')
    out += (needSpace ? ' ' : '') + w.text
  }
  return out.trimEnd()
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, '0')
}

function timestamp(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000))
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const r = ms % 1000
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(r, 3)}`
}

function joinCue(words: Word[]): string {
  let out = ''
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    out += (i > 0 && !w.join ? ' ' : '') + w.text
  }
  return out
}

const SENTENCE_END = /[.!?؟…۔]["')\]]?$/

/**
 * Words to SubRip (.srt) subtitles. Cues break at sentence ends, at pauses,
 * or when a cue gets long.
 */
export function wordsToSrt(words: Word[]): string {
  const clean = words.filter((w) => w.text.trim() !== '')
  const cues: { start: number; end: number; text: string }[] = []
  let i = 0
  while (i < clean.length) {
    const cue: Word[] = [clean[i]]
    let j = i + 1
    while (j < clean.length) {
      const prev = cue[cue.length - 1]
      const w = clean[j]
      if (w.start - prev.start > 0.8) break
      if (SENTENCE_END.test(prev.text.trim())) break
      const text = joinCue(cue)
      if (text.length + 1 + w.text.length > 46) break
      if (w.start - cue[0].start > 6.5) break
      cue.push(w)
      j++
    }
    const start = cue[0].start
    const last = cue[cue.length - 1]
    let end = j < clean.length ? clean[j].start - 0.05 : last.start + 0.8
    if (end <= start) end = start + 0.4
    cues.push({ start, end, text: joinCue(cue) })
    i = j
  }
  return cues.map((c, k) => `${k + 1}\n${timestamp(c.start)} --> ${timestamp(c.end)}\n${c.text}\n`).join('\n')
}
