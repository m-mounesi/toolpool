<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AsrEngine, type ModelProgress } from './lib/asr'
import { decodeToPcm16k, openMic, type Mic } from './lib/audio'
import { wordsToSrt, wordsToText } from './lib/transcript'
import { errText, fmt, STRINGS } from './i18n'
import type { AsrEvent, Lang, Word } from './types'

const base = import.meta.env.BASE_URL

// ---------- language ----------
function storedUiLang(): Lang {
  try {
    return localStorage.getItem('toolpool.uiLang') === 'fa' ? 'fa' : 'en'
  } catch {
    return 'en'
  }
}

const uiLang = ref<Lang>(storedUiLang())
const spoken = ref<Lang>('en')
const t = computed(() => STRINGS[uiLang.value])

watch(
  uiLang,
  (l) => {
    document.documentElement.lang = l
    document.documentElement.dir = l === 'fa' ? 'rtl' : 'ltr'
    document.title = `${STRINGS[l].appName} — ${STRINGS[l].title}`
    try {
      localStorage.setItem('toolpool.uiLang', l)
    } catch {
      /* storage may be blocked */
    }
  },
  { immediate: true },
)

// ---------- engine state ----------
let engine: AsrEngine | null = null
let mic: Mic | null = null

const engineState = ref<'loading' | 'ready' | 'error'>('loading')
const engineError = ref('')
const busy = ref(false) // model loading, decoding or file transcription
const decoding = ref(false)
const recording = ref(false)

const modelPhase = ref<ModelProgress['phase'] | null>(null)
const modelLoaded = ref(false)
const modelBytes = ref(0)
const modelTotal = ref(0)

// ---------- result state ----------
const words = ref<Word[]>([])
const partialOpen = ref<Word[]>([])
const partialTail = ref<Word[]>([])
const fileProgress = ref<number | null>(null)
const file = ref<File | null>(null)
const mediaUrl = ref('')
const isVideo = ref(false)
const notice = ref('')
const copied = ref(false)
const dragOver = ref(false)

const accept =
  'audio/*,video/*,.mp3,.wav,.m4a,.ogg,.oga,.flac,.aac,.opus,.webm,.mp4,.mov,.mkv'

const locked = computed(() => busy.value || recording.value || engineState.value !== 'ready')

// ---------- derived text ----------
const finalText = computed(() => wordsToText(words.value))

const displayText = computed(() => {
  const live = recording.value ? wordsToText([...partialOpen.value, ...partialTail.value]) : ''
  if (!live) return finalText.value
  const head = finalText.value
  return (head && !head.endsWith('\n') ? head + ' ' : head) + live
})

const status = computed(() => {
  if (engineState.value === 'loading') return t.value.loadingEngine
  if (engineState.value === 'error') return ''
  if (modelPhase.value === 'download') {
    const total = modelTotal.value ? ` / ${mb(modelTotal.value)}` : ''
    return `${t.value.downloadingModel} ${mb(modelBytes.value)}${total}`
  }
  if (modelPhase.value) return t.value.loadingModel
  if (decoding.value) return t.value.decoding
  if (recording.value) return t.value.recording
  if (fileProgress.value !== null) return `${t.value.transcribing} ${Math.round(fileProgress.value * 100)}%`
  if (busy.value) return t.value.transcribing
  if (words.value.length || file.value) return t.value.done
  if (modelLoaded.value) return t.value.readyHint
  return ''
})

const modelPct = computed(() => (modelTotal.value > 0 ? Math.min(100, (modelBytes.value / modelTotal.value) * 100) : 0))
const filePct = computed(() => (fileProgress.value !== null ? Math.min(100, fileProgress.value * 100) : 0))
const fileSize = computed(() => (file.value ? bytesLabel(file.value.size) : ''))
const hasResult = computed(() => !!finalText.value)
const canClear = computed(() => !locked.value && (!!file.value || words.value.length > 0))

function mb(n: number): string {
  return (n / 1e6).toFixed(1)
}

function bytesLabel(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

// ---------- engine wiring ----------
function applyEvent(e: AsrEvent) {
  if (e.type === 'commit') {
    words.value = [...words.value, ...e.words]
    partialOpen.value = []
    partialTail.value = []
  } else if (e.type === 'replace') {
    words.value = [...e.words]
    partialOpen.value = []
    partialTail.value = []
  } else if (e.type === 'partial') {
    partialOpen.value = e.open
    partialTail.value = e.tail
  }
}

function resetTranscript() {
  words.value = []
  partialOpen.value = []
  partialTail.value = []
  copied.value = false
}

function revokeMediaUrl() {
  if (mediaUrl.value) {
    URL.revokeObjectURL(mediaUrl.value)
    mediaUrl.value = ''
  }
}

async function loadModel(): Promise<boolean> {
  if (modelLoaded.value) return true
  if (!engine) return false
  try {
    modelBytes.value = 0
    modelTotal.value = 0
    modelPhase.value = 'download'
    await engine.ensureModel((p) => {
      modelPhase.value = p.phase
      if (p.phase === 'download') {
        modelBytes.value = p.loaded
        modelTotal.value = p.total
      }
    })
    modelLoaded.value = true
    modelPhase.value = null
    return true
  } catch (e) {
    modelPhase.value = null
    notice.value = fmt(t.value.modelError, errText(e))
    return false
  }
}

// ---------- file path ----------
async function handleFile(f: File) {
  if (locked.value) return
  notice.value = ''
  resetTranscript()
  fileProgress.value = null
  revokeMediaUrl()
  file.value = f
  isVideo.value = f.type.startsWith('video/')
  mediaUrl.value = URL.createObjectURL(f)

  busy.value = true
  if (!(await loadModel())) {
    busy.value = false
    return
  }
  decoding.value = true
  let pcm: Float32Array
  try {
    pcm = await decodeToPcm16k(f)
  } catch (e) {
    decoding.value = false
    busy.value = false
    notice.value = fmt(t.value.decodeError, errText(e))
    return
  }
  decoding.value = false
  if (!pcm.length) {
    busy.value = false
    notice.value = t.value.emptyAudio
    return
  }
  engine!.transcribeFile(pcm, spoken.value)
}

function onInputChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = '' // allow picking the same file again
  if (f) void handleFile(f)
}

function onDragOver(ev: DragEvent) {
  if (!locked.value) dragOver.value = true
  ev.preventDefault()
}

function onDrop(ev: DragEvent) {
  dragOver.value = false
  ev.preventDefault()
  if (locked.value) return
  const f = ev.dataTransfer?.files?.[0]
  if (f) void handleFile(f)
}

// ---------- microphone path ----------
async function startRecording() {
  if (recording.value || busy.value || engineState.value !== 'ready') return
  notice.value = ''
  resetTranscript()
  fileProgress.value = null
  revokeMediaUrl()
  file.value = null

  busy.value = true
  if (!(await loadModel())) {
    busy.value = false
    return
  }

  let started = false
  const pending: Float32Array[] = []
  try {
    mic = await openMic((pcm) => {
      if (started) engine?.pushAudio(pcm)
      else pending.push(pcm)
    })
  } catch (e) {
    busy.value = false
    notice.value = fmt(t.value.micError, errText(e))
    return
  }

  engine!.startSession(spoken.value)
  started = true
  for (const c of pending) engine!.pushAudio(c)
  recording.value = true
  busy.value = false
}

function stopRecording(sendStop = true) {
  if (!recording.value) return
  recording.value = false
  partialOpen.value = []
  partialTail.value = []
  mic?.stop()
  mic = null
  if (sendStop) {
    busy.value = true
    engine?.stopSession()
  }
}

// ---------- actions ----------
function clearAll() {
  if (locked.value) return
  notice.value = ''
  resetTranscript()
  fileProgress.value = null
  file.value = null
  isVideo.value = false
  revokeMediaUrl()
}

async function copyText() {
  const text = finalText.value
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
    } catch {
      /* nothing more we can do */
    }
    ta.remove()
  }
  copied.value = true
  window.setTimeout(() => {
    copied.value = false
  }, 1600)
}

function download(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadTxt() {
  if (finalText.value) download('toolpool-transcript.txt', finalText.value + '\n', 'text/plain;charset=utf-8')
}

function downloadSrt() {
  const srt = wordsToSrt(words.value)
  if (srt) download('toolpool-transcript.srt', srt, 'application/x-subrip;charset=utf-8')
}

function reload() {
  window.location.reload()
}

// ---------- lifecycle ----------
function preventDefault(ev: Event) {
  ev.preventDefault()
}

onMounted(() => {
  window.addEventListener('dragover', preventDefault)
  window.addEventListener('drop', preventDefault)

  // The WebAssembly engine file is served by the TinyASR project (Apache 2.0).
  // A local copy at /tinyasr.wasm is used first when present.
  const asr = new AsrEngine([
    base + 'tinyasr.wasm',
    'https://cdn.jsdelivr.net/gh/dkaraush/tinyasr@main/web/tinyasr.wasm',
    'https://raw.githubusercontent.com/dkaraush/tinyasr/main/web/tinyasr.wasm',
    'https://dkaraush.github.io/tinyasr/web/tinyasr.wasm',
  ])
  engine = asr

  asr.onEvents = (ev, reset) => {
    if (reset) {
      words.value = []
      partialOpen.value = []
      partialTail.value = []
    }
    for (const e of ev) applyEvent(e)
  }
  asr.onFileProgress = (done) => {
    fileProgress.value = done
  }
  asr.onFileDone = () => {
    fileProgress.value = null
    decoding.value = false
    busy.value = false
  }
  asr.onStopped = () => {
    partialOpen.value = []
    partialTail.value = []
    busy.value = false
  }
  asr.onError = (text) => {
    decoding.value = false
    fileProgress.value = null
    busy.value = false
    if (recording.value) stopRecording(false)
    notice.value = fmt(t.value.transcribeError, text)
  }
  asr
    .whenReady()
    .then(() => {
      engineState.value = 'ready'
    })
    .catch((e) => {
      engineState.value = 'error'
      engineError.value = errText(e)
    })
})

onBeforeUnmount(() => {
  window.removeEventListener('dragover', preventDefault)
  window.removeEventListener('drop', preventDefault)
  mic?.stop()
  mic = null
  engine?.dispose()
  engine = null
  revokeMediaUrl()
})
</script>

<template>
  <div class="page">
    <header class="top">
      <div class="brand">
        <img :src="base + 'favicon.svg'" alt="" width="34" height="34" />
        <div>
          <div class="app-name">{{ t.appName }}</div>
          <h1>{{ t.title }}</h1>
        </div>
      </div>
      <div class="ui-lang">
        <span class="label">{{ t.uiLang }}</span>
        <div class="segmented" role="group" :aria-label="t.uiLang">
          <button type="button" :class="{ active: uiLang === 'en' }" :aria-pressed="uiLang === 'en'" @click="uiLang = 'en'">
            English
          </button>
          <button type="button" :class="{ active: uiLang === 'fa' }" :aria-pressed="uiLang === 'fa'" @click="uiLang = 'fa'">
            فارسی
          </button>
        </div>
      </div>
    </header>

    <p class="subtitle">{{ t.subtitle }}</p>

    <section class="card">
      <div class="inputs">
        <div class="field">
          <span class="label">{{ t.spokenLang }}</span>
          <div class="segmented" role="group" :aria-label="t.spokenLang">
            <button
              type="button"
              :class="{ active: spoken === 'en' }"
              :aria-pressed="spoken === 'en'"
              :disabled="locked"
              @click="spoken = 'en'"
            >
              English
            </button>
            <button
              type="button"
              :class="{ active: spoken === 'fa' }"
              :aria-pressed="spoken === 'fa'"
              :disabled="locked"
              @click="spoken = 'fa'"
            >
              فارسی
            </button>
          </div>
        </div>
        <button
          type="button"
          class="rec"
          :class="{ active: recording }"
          :disabled="engineState !== 'ready' || (busy && !recording)"
          @click="recording ? stopRecording() : startRecording()"
        >
          <span class="dot"></span>
          {{ recording ? t.stop : t.record }}
        </button>
      </div>

      <label
        class="drop"
        :class="{ over: dragOver, disabled: locked }"
        @dragover="onDragOver"
        @dragleave.prevent="dragOver = false"
        @drop="onDrop"
      >
        <input type="file" :accept="accept" :disabled="locked" @change="onInputChange" />
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <path d="M12 16V5" />
          <path d="m7.5 9.5 4.5-4.5 4.5 4.5" />
          <path d="M4 15.5v2A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-2" />
        </svg>
        <strong>{{ t.dropTitle }}</strong>
        <span>{{ t.dropHint }}</span>
        <span class="link">{{ t.chooseFile }}</span>
      </label>

      <div v-if="file" class="filebox">
        <div class="filerow">
          <span class="fname">{{ file.name }}</span>
          <span>{{ fileSize }}</span>
        </div>
        <video v-if="isVideo" :src="mediaUrl" controls playsinline></video>
        <audio v-else :src="mediaUrl" controls></audio>
      </div>

      <p v-if="engineState === 'error'" class="notice">
        {{ fmt(t.engineError, engineError) }}
        <button type="button" class="small" @click="reload">{{ t.reload }}</button>
      </p>
      <template v-else>
        <p v-if="notice" class="notice">{{ notice }}</p>
        <p v-else-if="status" class="status" aria-live="polite">{{ status }}</p>

        <div v-if="modelPhase === 'download'" class="progress">
          <div class="bar" :style="{ width: modelPct + '%' }"></div>
        </div>
        <div v-else-if="modelPhase || decoding" class="progress indeterminate"><div class="bar"></div></div>
        <div v-if="fileProgress !== null" class="progress">
          <div class="bar" :style="{ width: filePct + '%' }"></div>
        </div>
      </template>
    </section>

    <section class="card">
      <div class="thead">
        <h2>
          {{ t.transcript }}
          <span class="pill">{{ spoken === 'fa' ? 'فارسی' : 'English' }}</span>
        </h2>
        <div class="actions">
          <button type="button" :disabled="!hasResult" @click="copyText">{{ copied ? t.copied : t.copy }}</button>
          <button type="button" :disabled="!hasResult" @click="downloadTxt">{{ t.downloadTxt }}</button>
          <button type="button" :disabled="!hasResult" @click="downloadSrt">{{ t.downloadSrt }}</button>
          <button type="button" :disabled="!canClear" @click="clearAll">{{ t.clear }}</button>
        </div>
      </div>
      <div class="transcript" :class="{ empty: !displayText }" :dir="spoken === 'fa' ? 'rtl' : 'ltr'" aria-live="polite">
        <template v-if="displayText">{{ displayText }}</template>
        <template v-else>{{ t.placeholder }}</template>
      </div>
    </section>

    <footer>
      <p>{{ t.footer }}</p>
      <p>
        {{ t.modelNote }} ·
        <a href="https://huggingface.co/TelegramMessenger/TinyASR" target="_blank" rel="noopener noreferrer">Hugging Face</a>
        ·
        <a href="https://github.com/dkaraush/tinyasr" target="_blank" rel="noopener noreferrer">tinyasr</a>
      </p>
    </footer>
  </div>
</template>
