export type Source = { title: string; url: string }
export type Msg = { role: 'user' | 'ai'; text: string; sources?: Source[] }
export type Branch = {
  id: string
  parent: string | null
  word: string
  /** 本筋のどの発言で分かれたか */
  turnId: string
  turnLabel: string
  /** 分かれた地点の行(本筋の文脈をそこまで読むための目印) */
  upTo: string[]
  /** 分かれた地点までの本筋の抜き書き(読めなくなった時の控え) */
  digest: string
  /** 親の枝の何件目までを引き継ぐか */
  parentCount: number
  msgs: Msg[]
  busy: string
}
export type View = { current: string; isLead: boolean; isPlaced: boolean; returned: string }
export type Turn = { id: string; label: string }

declare module 'claude-code' {
  interface PluginState {
    fukabori: { branches: Shaped<Branch[]>; view: Shaped<View>; turns: Shaped<Turn[]> }
  }
}
