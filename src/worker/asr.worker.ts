// TinyASR engine worker (single thread WebAssembly).
// Adapted from the TinyASR web demo: https://github.com/dkaraush/tinyasr (Apache 2.0).
// The worker moves bytes and JSON only; all recognition logic is in the library.

type Exports = {
  memory: WebAssembly.Memory
  tinyasr_alloc(n: number): number
  tinyasr_dealloc(p: number, n: number): void
  tinyasr_load(a: number, alen: number, v: number, vlen: number, err: number, n: number): number
  tinyasr_set_para(m: number, p: number, len: number, err: number, n: number): void
  tinyasr_session_new(m: number, lang: number, clock: number, beam: number, x: number, err: number, n: number): number
  tinyasr_session_finish(s: number): number
  tinyasr_session_free(s: number): void
  tinyasr_session_push(s: number, pcm: number, n: number): number
  tinyasr_file_new(m: number, lang: number, beam: number, err: number, n: number): number
  tinyasr_file_next(f: number): number
  tinyasr_file_position(f: number): number
  tinyasr_file_push(f: number, pcm: number, n: number): void
  tinyasr_file_finish(f: number): void
  tinyasr_file_lang(f: number): number
  tinyasr_file_free(f: number): void
  tinyasr_clock(): number
}

type Scope = {
  onmessage: ((ev: MessageEvent) => void) | null
  postMessage: (msg: unknown) => void
}

const scope = self as unknown as Scope

let X: Exports | null = null
let MEM: WebAssembly.Memory | null = null
const mem = () => new Uint8Array(MEM!.buffer)

function str(p: number): string | null {
  if (!p) return null
  const m = mem()
  let e = p
  while (m[e]) e++
  return new TextDecoder().decode(m.slice(p, e))
}

type Ptr = [number, number]

function put(b: Uint8Array): Ptr {
  const p = X!.tinyasr_alloc(b.length)
  mem().set(b, p)
  return [p, b.length]
}

function cstr(s: string): Ptr {
  return put(new TextEncoder().encode(s + '\0'))
}

function free([p, n]: Ptr) {
  X!.tinyasr_dealloc(p, n)
}

function withPcm(a: Float32Array, f: (p: number) => unknown): unknown {
  const p = X!.tinyasr_alloc(a.length * 4)
  new Float32Array(MEM!.buffer, p, a.length).set(a)
  try {
    return f(p)
  } finally {
    X!.tinyasr_dealloc(p, a.length * 4)
  }
}

let vad: Uint8Array | null = null
let para: Uint8Array | null = null
const models: Record<string, number> = {}
const BEAM = 1 // greedy; beam 4 is about 20% slower in wasm
let S = 0 // current session
let M = 0 // current model

function load(file: string, buf: ArrayBuffer) {
  if (models[file]) return
  const a = put(new Uint8Array(buf))
  const v = put(vad!)
  const err = X!.tinyasr_alloc(256)
  const m = X!.tinyasr_load(a[0], a[1], v[0], v[1], err, 256)
  free(a)
  free(v)
  const e = str(err)
  X!.tinyasr_dealloc(err, 256)
  if (!m) throw new Error(e || 'could not load ' + file)
  if (para) {
    const pb = put(para)
    const pe = X!.tinyasr_alloc(256)
    X!.tinyasr_set_para(m, pb[0], pb[1], pe, 256)
    free(pb)
    X!.tinyasr_dealloc(pe, 256)
  }
  models[file] = m
}

function create(make: (l: number, err: number, n: number) => number, lang: string): number {
  const l = cstr(lang || '')
  const err = X!.tinyasr_alloc(512)
  mem()[err] = 0
  const p = make(l[0], err, 512)
  const e = str(err)
  free(l)
  X!.tinyasr_dealloc(err, 512)
  if (!p) throw new Error(e || 'could not start recognition')
  return p
}

function newSession(lang: string): number {
  return create((l, err, n) => X!.tinyasr_session_new(M, l, X!.tinyasr_clock(), BEAM, 0, err, n), lang)
}

function stopSession() {
  if (!S) return
  const json = str(X!.tinyasr_session_finish(S))
  scope.postMessage({ type: 'events', ev: JSON.parse(json || '[]') })
  X!.tinyasr_session_free(S)
  S = 0
}

scope.onmessage = async (ev: MessageEvent) => {
  const m = ev.data
  try {
    if (m.type === 'init') {
      vad = new Uint8Array(m.vad)
      para = m.para ? new Uint8Array(m.para) : null
      const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), {
        env: { now: () => performance.now() / 1000 },
      }).exports as unknown as Exports
      X = ex
      MEM = ex.memory
      scope.postMessage({ type: 'ready' })
    } else if (m.type === 'model') {
      const t = performance.now()
      load(m.file, m.buf)
      scope.postMessage({ type: 'loaded', file: m.file, ms: performance.now() - t })
    } else if (m.type === 'start') {
      stopSession()
      M = models[m.file]
      S = newSession(m.lang)
    } else if (m.type === 'audio') {
      if (S) {
        const json = str(withPcm(m.x, (p) => X!.tinyasr_session_push(S, p, m.x.length)) as number)
        scope.postMessage({ type: 'events', ev: JSON.parse(json || '[]') })
      }
    } else if (m.type === 'stop') {
      stopSession()
      scope.postMessage({ type: 'stopped' })
    } else if (m.type === 'file') {
      stopSession()
      const t = performance.now()
      const totalSec = m.x.length / 16000
      const f = create((l, err, n) => X!.tinyasr_file_new(models[m.file], l, BEAM, err, n), m.lang)
      const drain = () => {
        for (let r; (r = X!.tinyasr_file_next(f)); ) {
          scope.postMessage({ type: 'events', ev: [{ type: 'commit', words: JSON.parse(str(r) || '[]') }] })
          scope.postMessage({
            type: 'progress',
            done: totalSec > 0 ? Math.min(1, X!.tinyasr_file_position(f) / totalSec) : 1,
            lang: str(X!.tinyasr_file_lang(f)),
          })
        }
      }
      for (let off = 0; off < m.x.length; off += 80000) {
        const ch = m.x.subarray(off, Math.min(off + 80000, m.x.length))
        withPcm(ch, (p) => X!.tinyasr_file_push(f, p, ch.length))
        drain()
      }
      X!.tinyasr_file_finish(f)
      drain()
      const lang = str(X!.tinyasr_file_lang(f))
      X!.tinyasr_file_free(f)
      scope.postMessage({ type: 'filedone', rtf: (performance.now() - t) / 1000 / Math.max(totalSec, 0.001), lang })
    }
  } catch (err) {
    scope.postMessage({ type: 'error', text: String((err && (err as Error).stack) || err) })
  }
}
