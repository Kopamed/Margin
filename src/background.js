// Margin's background worker. When a site has to be asked "by hand" (always on
// ChatGPT; on claude.ai only if its private API fails), it keeps one helper tab
// of that site open next to your chat, with your own login, and passes
// questions to it and answers back. A real tab is used (not a hidden frame)
// because these sites only behave normally as top-level pages.

const URLS = {
  chatgpt: "https://chatgpt.com/?temporary-chat=true",
  claude: "https://claude.ai/new?incognito=true",
};
const siteOf = (sender) => (/^https:\/\/([a-z0-9-]+\.)*chatgpt\.com\//.test(sender.url || sender.origin + "/") ? "chatgpt" : "claude");
// per site: which tab is the helper, and which bubble's chat it currently holds
let state = { chatgpt: { workerTabId: null, heldKey: null }, claude: { workerTabId: null, heldKey: null } };
const ready = new Map(); // tabId -> { promise, resolve }
let queue = Promise.resolve();

const loadState = chrome.storage.session
  .get("gpt")
  .then((r) => r.helpers && (state = { ...state, ...r.helpers }))
  .catch(() => {});
const saveState = () => chrome.storage.session.set({ helpers: state }).catch(() => {});

function readyFor(tabId) {
  let r = ready.get(tabId);
  if (!r) {
    r = {};
    r.promise = new Promise((res) => (r.resolve = res));
    ready.set(tabId, r);
  }
  return r;
}

async function tabAlive(id) {
  if (id == null) return false;
  try {
    await chrome.tabs.get(id);
    return true;
  } catch {
    return false;
  }
}

// Load a fresh temporary chat in the helper tab (creating the tab if needed).
async function freshChat(st, url, originTab) {
  const alive = await tabAlive(st.workerTabId);
  ready.delete(st.workerTabId);
  if (alive) {
    readyFor(st.workerTabId);
    await chrome.tabs.update(st.workerTabId, { url });
  } else {
    const tab = await chrome.tabs.create({
      url,
      active: false,
      windowId: originTab.windowId,
      index: originTab.index + 1,
    });
    st.workerTabId = tab.id;
    readyFor(tab.id);
  }
  st.heldKey = null;
  saveState();
  const r = readyFor(st.workerTabId);
  const ok = await Promise.race([r.promise, new Promise((res) => setTimeout(() => res({ ok: false, timeout: true }), 40000))]);
  const name = url.includes("chatgpt") ? "ChatGPT" : "Claude";
  if (!ok || !ok.ok) throw new Error(ok && ok.timeout ? `${name} took too long to open in the helper tab.` : `${name} didn't load in the helper tab. Are you logged in?`);
}

function relay(tabId, msg) {
  chrome.tabs.sendMessage(tabId, msg).catch(() => {});
}

async function ask(msg, originTab, site) {
  await loadState;
  const st = state[site];
  const reuse = st.heldKey === msg.key && (await tabAlive(st.workerTabId));
  if (!reuse) await freshChat(st, URLS[site], originTab);
  const workerTabId = st.workerTabId;
  st.heldKey = msg.key;
  saveState();
  // The helper tab streams progress back to us; we forward it to the page that asked.
  await new Promise((resolve) => {
    const listener = (m, sender) => {
      if (!sender.tab || sender.tab.id !== workerTabId || m.type !== "gpt-progress" || m.reqId !== msg.reqId) return;
      relay(originTab.id, m);
      if (m.done || m.error) {
        chrome.runtime.onMessage.removeListener(listener);
        if (m.error) st.heldKey = null;
        resolve();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    relay(workerTabId, { type: "gpt-do-ask", reqId: msg.reqId, prompt: reuse ? msg.prompt : msg.fullPrompt });
    setTimeout(() => {
      chrome.runtime.onMessage.removeListener(listener);
      resolve();
    }, 300000);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !msg.type) return;
  if (msg.type === "gpt-role") {
    loadState.then(() => reply({ worker: !!sender.tab && Object.values(state).some((st) => st.workerTabId === sender.tab.id) }));
    return true;
  }
  if (msg.type === "gpt-ready" && sender.tab) {
    readyFor(sender.tab.id).resolve({ ok: msg.ok });
    return;
  }
  if (msg.type === "gpt-ask" && sender.tab) {
    const origin = sender.tab;
    queue = queue
      .then(() => ask(msg, origin, siteOf(sender)))
      .catch((e) => relay(origin.id, { type: "gpt-progress", reqId: msg.reqId, error: e.message || String(e) }));
    reply({ queued: true });
    return;
  }
  if (msg.type === "gpt-show") {
    loadState.then(async () => {
      const st = state[siteOf(sender)];
      if (await tabAlive(st.workerTabId)) {
        await chrome.tabs.update(st.workerTabId, { active: true });
        reply({ shown: true });
      } else reply({ shown: false });
    });
    return true;
  }
  if (msg.type === "gpt-forget") {
    const st = state[siteOf(sender)];
    if (st.heldKey === msg.key) {
      st.heldKey = null;
      saveState();
    }
  }
});

chrome.tabs.onRemoved.addListener((id) => {
  for (const st of Object.values(state)) {
    if (st.workerTabId === id) {
      st.workerTabId = null;
      st.heldKey = null;
      saveState();
    }
  }
  ready.delete(id);
});
