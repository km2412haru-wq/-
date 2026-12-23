const $ = id => document.getElementById(id)
chrome.storage.local.get(['apiKey', 'model']).then(v => {
  $('key').value = v.apiKey || ''
  if (v.model) $('model').value = v.model
})
$('save').onclick = async () => {
  await chrome.storage.local.set({ apiKey: $('key').value.trim(), model: $('model').value })
  $('msg').textContent = '保存しました。claude.ai のタブに戻ってください。'
}
