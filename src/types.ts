export type Lang = 'en' | 'fa'

export interface Word {
  text: string
  start: number
  join?: boolean
}

export type AsrEvent =
  | { type: 'commit'; words: Word[] }
  | { type: 'replace'; words: Word[] }
  | { type: 'partial'; open: Word[]; tail: Word[] }
