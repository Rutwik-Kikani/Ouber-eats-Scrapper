// Runs the scan so it survives the popup closing. State lives in
// chrome.storage.local under "scan":
//   { state: 'running' | 'done' | 'error', n, startedAt, finishedAt, result, error }
importScripts('scraper.js');

const ORDERS_URL = 'https://www.ubereats.com/ca/orders';
const ORDERS_RE = /^https:\/\/www\.ubereats\.com\/[^?#]*orders/;
const LOGIN_MSG = 'Please Login and open the orders !!';
let running = false;

const setScan = (patch) =>
  chrome.storage.local.get('scan').then(({ scan }) => chrome.storage.local.set({ scan: { ...(scan || {}), ...patch } }));

function waitForLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function startScan(tabId) {
  if (running) return;
  running = true;
  await chrome.storage.local.set({ scan: { state: 'running', n: 0, startedAt: Date.now() } });
  chrome.action.setBadgeText({ text: '…' });
  chrome.action.setBadgeBackgroundColor({ color: '#666' });
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!ORDERS_RE.test(tab.url || '')) {
      await chrome.tabs.update(tabId, { url: ORDERS_URL });
      await waitForLoad(tabId);
      await new Promise((r) => setTimeout(r, 2500)); // let the list render
    }
    // Signed out, Uber redirects to its login site, which this extension
    // can't (and shouldn't) read: tab.url is then hidden or points elsewhere.
    if (!ORDERS_RE.test((await chrome.tabs.get(tabId)).url || '')) throw new Error(LOGIN_MSG);
    await chrome.scripting.executeScript({ target: { tabId }, files: ['relay.js'] });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: scrapeUberEatsOrders,
    });
    if (!result || !result.orders.length) throw new Error(LOGIN_MSG);
    delete result.sample;
    await setScan({ state: 'done', finishedAt: Date.now(), result });
    chrome.action.setBadgeText({ text: '✓' });
    chrome.action.setBadgeBackgroundColor({ color: '#06c167' });
  } catch (e) {
    // Chrome's "Cannot access contents of the page ... must request permission"
    // means the tab isn't on ubereats.com (e.g. the login page).
    const msg = /cannot access|must request permission|no tab with id/i.test(e.message) ? LOGIN_MSG : e.message;
    await setScan({ state: 'error', finishedAt: Date.now(), error: msg });
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#d33' });
  } finally {
    running = false;
  }
  // Bring the popup back. Chrome only allows this while a Chrome window is
  // focused; otherwise the badge is the signal.
  try { await chrome.action.openPopup(); } catch (e) { /* badge stays */ }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'start') startScan(msg.tabId);
  // Progress arrives every page (~2s), which also keeps this worker alive.
  else if (msg.type === 'progress' && sender.tab) setScan({ n: msg.n });
});
