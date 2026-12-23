// claude.ai の画面に深掘りパネルを置き、会話を読み取る
(() => {
  const USER = '[data-testid="user-message"]'
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `<style>
    button{position:fixed;z-index:2147483646;background:#0f7a5a;color:#fff;border:0;border-radius:99px;padding:8px 14px;font:700 13px sans-serif;cursor:pointer;box-shadow:0 4px 14px #0005}
    #toggle{right:16px;top:56px}
    #pick{display:none}
    iframe{position:fixed;z-index:2147483647;top:0;right:0;height:100vh;width:420px;max-width:100vw;border:0;border-left:3px solid #0f7a5a;display:none;background:#fff}
    iframe.open{display:block}
    #grip{display:none;position:fixed;z-index:2147483647;top:0;height:100vh;width:12px;cursor:col-resize;touch-action:none}
    #grip::after{content:'';position:absolute;left:3px;top:calc(50% - 28px);width:6px;height:56px;border-radius:3px;background:#0f7a5a}
    #grip:hover,#grip:focus-visible{background:#0f7a5a55;outline:0}
  </style><button id="toggle" type="button">⑂ 深掘り</button><button id="pick" type="button">⑂ 枝で深掘り</button><div id="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="深掘りパネルの幅" title="ドラッグで幅を変える(ダブルクリックで元に戻す)"></div>`
  const frame = document.createElement('iframe')
  frame.src = chrome.runtime.getURL('panel.html')
  frame.title = '枝分かれ深掘り'
  frame.allow = 'clipboard-write'
  root.insertBefore(frame, root.getElementById('grip'))  // つまみがパネルより手前になる順番
  document.documentElement.append(host)
  const toggle = root.getElementById('toggle'), pick = root.getElementById('pick')
  const grip = root.getElementById('grip')
  let pending = null
  let shown = 'closed'
  let width = Number(localStorage.getItem('branch-panel-width')) || 420

  /** 幅は 320px から画面の 9 割まで */
  function fit() {
    const w = Math.round(Math.min(Math.max(width, 320), Math.max(320, innerWidth * 0.9)))
    frame.style.width = w + 'px'
    grip.style.display = shown === 'side' ? 'block' : 'none'
    grip.style.right = w - 6 + 'px'
    // 本文が狭くなりすぎる時は、押し縮めずに上に重ねる
    document.body.style.paddingRight = shown === 'side' && innerWidth - w > 480 ? w + 'px' : ''
  }
  function resize(w) {
    width = Math.min(Math.max(w, 320), Math.max(320, innerWidth * 0.9))
    localStorage.setItem('branch-panel-width', String(Math.round(width)))
    fit()
  }
  grip.onpointerdown = e => {
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    frame.style.pointerEvents = 'none'
  }
  grip.onpointermove = e => { if (grip.hasPointerCapture(e.pointerId)) resize(innerWidth - e.clientX) }
  grip.onlostpointercapture = () => { frame.style.pointerEvents = '' }
  grip.ondblclick = () => resize(420)
  grip.onkeydown = e => {
    const step = { ArrowLeft: 40, ArrowRight: -40 }[e.key]
    if (step) { e.preventDefault(); resize(width + step) }
  }
  addEventListener('resize', fit)

  function layout(mode) {
    shown = mode
    frame.classList.toggle('open', mode !== 'closed')
    toggle.style.display = mode === 'closed' ? '' : 'none'
    fit()
  }
  toggle.onclick = () => layout('side')

  const SKIP = 'button, [role="button"], input, textarea, select, nav, svg, style, script, [contenteditable="true"], [aria-hidden="true"], .sr-only'
  const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  let note = ''
  const composer = () => [...document.querySelectorAll('div.ProseMirror[contenteditable="true"], div[contenteditable="true"]')].at(-1)

  /** 発言と入力欄の両方を含む、いちばん内側の枠(会話の列)。横の一覧などは入らない */
  function column(users, box) {
    let e = users[0]?.parentElement
    while (e && box && !e.contains(box)) e = e.parentElement
    return (box && e) || users[0]?.closest('main') || document.querySelector('main') || document.body
  }
  /** 画面に出ていない文字か。display:contents の要素は箱が無いだけなので表示扱い */
  const hidden = p => !!p.checkVisibility && !p.checkVisibility() && getComputedStyle(p).display !== 'contents'

  /*
   * 画面の発言を上から順に返す。
   * Claude の返事は見た目の目印(class)が変わりやすいので探さず、
   * 「自分の発言から次の自分の発言(または入力欄)までの文章」を返事とみなす。
   */
  function read() {
    const users = [...document.querySelectorAll(USER)].filter(n => !n.parentElement.closest(USER))
    const box = composer()
    const root = column(users, box)
    const replies = users.map(() => ({ role: 'assistant', text: '', el: null, block: null }))
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const skipped = { 部品: 0, 非表示: 0, 本文: 0 }
    let i = -1
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      while (users[i + 1] && (users[i + 1].contains(node) || after(users[i + 1], node))) i++
      const p = node.parentElement
      if (i < 0 || users[i].contains(node) || !node.textContent.trim()) continue
      if (box && box.contains(node)) continue
      // 入力欄より後ろは注意書きなので読まない(入力欄が発言より後ろにある場合のみ)
      if (box && after(users[i], box) && after(box, node)) break
      // 会話全体を包んでいる要素は、部品の目印が付いていても除かない
      const part = p.closest(SKIP)
      if (part && !part.contains(users[i])) { skipped.部品++; continue }
      if (hidden(p)) { skipped.非表示++; continue }
      skipped.本文++
      const reply = replies[i], block = p.closest('p, li, tr, pre, h1, h2, h3, h4, h5, h6, blockquote, div')
      if (reply.el && block !== reply.block) reply.text += '\n'
      reply.el ||= p
      reply.block = block
      reply.text += node.textContent
    }
    let list = users.flatMap((el, n) => [{ role: 'user', text: el.innerText.trim(), el }, replies[n]])
    // 返事が1件も取れない時は、会話の列に表示されている文章をまるごと渡す
    if (users.length && !replies.some(r => r.text.trim())) {
      const draft = box?.innerText.trim()
      const whole = (draft ? root.innerText.replace(draft, '') : root.innerText).trim()
      if (whole.length > users.reduce((n, u) => n + u.innerText.trim().length, 0) + 40) {
        list.push({ role: 'assistant', text: '(画面全体の文章)\n' + whole.slice(-30000), el: users.at(-1) })
      }
    }
    // 読めなかった時の手がかり(件数だけで、文章は含まない)
    note = `発言${users.length} 入力欄${box ? 'あり' : 'なし'} 枠${root.tagName} 本文${skipped.本文} 部品${skipped.部品} 非表示${skipped.非表示}`
    return list.map(m => ({ role: m.role, text: m.text.trim(), el: m.el })).filter(m => m.text)
  }

  document.addEventListener('selectionchange', () => {
    const s = getSelection(), text = s.toString().trim()
    const el = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)
    let at = -1
    if (text && text.length <= 60 && el && (document.querySelector('main') || document.body).contains(el) && !el.closest(SKIP)) {
      // 選んだ場所より前で始まる、いちばん後ろの発言
      read().forEach((m, n) => { if (m.el === el || m.el.contains(el) || after(m.el, el)) at = n })
    }
    if (at < 0) { pick.style.display = 'none'; return }
    const r = s.getRangeAt(0).getBoundingClientRect()
    pick.style.display = 'block'
    pick.style.left = Math.max(8, Math.min(r.left, innerWidth - 150)) + 'px'
    pick.style.top = (r.bottom + 44 < innerHeight ? r.bottom + 8 : r.top - 44) + 'px'
    pick.onclick = () => {
      pending = { term: text, at }
      pick.style.display = 'none'
      getSelection().removeAllRanges()
      layout('side')
    }
  })
  pick.onpointerdown = e => e.preventDefault()

  /** 入力欄に入れるだけ。送信は利用者がする */
  function insert(text) {
    const box = document.querySelector('div.ProseMirror[contenteditable="true"], div[contenteditable="true"]')
    if (!box) return false
    box.focus()
    getSelection().selectAllChildren(box)
    getSelection().collapseToEnd()
    return document.execCommand('insertText', false, (box.innerText.trim() ? '\n' : '') + text)
  }

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return
    if (m.type === 'read') {
      reply({ path: location.pathname, messages: read().map(({ role, text }) => ({ role, text })), note, pending })
      pending = null
    } else if (m.type === 'layout') { layout(m.mode); reply(true) }
    else if (m.type === 'insert') reply(insert(m.text))
    else if (m.type === 'scroll') {
      read()[m.at]?.el.scrollIntoView({ block: 'start', behavior: 'smooth' })
      reply(true)
    }
  })
})()
