import type { Lang } from './types'

type Dict = {
  appName: string
  title: string
  subtitle: string
  uiLang: string
  spokenLang: string
  english: string
  persian: string
  dropTitle: string
  dropHint: string
  chooseFile: string
  record: string
  stop: string
  recording: string
  downloadingModel: string
  loadingModel: string
  loadingEngine: string
  decoding: string
  transcribing: string
  done: string
  transcript: string
  placeholder: string
  copy: string
  copied: string
  downloadTxt: string
  downloadSrt: string
  clear: string
  readyHint: string
  engineError: string
  modelError: string
  decodeError: string
  micError: string
  transcribeError: string
  emptyAudio: string
  reload: string
  footer: string
  modelNote: string
}

export const STRINGS: Record<Lang, Dict> = {
  en: {
    appName: 'Toolpool',
    title: 'Speech to text',
    subtitle:
      'Turn a voice or audio file into text. Everything runs in your browser, so your audio never leaves your device.',
    uiLang: 'Page language',
    spokenLang: 'Spoken language',
    english: 'English',
    persian: 'Persian',
    dropTitle: 'Drop an audio or video file here',
    dropHint: 'or click to choose a file — MP3, WAV, M4A, OGG, MP4, WebM',
    chooseFile: 'Choose file',
    record: 'Record',
    stop: 'Stop',
    recording: 'Recording… speak now.',
    downloadingModel: 'Downloading the speech model…',
    loadingModel: 'Loading the speech model…',
    loadingEngine: 'Loading the speech engine…',
    decoding: 'Reading the audio file…',
    transcribing: 'Transcribing…',
    done: 'Done',
    transcript: 'Transcript',
    placeholder: 'Your transcript will appear here.',
    copy: 'Copy',
    copied: 'Copied',
    downloadTxt: 'Download TXT',
    downloadSrt: 'Download SRT',
    clear: 'Clear',
    readyHint: 'The speech model (about 30 MB) downloads the first time you use it. After that, your browser keeps it.',
    engineError: 'The speech engine could not start: {msg}',
    modelError: 'The speech model could not load: {msg}',
    decodeError: 'The file could not be read as audio: {msg}',
    micError: 'The microphone could not start: {msg}',
    transcribeError: 'Transcription failed: {msg}',
    emptyAudio: 'This file has no audio.',
    reload: 'Reload the page',
    footer: 'Speech recognition by TinyASR (Apache 2.0). Audio is processed on your device.',
    modelNote: 'Model: TelegramMessenger/TinyASR, pack en-fa',
  },
  fa: {
    appName: 'ابزار‌پول',
    title: 'تبدیل گفتار به متن',
    subtitle:
      'صدا یا فایل صوتی خود را به متن تبدیل کنید. همه‌چیز در مرورگر شما اجرا می‌شود و صدا از دستگاه شما خارج نمی‌شود.',
    uiLang: 'زبان صفحه',
    spokenLang: 'زبان گفتار',
    english: 'English',
    persian: 'فارسی',
    dropTitle: 'فایل صوتی یا تصویری را اینجا رها کنید',
    dropHint: 'یا برای انتخاب فایل کلیک کنید — MP3، WAV، M4A، OGG، MP4، WebM',
    chooseFile: 'انتخاب فایل',
    record: 'ضبط صدا',
    stop: 'پایان',
    recording: 'در حال ضبط… صحبت کنید.',
    downloadingModel: 'در حال دانلود مدل گفتار…',
    loadingModel: 'در حال بارگذاری مدل گفتار…',
    loadingEngine: 'در حال بارگذاری موتور گفتار…',
    decoding: 'در حال خواندن فایل صوتی…',
    transcribing: 'در حال تبدیل…',
    done: 'انجام شد',
    transcript: 'متن',
    placeholder: 'متن شما اینجا نمایش داده می‌شود.',
    copy: 'کپی',
    copied: 'کپی شد',
    downloadTxt: 'دانلود TXT',
    downloadSrt: 'دانلود SRT',
    clear: 'پاک کردن',
    readyHint: 'مدل گفتار (حدود ۳۰ مگابایت) بار اول دانلود می‌شود. بعد از آن مرورگر آن را نگه می‌دارد.',
    engineError: 'موتور گفتار شروع نشد: {msg}',
    modelError: 'مدل گفتار بارگذاری نشد: {msg}',
    decodeError: 'فایل به‌عنوان صدا خوانده نشد: {msg}',
    micError: 'میکروفون شروع نشد: {msg}',
    transcribeError: 'تبدیل انجام نشد: {msg}',
    emptyAudio: 'این فایل صدایی ندارد.',
    reload: 'بارگذاری دوباره صفحه',
    footer: 'تشخیص گفتار با TinyASR (مجوز Apache 2.0). صدا روی دستگاه شما پردازش می‌شود.',
    modelNote: 'مدل: TelegramMessenger/TinyASR، بستهٔ en-fa',
  },
}

/** Put a value into a translated string: "{msg}" is replaced. */
export function fmt(template: string, value: string): string {
  return template.replace('{msg}', value)
}

/** Short, friendly text from an unknown error value. */
export function errText(e: unknown): string {
  if (e instanceof Error) return e.message
  return String(e)
}
