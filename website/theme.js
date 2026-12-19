// Apply an explicit preference before the page stylesheet paints. Otherwise follow the OS.
try {
  const preference = localStorage.getItem('chaeco-docs-theme')
  if (preference === 'light' || preference === 'dark') {
    document.documentElement.dataset.theme = preference
  }
} catch {
  /* Use the OS preference when storage is unavailable. */
}
