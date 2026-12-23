// claude.ai の画面に深掘りパネルを置き、会話を読み取る(書き込みはしない)
(() => {
  const USER = '[data-testid="user-message"]'
  const AI = '.font-claude-response, .font-claude-message'
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `<style>
    button{position:fixed;z-index:2147483646;background:#0f7a5a;color:#fff;border:0;border-radius:99px;padding:8px 14px;font:700 13px sans-serif;cursor:pointer;box-shadow:0 4px 14px #0005}
    #toggle{right:16px;top:56px}
    #pick{display:none}
    iframe{position:fixed;z-index:2147483647;top:0;right:0;height:100vh;width:420px;max-width:100vw;border:0;border-left:3px solid #0f7a5a;display:none;background:#fff}
    iframe.open{display:block}
    iframe.lead{width:100vw!important;border-left:0}
    #grip{display:none;position:fixed;z-index:2147483647;top:0;height:100vh;width:12px;cursor:col-resize;touch-action:none}
    #grip::after{content:'';position:absolute;left:3px;top:calc(50% - 28px);width:6px;height:56px;border-radius:3px;background:#0f7a5a}
    #grip:hover,#grip:focus-visible{background:#0f7a5a55;outline:0}
  </style><button id="toggle" type="button">⑂ 深掘り</button><button id="pick" type="button">⑂ 枝で深掘り</button><div id="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="深掘りパネルの幅" title="ドラッグで幅を変える(ダブルクリックで元に戻す)"></div>`
  const frame = document.createElement('iframe')
  frame.src = chrome.runtime.getURL('panel.html')
  frame.title = '枝分かれ深掘り'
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
    frame.classList.toggle('lead', mode === 'lead')
    toggle.style.display = mode === 'closed' ? '' : 'none'
    fit()
  }
  toggle.onclick = () => layout('side')

  /** 画面の発言を上から順に返す */
  function nodes() {
    const all = [...document.querySelectorAll(`${USER}, ${AI}`)]
    return all.filter(n => !all.some(o => o !== n && o.contains(n)))
  }
  const read = () => nodes().map(n => ({ role: n.matches(USER) ? 'user' : 'assistant', text: n.innerText.trim() })).filter(m => m.text)

  document.addEventListener('selectionchange', () => {
    const s = getSelection(), text = s.toString().trim()
    const el = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)
    const list = nodes().filter(n => n.innerText.trim())
    const at = el ? list.findIndex(n => n.contains(el)) : -1
    if (!text || text.length > 60 || at < 0) { pick.style.display = 'none'; return }
    const r = s.getRangeAt(0).getBoundingClientRect()
    pick.style.display = 'block'
    pick.style.left = Math.max(8, Math.min(r.left, innerWidth - 150)) + 'px'
    pick.style.top = (r.bottom + 44 < innerHeight ? r.bottom + 8 : r.top - 44) + 'px'
    pick.onclick = () => {
      pending = { term: text, at }
      pick.style.display = 'none'
      getSelection().removeAllRanges()
      layout(frame.classList.contains('lead') ? 'lead' : 'side')
    }
  })
  pick.onpointerdown = e => e.preventDefault()

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return
    if (m.type === 'read') {
      reply({ path: location.pathname, messages: read(), pending })
      pending = null
    } else if (m.type === 'layout') { if (!m.keep || frame.classList.contains('open')) layout(m.mode); reply(true) }
    else if (m.type === 'scroll') {
      nodes().filter(n => n.innerText.trim())[m.at]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      reply(true)
    }
  })
})()
