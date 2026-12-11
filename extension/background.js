// Runs the scan so it survives the popup closing. State lives in
// chrome.storage.local under "scan":
//   { id, state: 'running' | 'done' | 'error', n, stopping, stoppingAt, startedAt, finishedAt, result, error }
// result.stopped = true means the user pressed Stop and result holds a partial list.
//
// Every write goes through one queue (writeScan), so two writes can't
// interleave their read and write and put an old state back. Progress and
// "stopping" updates only apply while that same scan is still running: a late
// one can't turn a finished scan back into "Stopping…".
importScripts('scraper.js');

const ORDERS_URL = 'https://www.ubereats.com/ca/orders';
const ORDERS_RE = /^https:\/\/www\.ubereats\.com\/[^?#]*orders/;
const LOGIN_MSG = 'Please Login and open the orders !!';
const STOPPED_EMPTY_MSG = 'Scan stopped before any orders were read.';
let running = false;
let scanTabId = null;
let scanId = 0;
let stopRequested = false;

let writeQueue = Promise.resolve();
// update(scan) returns the new state, or undefined to leave it unchanged.
function writeScan(update) {
  writeQueue = writeQueue.then(async () => {
    const { scan } = await chrome.storage.local.get('scan');
    const next = update(scan);
    if (next) await chrome.storage.local.set({ scan: next });
  }).catch(() => {});
  return writeQueue;
}
const setScan = (patch) => writeScan((scan) => ({ ...(scan || {}), ...patch }));
// Only while scan `id` is still running.
const patchRunning = (id, patch) =>
  writeScan((scan) => (scan && scan.id === id && scan.state === 'running' ? { ...scan, ...patch } : undefined));

class StoppedEarly extends Error {}

async function stopScan() {
  if (!running) {
    // Nothing running here (e.g. Chrome restarted this worker mid-scan):
    // clear the stale "running" state so the popup isn't stuck.
    await writeScan((scan) => (scan && scan.state === 'running'
      ? { ...scan, state: 'error', stopping: false, finishedAt: Date.now(), error: STOPPED_EMPTY_MSG } : undefined));
    return;
  }
  stopRequested = true;
  await patchRunning(scanId, { stopping: true, stoppingAt: Date.now() });
  // The scan runs in the page's main world and checks this flag before each page.
  if (scanTabId != null) {
    await chrome.scripting.executeScript({
      target: { tabId: scanTabId },
      world: 'MAIN',
      func: () => {
        window.__uberSpendStop = true;
        if (window.__uberSpendAbort) window.__uberSpendAbort(); // cancel the page being fetched
      },
    }).catch(() => {}); // tab gone or not injected yet: the checks below catch it
  }
}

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
  let dashboardOpened = false;
  running = true;
  scanTabId = tabId;
  stopRequested = false;
  const id = ++scanId;
  await writeScan(() => ({ id, state: 'running', n: 0, startedAt: Date.now() }));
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
    dashboardOpened = await openDashboard(tabId);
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
  // With results, the dashboard tab is the "done" signal. Otherwise (error, or
  // stopped before any orders) bring the popup back to say why. Chrome only
  // allows that while a Chrome window is focused; else the badge is the signal.
  if (dashboardOpened) return;
  try { await chrome.action.openPopup(); } catch (e) { /* badge stays */ }
}

// Opens the dashboard next to the scanned tab, or brings an already open
// dashboard tab forward (it redraws itself from storage). Returns true if a
// dashboard tab is showing.
const DASHBOARD_URL = chrome.runtime.getURL('dashboard.html');
async function openDashboard(scannedTabId) {
  const { dashTabId } = await chrome.storage.session.get('dashTabId');
  if (dashTabId != null) {
    try {
      const t = await chrome.tabs.get(dashTabId);
      // tab.url is hidden without the "tabs" permission, except for pages we can read
      if (!t.url || t.url.startsWith(DASHBOARD_URL)) {
        await chrome.tabs.update(dashTabId, { active: true });
        await chrome.windows.update(t.windowId, { focused: true });
        return true;
      }
    } catch (e) { /* closed: open a new one */ }
  }
  try {
    const at = await chrome.tabs.get(scannedTabId).catch(() => null);
    const t = await chrome.tabs.create({
      url: DASHBOARD_URL,
      ...(at ? { windowId: at.windowId, index: at.index + 1 } : {}),
    });
    await chrome.storage.session.set({ dashTabId: t.id });
    return true;
  } catch (e) {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'openDashboard') openDashboard(msg.tabId);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'start') startScan(msg.tabId);
  else if (msg.type === 'stop') stopScan();
  // Progress arrives every page (~2s), which also keeps this worker alive.
  // A late one (after the scan finished) is dropped by patchRunning.
  else if (msg.type === 'progress' && sender.tab && running) patchRunning(scanId, { n: msg.n });
});
