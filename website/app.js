;(() => {
  const doc = document.documentElement
  const en = doc.lang === 'en'
  const l = (zh, eng) => (en ? eng : zh)
  const themeKey = 'chaeco-docs-theme'
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const theme = document.querySelector('[data-theme-toggle]')

  const current = () => doc.dataset.theme || (system.matches ? 'dark' : 'light')
  const label = () => {
    theme.textContent = current() === 'dark' ? l('浅色', 'Light') : l('深色', 'Dark')
  }
  const apply = value => {
    if (value === 'dark' || value === 'light') doc.dataset.theme = value
    else delete doc.dataset.theme
    label()
  }
  label()
  theme.hidden = false
  theme.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark'
    const override = next === (system.matches ? 'dark' : 'light') ? null : next
    apply(override)
    try {
      if (override) localStorage.setItem(themeKey, override)
      else localStorage.removeItem(themeKey)
    } catch {
      /* Changing a theme must still work with storage blocked. */
    }
  })
  system.addEventListener?.('change', label)
  window.addEventListener('storage', event => {
    if (event.key === themeKey || event.key === null) apply(event.newValue)
  })

  const status = document.querySelector('[data-status]')
  for (const snippet of document.querySelectorAll('[data-snippet]')) {
    const button = snippet.querySelector('[data-copy]')
    const code = snippet.querySelector('code')
    let timer
    button.hidden = false
    button.addEventListener('click', async () => {
      clearTimeout(timer)
      status.textContent = ''
      try {
        await navigator.clipboard.writeText(code.textContent)
        button.textContent = l('已复制', 'Copied')
        status.textContent = l('代码已复制。', 'Code copied.')
      } catch {
        const selection = window.getSelection()
        if (!selection) return
        const range = document.createRange()
        range.selectNodeContents(code)
        selection.removeAllRanges()
        selection.addRange(range)
        button.textContent = l('已选中', 'Selected')
        status.textContent = l('已选中代码，请手动复制。', 'Code selected; copy it manually.')
      }
      timer = setTimeout(() => {
        button.textContent = l('复制', 'Copy')
      }, 2200)
    })
  }

  // Deep links to examples reveal their contents on both language pages.
  function revealHash() {
    const hash = window.location.hash.slice(1)
    const panel = document.getElementById(hash)
    if (panel?.tagName === 'DETAILS') panel.open = true
    for (const link of document.querySelectorAll('a[hreflang]')) {
      link.hash = window.location.hash
    }
  }
  revealHash()
  window.addEventListener('hashchange', revealHash)
})()
