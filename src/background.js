// Margin's background worker. When a site has to be asked "by hand" (always on
// ChatGPT and Gemini; on claude.ai only if its private API fails), it keeps a helper tab
// of that site (one per project) open next to your chat, with your own login, and passes
// questions to it and answers back. A real tab is used (not a hidden frame)
// because these sites only behave normally as top-level pages.

const URLS = {
  chatgpt: "https://chatgpt.com/?temporary-chat=true",
  claude: "https://claude.ai/new?incognito=true",
  gemini: "https://gemini.google.com/app", // no temporary-chat address that we know of: saved in your Gemini activity
};
const NAMES = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };
const siteOf = (sender) => {
  const u = sender.url || sender.origin + "/";
  if (/^https:\/\/([a-z0-9-]+\.)*chatgpt\.com\//.test(u)) return "chatgpt";
  if (/^https:\/\/gemini\.google\.com\//.test(u)) return "gemini";
  return "claude";
};
const siteOfUrl = (url) => siteOf({ url });
// Only well-formed project ids get into a URL.
// (Gemini has no projects Margin asks in.)
const cleanProject = (site, p) => (site !== "gemini" && typeof p === "string" && (site === "chatgpt" ? /^g-p-[a-z0-9-]{1,120}$/i : /^[0-9a-f-]{8,64}$/i).test(p) ? p : null);
// One helper "slot" per site and project, so different projects never share a chat.
const slotKey = (site, project) => (project ? `${site}:${project}` : site);
const slotsOf = (site) => Object.entries(state).filter(([k]) => k === site || k.startsWith(site + ":")).map(([, st]) => st);
// Where the helper asks: inside the same project as your chat if there is one;
// otherwise a temporary chat, or (ChatGPT, if you chose so in the popup) a normal saved one.
// Gemini: always a new normal chat.
async function helperUrl(site, project) {
  if (site === "gemini") return URLS.gemini;
  if (site === "chatgpt") {
    if (project) return `https://chatgpt.com/g/${project}/project`;
    const { saveGptHistory } = await chrome.storage.local.get("saveGptHistory").catch(() => ({}));
    return saveGptHistory ? "https://chatgpt.com/" : URLS.chatgpt;
  }
  // Claude: always a fresh chat outside any project. In the newer Claude Projects the
  // project page is the project's own chat with Claude, and Margin must never type there.
  return URLS.claude;
}
const isTemporary = (url) => /temporary-chat=true|incognito=true/.test(url || "");
// per slot: which tab is the helper, which address it opened, and which bubble's chat it currently holds
let state = Object.fromEntries(Object.keys(URLS).map((site) => [site, { workerTabId: null, heldKey: null, url: null }]));
const IDLE_MINUTES = 10;
const ready = new Map(); // tabId -> { promise, resolve }
let queue = Promise.resolve();

const loadState = chrome.storage.session
  .get("helpers")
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
  st.url = url;
  saveState();
  const r = readyFor(st.workerTabId);
  const ok = await Promise.race([r.promise, new Promise((res) => setTimeout(() => res({ ok: false, timeout: true }), 40000))]);
  const name = NAMES[siteOfUrl(url)];
  if (!ok || !ok.ok) throw new Error(ok && ok.timeout ? `${name} took too long to open in the helper tab.` : `${name} didn't load in the helper tab. Are you logged in?`);
}

// A question has to fit in a link for ?q=: keep the answer it's about (marked in the
// conversation) and drop the rest of the conversation.
function fitForUrl(prompt, limit = 7000) {
  let p = String(prompt || "");
  const fits = (x) => encodeURIComponent(x).length <= limit;
  const m = p.match(/<conversation>\n([\s\S]*?)\n<\/conversation>/);
  if (m && !fits(p)) {
    const marked = m[1].split(/\n(?=## )/).find((x) => x.includes("← THE ANSWER")) || m[1].slice(-4000);
    let keep = marked.length;
    const make = (n) => p.replace(m[1], `[… earlier messages left out …]\n\n${marked.slice(0, n)}${n < marked.length ? " […]" : ""}`);
    while (keep > 200 && !fits(make(keep))) keep = Math.floor(keep * 0.7);
    p = make(keep);
  }
  while (!fits(p) && p.length > 200) p = p.slice(0, Math.floor(p.length * 0.85));
  return p;
}

function relay(tabId, msg) {
  chrome.tabs.sendMessage(tabId, msg).catch(() => {});
}

async function ask(msg, originTab, site) {
  await loadState;
  chrome.alarms.create("helper-idle", { delayInMinutes: IDLE_MINUTES }); // pushed back on every question
  const project = cleanProject(site, msg.project);
  const slot = slotKey(site, project);
  const st = (state[slot] = state[slot] || { workerTabId: null, heldKey: null, url: null });
  const url = await helperUrl(site, project);
  const reuse = st.heldKey === msg.key && st.url === url && (await tabAlive(st.workerTabId));
  if (!reuse) await freshChat(st, url, originTab);
  const workerTabId = st.workerTabId;
  st.heldKey = msg.key;
  saveState();
  // The helper tab streams progress back to us; we forward it to the page that asked.
  await new Promise((resolve) => {
    const listener = (m, sender) => {
      if (!sender.tab || sender.tab.id !== workerTabId || m.type !== "gpt-progress" || m.reqId !== msg.reqId) return;
      if (m.needUrl) {
        // ChatGPT's chat box wouldn't send: open the question as a link instead, which ChatGPT sends by itself.
        const sep = url.includes("?") ? "&" : "?";
        freshChat(st, `${url}${sep}q=${encodeURIComponent(fitForUrl(msg.fullPrompt || msg.prompt))}`, originTab)
          .then(() => {
            st.url = url;
            st.heldKey = msg.key;
            saveState();
            relay(workerTabId, { type: "gpt-do-wait", reqId: msg.reqId, wantUrl: !isTemporary(url) });
          })
          .catch((e) => listener({ type: "gpt-progress", reqId: msg.reqId, error: `ChatGPT got stuck sending your question (${m.details}; ${e.message})` }, sender));
        return;
      }
      relay(originTab.id, m.done && isTemporary(st.url) ? { ...m, chatUrl: null } : m);
      if (m.done || m.error) {
        chrome.runtime.onMessage.removeListener(listener);
        if (m.error) st.heldKey = null;
        resolve();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    relay(workerTabId, { type: "gpt-do-ask", reqId: msg.reqId, prompt: reuse ? msg.prompt : msg.fullPrompt, wantUrl: !isTemporary(url) });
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
      // this page's project's helper tab first, else any helper tab of the site
      const site = siteOf(sender);
      const mine = state[slotKey(site, cleanProject(site, msg.project))];
      for (const st of [mine, ...slotsOf(site)]) {
        if (st && (await tabAlive(st.workerTabId))) {
          await chrome.tabs.update(st.workerTabId, { active: true });
          return reply({ shown: true });
        }
      }
      reply({ shown: false });
    });
    return true;
  }
  if (msg.type === "gpt-forget") {
    for (const st of slotsOf(siteOf(sender))) {
      if (st.heldKey === msg.key) {
        st.heldKey = null;
        saveState();
      }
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

// Close the helper tabs after a while without questions, so they don't pile up.
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== "helper-idle") return;
  await loadState;
  for (const st of Object.values(state)) {
    if (st.workerTabId != null && (await tabAlive(st.workerTabId))) {
      try {
        const tab = await chrome.tabs.get(st.workerTabId);
        if (!tab.active) await chrome.tabs.remove(st.workerTabId); // never close it while you're looking at it
      } catch {}
    }
  }
});

// ---------- update check ----------
// Margin is installed from a zip, so the browser can't update it. Once in a
// while it asks GitHub for the newest release and tells you if there is one.
const RELEASES = "https://api.github.com/repos/fakitson/margin/releases/latest";
const newer = (a, b) => {
  const pa = String(a).replace(/^v/, "").split(".").map(Number);
  const pb = String(b).replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};
async function status(force) {
  const version = chrome.runtime.getManifest().version;
  let { upd } = await chrome.storage.local.get("upd").catch(() => ({}));
  if (force || !upd || Date.now() - upd.checkedAt > 12 * 3600 * 1000) {
    try {
      const r = await fetch(RELEASES, { headers: { accept: "application/vnd.github+json" } });
      if (r.ok) {
        const j = await r.json();
        upd = { latest: j.tag_name, url: j.html_url, checkedAt: Date.now() };
        chrome.storage.local.set({ upd });
      }
    } catch {
      /* offline or rate-limited: try again later */
    }
  }
  const latest = upd && upd.latest;
  return { version, latest, updateUrl: upd && upd.url, updateAvailable: !!latest && newer(latest, version) };
}
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg && msg.type === "margin-settings") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg && msg.type === "margin-status") {
    status(msg.force).then(reply);
    return true;
  }
});

// First install: open a one-screen welcome (the settings page with a short "how to start").
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("src/popup.html#welcome") }).catch(() => {});
});
