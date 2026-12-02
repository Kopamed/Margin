// Margin's background worker. On ChatGPT it keeps one helper tab open next to
// your chat, opened as a *temporary chat* with your own login, and passes
// questions to it and answers back. A real tab is used (not a hidden frame)
// because ChatGPT only behaves normally as a top-level page.

const GPT_URL = "https://chatgpt.com/?temporary-chat=true";
let state = { workerTabId: null, heldKey: null }; // heldKey: which bubble's chat the tab holds
const ready = new Map(); // tabId -> { promise, resolve }
let queue = Promise.resolve();

const loadState = chrome.storage.session
  .get("gpt")
  .then((r) => r.gpt && (state = r.gpt))
  .catch(() => {});
const saveState = () => chrome.storage.session.set({ gpt: state }).catch(() => {});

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
async function freshChat(originTab) {
  const alive = await tabAlive(state.workerTabId);
  ready.delete(state.workerTabId);
  if (alive) {
    readyFor(state.workerTabId);
    await chrome.tabs.update(state.workerTabId, { url: GPT_URL });
  } else {
    const tab = await chrome.tabs.create({
      url: GPT_URL,
      active: false,
      windowId: originTab.windowId,
      index: originTab.index + 1,
    });
    state.workerTabId = tab.id;
    readyFor(tab.id);
  }
  state.heldKey = null;
  saveState();
  const r = readyFor(state.workerTabId);
  const ok = await Promise.race([r.promise, new Promise((res) => setTimeout(() => res({ ok: false, timeout: true }), 40000))]);
  if (!ok || !ok.ok) throw new Error(ok && ok.timeout ? "ChatGPT took too long to open in the helper tab." : "ChatGPT didn't load in the helper tab. Are you logged in?");
}

function relay(tabId, msg) {
  chrome.tabs.sendMessage(tabId, msg).catch(() => {});
}

async function ask(msg, originTab) {
  await loadState;
  const reuse = state.heldKey === msg.key && (await tabAlive(state.workerTabId));
  if (!reuse) await freshChat(originTab);
  const workerTabId = state.workerTabId;
  state.heldKey = msg.key;
  saveState();
  // The helper tab streams progress back to us; we forward it to the page that asked.
  await new Promise((resolve) => {
    const listener = (m, sender) => {
      if (!sender.tab || sender.tab.id !== workerTabId || m.type !== "gpt-progress" || m.reqId !== msg.reqId) return;
      relay(originTab.id, m);
      if (m.done || m.error) {
        chrome.runtime.onMessage.removeListener(listener);
        if (m.error) state.heldKey = null;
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
    loadState.then(() => reply({ worker: !!sender.tab && sender.tab.id === state.workerTabId }));
    return true;
  }
  if (msg.type === "gpt-ready" && sender.tab) {
    readyFor(sender.tab.id).resolve({ ok: msg.ok });
    return;
  }
  if (msg.type === "gpt-ask" && sender.tab) {
    const origin = sender.tab;
    queue = queue
      .then(() => ask(msg, origin))
      .catch((e) => relay(origin.id, { type: "gpt-progress", reqId: msg.reqId, error: e.message || String(e) }));
    reply({ queued: true });
    return;
  }
  if (msg.type === "gpt-show") {
    loadState.then(async () => {
      if (await tabAlive(state.workerTabId)) {
        await chrome.tabs.update(state.workerTabId, { active: true });
        reply({ shown: true });
      } else reply({ shown: false });
    });
    return true;
  }
  if (msg.type === "gpt-forget" && state.heldKey === msg.key) {
    state.heldKey = null;
    saveState();
  }
});

chrome.tabs.onRemoved.addListener((id) => {
  if (id === state.workerTabId) {
    state = { workerTabId: null, heldKey: null };
    saveState();
  }
  ready.delete(id);
});
