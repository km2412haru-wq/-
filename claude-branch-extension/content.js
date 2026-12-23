// claude.ai の画面に深掘りパネルを置き、会話の読み取りと入力欄への書き込みを行う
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
    iframe.lead{width:100vw;border-left:0}
  </style><button id="toggle" type="button">⑂ 深掘り</button><button id="pick" type="button">⑂ 枝で深掘り</button>`
  const frame = document.createElement('iframe')
  frame.src = chrome.runtime.getURL('panel.html')
  frame.allow = 'clipboard-write'
  frame.title = '枝分かれ深掘り'
  root.append(frame)
  document.documentElement.append(host)
  const toggle = root.getElementById('toggle'), pick = root.getElementById('pick')
  let pending = null

  function layout(mode) {
    frame.classList.toggle('open', mode !== 'closed')
    frame.classList.toggle('lead', mode === 'lead')
    toggle.style.display = mode === 'closed' ? '' : 'none'
    document.body.style.paddingRight = mode === 'side' && innerWidth > 900 ? '420px' : ''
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

  function insert(text) {
    const box = document.querySelector('div.ProseMirror[contenteditable="true"], div[contenteditable="true"]')
    if (!box) return false
    box.focus()
    const s = getSelection()
    s.selectAllChildren(box)
    s.collapseToEnd()
    return document.execCommand('insertText', false, (box.innerText.trim() ? '\n' : '') + text)
  }

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return
    if (m.type === 'read') {
      reply({ path: location.pathname, messages: read(), pending })
      pending = null
    } else if (m.type === 'layout') { if (!m.keep || frame.classList.contains('open')) layout(m.mode); reply(true) }
    else if (m.type === 'insert') reply(insert(m.text))
    else if (m.type === 'scroll') {
      nodes().filter(n => n.innerText.trim())[m.at]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      reply(true)
    }
  })
})()
