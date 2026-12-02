// Toolbar popup: on/off per site, ChatGPT history choice, version and update notice, links.
const $ = (id) => document.getElementById(id);
const DEFAULTS = { claude: true, chatgpt: true, gemini: true };

chrome.storage.local.get("enabled").then(({ enabled }) => {
  const on = { ...DEFAULTS, ...(enabled || {}) };
  for (const site of Object.keys(DEFAULTS)) {
    $(site).checked = on[site];
    $(site).onchange = () => {
      on[site] = $(site).checked;
      chrome.storage.local.set({ enabled: on });
    };
  }
});

// Double-tap shortcut for the notes (Ctrl by default)
// opened as its own tab (Settings): show it as a centred card
if (window.innerWidth > 500) document.body.classList.add("page");
// opened right after installing: say what Margin does and where to start
if (location.hash === "#welcome") document.body.classList.add("welcome");
chrome.storage.local.get("hotkey").then(({ hotkey }) => {
  $("hotkey").value = hotkey || "Control";
  $("hotkey").onchange = () => chrome.storage.local.set({ hotkey: $("hotkey").value });
});

// Default answer length and claude.ai model
chrome.storage.local.get(["length", "model"]).then(({ length, model }) => {
  $("length").value = String(Number.isInteger(length) ? length : 1);
  $("length").onchange = () => chrome.storage.local.set({ length: Number($("length").value) });
  $("model").value = model || "";
  $("model").onchange = () => chrome.storage.local.set({ model: $("model").value });
});

// Colour-coding (off by default)
chrome.storage.local.get("colors").then(({ colors }) => {
  $("colors").checked = !!colors;
  $("colors").onchange = () => chrome.storage.local.set({ colors: $("colors").checked });
});

// ChatGPT side chats: temporary (default) or saved in your history
chrome.storage.local.get("saveGptHistory").then(({ saveGptHistory }) => {
  $("saveGptHistory").checked = !!saveGptHistory;
  $("saveGptHistory").onchange = () => chrome.storage.local.set({ saveGptHistory: $("saveGptHistory").checked });
});

chrome.runtime.sendMessage({ type: "margin-status" }).then((s) => {
  if (!s) return;
  $("ver").textContent = `v${s.version}`;
  const body = `Margin v${s.version}\nBrowser: ${navigator.userAgent}\n\nWhat happened:\n`;
  $("issue").href = `https://github.com/fakitson/margin/issues/new?body=${encodeURIComponent(body)}`;
  if (s.updateAvailable) {
    const u = $("upd");
    u.style.display = "block";
    const a = document.createElement("a");
    a.href = /^https:\/\/github\.com\//.test(s.updateUrl || "") ? s.updateUrl : "https://github.com/fakitson/margin/releases";
    a.target = "_blank";
    a.textContent = `${s.latest} is out. Get it →`;
    const small = document.createElement("small");
    small.textContent = "Unzip over your Margin folder, then click ↻ on Margin in the extensions page.";
    u.replaceChildren(a, small);
  }
});

// Mac keyboards call Alt "Option" (⌥)
if (/Mac/i.test(navigator.platform || navigator.userAgent)) for (const k of document.querySelectorAll("kbd")) if (k.textContent === "Alt") k.textContent = "⌥ Option";
