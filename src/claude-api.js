// Margin: talks to claude.ai exactly like the claude.ai web app does, from inside
// your own logged-in tab. No API key, no server, nothing leaves your browser
// except requests to claude.ai itself.
//
// NOTE: these are claude.ai's private web endpoints, not a public API. They can
// change without notice. Everything that depends on them lives in this file so
// a fix is one small PR.

(() => {
  const ROOT_PARENT = "00000000-0000-4000-8000-000000000000";
  // Firefox runs content-script fetches as the extension; content.fetch runs them as the page (with your login).
  // eslint-disable-next-line no-undef
  const fetch = typeof content !== "undefined" && content && content.fetch ? content.fetch.bind(content) : window.fetch.bind(window);
  let orgPromise = null;

  async function json(res) {
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(`claude.ai answered ${res.status}`);
      err.status = res.status;
      err.body = body.slice(0, 500);
      throw err;
    }
    return res.json();
  }

  function getOrgId() {
    if (!orgPromise) {
      orgPromise = fetch("/api/organizations", { credentials: "include" })
        .then(json)
        .then((orgs) => {
          if (!Array.isArray(orgs) || !orgs.length) throw new Error("No claude.ai organization found. Are you logged in?");
          const cookie = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/);
          const active = cookie && orgs.find((o) => o.uuid === decodeURIComponent(cookie[1]));
          const chatOrg = orgs.find((o) => (o.capabilities || []).includes("chat"));
          return (active || chatOrg || orgs[0]).uuid;
        })
        .catch((e) => {
          orgPromise = null;
          throw e;
        });
    }
    return orgPromise;
  }

  async function createConversation(name) {
    const org = await getOrgId();
    const uuid = crypto.randomUUID();
    const conv = await fetch(`/api/organizations/${org}/chat_conversations`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uuid, name }),
    }).then(json);
    return conv.uuid || uuid;
  }

  async function lastAssistantUuid(convId) {
    const org = await getOrgId();
    const conv = await fetch(
      `/api/organizations/${org}/chat_conversations/${convId}?tree=True&rendering_mode=messages`,
      { credentials: "include" }
    ).then(json);
    const msgs = (conv.chat_messages || []).filter((m) => m.sender === "assistant");
    msgs.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return msgs.length ? msgs[msgs.length - 1].uuid : null;
  }

  // Streams one message into a conversation. onText(fullTextSoFar) is called as
  // tokens arrive. Resolves with { text, assistantUuid }.
  async function send({ convId, prompt, parentUuid, onText, signal }) {
    const org = await getOrgId();
    const res = await fetch(`/api/organizations/${org}/chat_conversations/${convId}/completion`, {
      method: "POST",
      credentials: "include",
      signal,
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({
        prompt,
        parent_message_uuid: parentUuid || ROOT_PARENT,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale: navigator.language || "en-US",
        attachments: [],
        files: [],
        sync_sources: [],
        rendering_mode: "messages",
      }),
    });
    if (!res.ok) await json(res); // throws with status

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let text = "";
    let assistantUuid = null;

    const handle = (data) => {
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        return;
      }
      if (ev.type === "message_start" && ev.message) {
        assistantUuid = ev.message.uuid || assistantUuid;
      } else if (ev.type === "content_block_delta" && ev.delta && typeof ev.delta.text === "string") {
        text += ev.delta.text;
      } else if (typeof ev.completion === "string") {
        text += ev.completion; // older stream format
      } else if (ev.type === "error" || ev.error) {
        const e = new Error((ev.error && (ev.error.message || ev.error.type)) || "claude.ai stream error");
        e.status = 500;
        throw e;
      } else {
        return;
      }
      onText && onText(text);
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = chunk
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data) handle(data);
      }
    }
    if (!assistantUuid) {
      try {
        assistantUuid = await lastAssistantUuid(convId);
      } catch {
        /* follow-ups will start a fresh branch instead */
      }
    }
    return { text, assistantUuid };
  }

  async function renameConversation(convId, name) {
    const org = await getOrgId();
    await fetch(`/api/organizations/${org}/chat_conversations/${convId}`, {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => {});
  }

  window.MarginClaude = { getOrgId, createConversation, send, renameConversation, ROOT_PARENT };
})();
