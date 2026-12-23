// API キーは拡張機能の画面だけが読めるようにする(claude.ai 側のスクリプトからは読めない)
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())
