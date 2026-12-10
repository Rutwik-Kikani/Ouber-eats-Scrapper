// Injected in the extension's isolated world: forwards progress posted by the
// scraper (which runs in the page's main world) to the background worker.
if (!window.__uberSpendRelay) {
  window.__uberSpendRelay = true;
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.source === 'uber-spend') {
      chrome.runtime.sendMessage(e.data).catch(() => {});
    }
  });
}
