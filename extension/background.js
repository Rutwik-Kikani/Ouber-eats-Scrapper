// Runs the scan so it survives the popup closing. State lives in
// chrome.storage.local under "scan":
//   { state: 'running' | 'done' | 'error', n, stopping, startedAt, finishedAt, result, error }
// result.stopped = true means the user pressed Stop and result holds a partial list.
importScripts('scraper.js');

const ORDERS_URL = 'https://www.ubereats.com/ca/orders';
const ORDERS_RE = /^https:\/\/www\.ubereats\.com\/[^?#]*orders/;
const LOGIN_MSG = 'Please Login and open the orders !!';
const STOPPED_EMPTY_MSG = 'Scan stopped before any orders were read.';
let running = false;
let scanTabId = null;
let stopRequested = false;

class StoppedEarly extends Error {}

async function stopScan() {
  if (!running) {
    // Nothing running here (e.g. Chrome restarted this worker mid-scan):
    // clear the stale "running" state so the popup isn't stuck.
    const { scan } = await chrome.storage.local.get('scan');
    if (scan && scan.state === 'running') await setScan({ state: 'error', stopping: false, finishedAt: Date.now(), error: STOPPED_EMPTY_MSG });
    return;
  }
  stopRequested = true;
  await setScan({ stopping: true });
  // The scan runs in the page's main world and checks this flag before each page.
  if (scanTabId != null) {
    await chrome.scripting.executeScript({
      target: { tabId: scanTabId },
      world: 'MAIN',
      func: () => { window.__uberSpendStop = true; },
    }).catch(() => {}); // tab gone or not injected yet: the checks below catch it
  }
}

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
  scanTabId = tabId;
  stopRequested = false;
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
    if (stopRequested) throw new StoppedEarly(STOPPED_EMPTY_MSG); // stopped while the page loaded
    if (!ORDERS_RE.test((await chrome.tabs.get(tabId)).url || '')) throw new Error(LOGIN_MSG);
    await chrome.scripting.executeScript({ target: { tabId }, files: ['relay.js'] });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: scrapeUberEatsOrders,
    });
    if (result && result.stopped && !result.orders.length) throw new StoppedEarly(STOPPED_EMPTY_MSG);
    if (!result || !result.orders.length) throw new Error(LOGIN_MSG);
    delete result.sample;
    await setScan({ state: 'done', stopping: false, finishedAt: Date.now(), result });
    chrome.action.setBadgeText({ text: '✓' });
    chrome.action.setBadgeBackgroundColor({ color: '#06c167' });
  } catch (e) {
    // Chrome's "Cannot access contents of the page ... must request permission"
    // means the tab isn't on ubereats.com (e.g. the login page).
    const msg = e instanceof StoppedEarly ? e.message
      : /cannot access|must request permission|no tab with id/i.test(e.message) ? LOGIN_MSG : e.message;
    await setScan({ state: 'error', stopping: false, finishedAt: Date.now(), error: msg });
    chrome.action.setBadgeText({ text: e instanceof StoppedEarly ? '' : '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#d33' });
  } finally {
    running = false;
    scanTabId = null;
  }
  // Bring the popup back. Chrome only allows this while a Chrome window is
  // focused; otherwise the badge is the signal.
  try { await chrome.action.openPopup(); } catch (e) { /* badge stays */ }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'start') startScan(msg.tabId);
  else if (msg.type === 'stop') stopScan();
  // Progress arrives every page (~2s), which also keeps this worker alive.
  else if (msg.type === 'progress' && sender.tab) setScan({ n: msg.n });
});
