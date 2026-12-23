// claude.ai の画面に深掘りパネルを置き、会話を読み取る(書き込みはしない)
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

  /*
   * 画面の発言を上から順に返す。
   * Claude の返事は見た目の目印(class)が変わりやすいので探さず、
   * 「自分の発言から次の自分の発言(または入力欄)までの文章」を返事とみなす。
   */
  function read() {
    const main = document.querySelector('main') || document.body
    const users = [...document.querySelectorAll(USER)].filter(n => !n.parentElement.closest(USER))
    const box = document.querySelector('div.ProseMirror[contenteditable="true"], div[contenteditable="true"]')
    const replies = users.map(() => ({ role: 'assistant', text: '', el: null, block: null }))
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    let i = -1
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      while (users[i + 1] && (users[i + 1].contains(node) || after(users[i + 1], node))) i++
      const p = node.parentElement
      if (i < 0 || users[i].contains(node) || !node.textContent.trim()) continue
      if (box && after(box, node)) break
      if (p.closest(SKIP) || (p.checkVisibility && !p.checkVisibility())) continue
      const reply = replies[i], block = p.closest('p, li, tr, pre, h1, h2, h3, h4, h5, h6, blockquote, div')
      if (reply.el && block !== reply.block) reply.text += '\n'
      reply.el ||= p
      reply.block = block
      reply.text += node.textContent
    }
    return users.flatMap((el, n) => [{ role: 'user', text: el.innerText.trim(), el }, replies[n]])
      .map(m => ({ role: m.role, text: m.text.trim(), el: m.el }))
      .filter(m => m.text)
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

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return
    if (m.type === 'read') {
      reply({ path: location.pathname, messages: read().map(({ role, text }) => ({ role, text })), pending })
      pending = null
    } else if (m.type === 'layout') { layout(m.mode); reply(true) }
    else if (m.type === 'go' && m.path.startsWith('/')) {
      // 移動先でもパネルを開き、主役にする時は入力欄に引き継ぎ文を入れる
      sessionStorage.setItem('branch-go', JSON.stringify({ insert: m.insert || '' }))
      reply(true)
      location.assign(location.origin + m.path)
    }
    else if (m.type === 'scroll') {
      read()[m.at]?.el.scrollIntoView({ block: 'start', behavior: 'smooth' })
      reply(true)
    }
  })

  /* 移動してきた直後の処理。引き継ぎ文は入力欄に入れるだけで、送信はしない */
  const go = JSON.parse(sessionStorage.getItem('branch-go') || 'null')
  if (go) {
    sessionStorage.removeItem('branch-go')
    layout('side')
    let tries = 0
    const insert = () => {
      if (!go.insert) return
      const box = document.querySelector('div.ProseMirror[contenteditable="true"], div[contenteditable="true"]')
      if (!box) { if (++tries < 40) setTimeout(insert, 300); return }
      box.focus()
      getSelection().selectAllChildren(box)
      getSelection().collapseToEnd()
      document.execCommand('insertText', false, go.insert)
    }
    setTimeout(insert, 500)
  }
})()
