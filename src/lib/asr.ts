import type { AsrEvent, Lang } from '../types'

const HF_BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/'
export const MODEL_FILE = 'en-fa.tzf' // English + Persian pack (about 30 MB gzip)
const CACHE = 'toolpool-tinyasr-v1'

export interface ModelProgress {
  phase: 'download' | 'unpack' | 'load'
  loaded: number
  total: number
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function concat(parts: Uint8Array[]): ArrayBuffer {
  const size = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(size)
  let off = 0
  for (const p of parts) {
    out.set(p, off)
    off += p.length
  }
  return out.buffer
}

async function openCache(): Promise<Cache | null> {
  try {
    if ('caches' in globalThis) return await caches.open(CACHE)
  } catch {
    /* storage may be blocked (private mode) */
  }
  return null
}

/**
 * Fetch a model file (name + ".gz") from Hugging Face, with progress.
 * Successful downloads are kept in the browser cache (Cache Storage).
 */
async function fetchFile(name: string, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  const url = HF_BASE + name + '.gz'
  const cache = await openCache()
  if (cache) {
    const hit = await cache.match(url)
    if (hit) return await hit.arrayBuffer()
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  const total = Number(res.headers.get('content-length')) || 0
  const parts: Uint8Array[] = []
  let loaded = 0
  if (res.body) {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      loaded += value.length
      onProgress?.(loaded, total)
    }
  } else {
    const buf = new Uint8Array(await res.arrayBuffer())
    parts.push(buf)
    loaded = buf.length
    onProgress?.(loaded, total || loaded)
  }
  const bytes = concat(parts)
  if (cache) {
    try {
      await cache.put(url, new Response(new Blob([bytes]), { headers: { 'content-type': 'application/gzip' } }))
    } catch {
      /* cache may be full; the app still works */
    }
  }
  return bytes
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength))
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

type WorkerMessage = {
  type: string
  ev?: AsrEvent[]
  reset?: boolean
  done?: number
  rtf?: number
  lang?: string
  text?: string
  file?: string
}

export class AsrEngine {
  private worker: Worker
  private readyPromise: Promise<void>
  private resolveReady: (() => void) | null = null
  private rejectReady: ((e: Error) => void) | null = null
  private modelLoaded = false
  private loadingModel: Promise<void> | null = null
  private pendingLoaded: { resolve: () => void; reject: (e: Error) => void } | null = null

  onEvents: ((ev: AsrEvent[], reset?: boolean) => void) | null = null
  onFileProgress: ((done: number) => void) | null = null
  onFileDone: (() => void) | null = null
  onStopped: (() => void) | null = null
  onError: ((text: string) => void) | null = null

  constructor(wasmUrls: string[]) {
    this.worker = new Worker(new URL('../worker/asr.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (ev: MessageEvent) => this.handle(ev.data as WorkerMessage)
    this.worker.onerror = (ev: ErrorEvent) => {
      const err = new Error(ev.message || 'worker error')
      this.rejectReady?.(err)
      this.rejectReady = null
      this.onError?.(err.message)
    }
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve
      this.rejectReady = reject
    })
    void this.init(wasmUrls)
  }

  private async fetchWasm(urls: string[]): Promise<ArrayBuffer> {
    let lastError: unknown = null
    for (const url of urls) {
      try {
        const res = await fetch(url)
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
        const buf = await res.arrayBuffer()
        // Some hosts answer 200 with an HTML page for missing files; check the wasm magic number.
        const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength))
        if (head[0] !== 0x00 || head[1] !== 0x61 || head[2] !== 0x73 || head[3] !== 0x6d) {
          throw new Error('not a WebAssembly file')
        }
        return buf
      } catch (e) {
        lastError = e
      }
    }
    throw new Error(`speech engine file: ${errText(lastError)}`)
  }

  private async init(wasmUrls: string[]) {
    try {
      const [wasm, vadGz, paraGz] = await Promise.all([
        this.fetchWasm(wasmUrls),
        fetchFile('silero_vad.onnx'),
        fetchFile('tinypar.tpar').catch(() => null),
      ])
      const [vad, para] = await Promise.all([gunzip(vadGz), paraGz ? gunzip(paraGz) : Promise.resolve(null)])
      const transfer: Transferable[] = [wasm, vad]
      if (para) transfer.push(para)
      this.worker.postMessage({ type: 'init', wasm, vad, para }, transfer)
    } catch (e) {
      const err = new Error(errText(e))
      this.rejectReady?.(err)
      this.rejectReady = null
    }
  }

  private handle(m: WorkerMessage) {
    switch (m.type) {
      case 'ready':
        this.resolveReady?.()
        this.resolveReady = null
        this.rejectReady = null
        break
      case 'loaded':
        this.modelLoaded = true
        this.pendingLoaded?.resolve()
        this.pendingLoaded = null
        break
      case 'events':
        this.onEvents?.(m.ev ?? [], m.reset)
        break
      case 'progress':
        this.onFileProgress?.(m.done ?? 0)
        break
      case 'filedone':
        this.onFileDone?.()
        break
      case 'stopped':
        this.onStopped?.()
        break
      case 'error': {
        const err = new Error(m.text || 'unknown error')
        this.pendingLoaded?.reject(err)
        this.pendingLoaded = null
        this.onError?.(err.message)
        break
      }
    }
  }

  whenReady(): Promise<void> {
    return this.readyPromise
  }

  /** Download (once), unpack and load the speech model. */
  async ensureModel(onProgress: (p: ModelProgress) => void): Promise<void> {
    await this.readyPromise
    if (this.modelLoaded) return
    if (this.loadingModel) return this.loadingModel
    this.loadingModel = (async () => {
      try {
        const gz = await fetchFile(MODEL_FILE, (loaded, total) =>
          onProgress({ phase: 'download', loaded, total }),
        )
        onProgress({ phase: 'unpack', loaded: 0, total: 0 })
        const buf = await gunzip(gz)
        onProgress({ phase: 'load', loaded: 0, total: 0 })
        await new Promise<void>((resolve, reject) => {
          this.pendingLoaded = { resolve, reject }
          this.worker.postMessage({ type: 'model', file: MODEL_FILE, buf }, [buf])
        })
      } catch (e) {
        throw new Error(errText(e))
      } finally {
        this.loadingModel = null
      }
    })()
    return this.loadingModel
  }

  transcribeFile(pcm: Float32Array, lang: Lang) {
    this.worker.postMessage({ type: 'file', file: MODEL_FILE, x: pcm, lang }, [pcm.buffer])
  }

  startSession(lang: Lang) {
    this.worker.postMessage({ type: 'start', file: MODEL_FILE, lang })
  }

  pushAudio(pcm: Float32Array) {
    this.worker.postMessage({ type: 'audio', x: pcm }, [pcm.buffer])
  }

  stopSession() {
    this.worker.postMessage({ type: 'stop' })
  }

  dispose() {
    this.worker.terminate()
  }
}
