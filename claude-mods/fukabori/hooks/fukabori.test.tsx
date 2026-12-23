import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'fukabori',
  component: 'Pane',
  requestId: 'fukabori',
  props: { title: '深掘り', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('枝を作り、検索し、主役にしても本筋に送らず、戻ると本筋に送る', async ($, on) => {
  const clock = mock.clock(on)
  const sent: string[] = []
  const searched: string[] = []
  const upTos: (string | undefined)[] = []
  on('command.register', () => ({ value: { command: 'fukabori' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.log', () => ({ value: undefined }))
  on('session.messages', () => ({
    value: [
      { role: 'user', text: '量子の話をして', toolUses: [], uuid: 'u1' },
      { role: 'assistant', text: 'はい', toolUses: [], uuid: 'a1' },
    ],
  }))
  on('session.model', () => ({ value: 'm' }))
  on('model.complete', (_, e: any) => {
    upTos.push(e.from?.upTo)
    const prompt = String(e.prompt)
    const text = prompt.includes('検索結果(') || searched.length ? '答えです' : 'SEARCH: もつれ とは'
    return { value: { isAnswered: true, text, usage: {} } } as any
  })
  on('tool.call', (_, e: any) => {
    searched.push(e.query)
    return { result: { results: [{ tool_use_id: 't', content: [{ title: '解説', url: 'https://example.com' }] }] }, text: '本文' } as any
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const say = (text: string) => $.prompt.submit({ text, origin: { kind: 'composer' } } as any)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const made = await say('？？もつれ')
  expect(made.drop).toContain('枝を作りました')
  await clock.advance(10)
  expect(searched).toEqual(['もつれ とは'])
  expect(upTos[0]).toBe('a1')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Markdown', text: /答えです/ })).toBeDefined()
  await ui.press({ key: 'lead' })
  expect((await say('もっと詳しく')).drop).toContain('本筋には入っていません')
  await clock.advance(10)
  await ui.press({ key: 'back' })
  await say('本筋の続き')
  expect(sent).toEqual(['本筋の続き'])
  await ui.unmount()
})

test('枝からの枝は親の話を引き継ぎ、持ち帰りは入力欄に入れるだけ', async ($, on) => {
  const clock = mock.clock(on)
  const prompts: string[] = []
  const filled: string[] = []
  const sent: string[] = []
  on('command.register', () => ({ value: { command: 'fukabori' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.messages', () => ({ value: [{ role: 'user', text: '本筋の話', toolUses: [], uuid: 'u1' }] }))
  on('model.complete', (_, e: any) => {
    prompts.push(String(e.prompt))
    return { value: { isAnswered: true, text: `答え${prompts.length}`, usage: {} } } as any
  })
  on('prompt.fill', (_, e: any) => {
    filled.push(e.text)
    return { isFilled: true } as any
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'new-0', text: '親の言葉' })
  await clock.advance(10)
  await ui.input({ key: 'sub-b0-0-1', text: '子の言葉' })
  await clock.advance(10)
  expect(prompts.at(-1)).toContain('答え1')
  expect(prompts.at(-1)).toContain('子の言葉')
  await ui.press({ key: 'bring-last' })
  expect(filled[0]).toContain('答え2')
  expect(sent).toEqual([])
  await ui.unmount()
})
