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

  // projectUuid: put the new chat in that Claude Project. If claude.ai refuses
  // that (4xx), make it outside the project instead: an answer matters more than tidiness.
  async function createConversation(name, { projectUuid } = {}) {
    const org = await getOrgId();
    const make = (project) => {
      const uuid = crypto.randomUUID();
      return fetch(`/api/organizations/${org}/chat_conversations`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(project ? { uuid, name, project_uuid: project } : { uuid, name }),
      })
        .then(json)
        .then((conv) => conv.uuid || uuid);
    };
    if (!projectUuid) return make(null);
    try {
      return await make(projectUuid);
    } catch (e) {
      if (e.status >= 400 && e.status < 500) return make(null);
      throw e;
    }
  }

  async function getConversation(uuid) {
    const org = await getOrgId();
    return fetch(`/api/organizations/${org}/chat_conversations/${uuid}`, { credentials: "include" }).then(json);
  }

  // The Claude Project a chat belongs to, as { uuid, name }, or null.
  // Never throws: organising side chats must not get in the way of answers.
  async function projectOf(uuid) {
    try {
      // the full chat (usually already fetched while you typed) carries its project too
      let conv = await fullConv(uuid).catch(() => null);
      if (!conv || !("project_uuid" in conv || "project" in conv)) conv = await getConversation(uuid);
      const p = conv && typeof conv.project === "object" && conv.project ? conv.project : null;
      const id = (conv && conv.project_uuid) || (p && p.uuid);
      return id ? { uuid: String(id), name: (p && p.name) || null } : null;
    } catch {
      return null;
    }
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
  // attachments: text files sent along with the message, like a file you drop into claude.ai
  // ([{ name, text }]); Claude reads them as part of the message.
  async function send({ convId, prompt, parentUuid, onText, signal, attachments, model }) {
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
        attachments: (attachments || []).map((a) => ({
          file_name: a.name,
          file_type: "text/plain",
          file_size: new Blob([a.text]).size,
          extracted_content: a.text,
        })),
        files: [],
        sync_sources: [],
        rendering_mode: "messages",
        ...(model ? { model } : {}),
      }),
    });
    if (!res.ok) await json(res); // throws with status

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let text = "";
    let assistantUuid = null;
    let usedModel = model || null;

    const handle = (data) => {
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        return;
      }
      if (ev.type === "message_start" && ev.message) {
        assistantUuid = ev.message.uuid || assistantUuid;
        if (ev.message.model) usedModel = ev.message.model;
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
    return { text, assistantUuid, convId, model: usedModel };
  }

  // The whole conversation as claude.ai stores it (the branch you're looking at),
  // including the text of files you attached: [{ role, text, files: [{ name, text }] }].
  // The whole chat, fetched once and reused for a few seconds (the transcript and
  // the project both come from it, and warm() starts it while you type your question).
  const convCache = new Map(); // uuid -> { at, promise }
  function fullConv(uuid) {
    const c = convCache.get(uuid);
    if (c && Date.now() - c.at < 15000) return c.promise;
    const promise = getOrgId()
      .then((org) => fetch(`/api/organizations/${org}/chat_conversations/${uuid}?tree=True&rendering_mode=messages&render_all_tools=true`, { credentials: "include" }))
      .then(json);
    promise.catch(() => convCache.delete(uuid));
    convCache.set(uuid, { at: Date.now(), promise });
    return promise;
  }
  // Get ready for a question about this chat (called when the question box opens).
  function warm(uuid) {
    getOrgId().catch(() => {});
    if (uuid) fullConv(uuid).catch(() => {});
  }

  async function transcript(uuid) {
    const conv = await fullConv(uuid);
    const all = conv.chat_messages || [];
    const byId = new Map(all.map((m) => [m.uuid, m]));
    let branch = [];
    for (let m = byId.get(conv.current_leaf_message_uuid); m; m = byId.get(m.parent_message_uuid)) branch.push(m);
    branch.reverse();
    if (!branch.length) branch = [...all].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const textOf = (m) =>
      Array.isArray(m.content) && m.content.length
        ? m.content.filter((c) => c && c.type === "text" && c.text).map((c) => c.text).join("\n\n")
        : m.text || "";
    return branch.map((m) => ({
      role: m.sender === "assistant" ? "assistant" : "user",
      text: textOf(m),
      files: (m.attachments || []).filter((a) => a && a.extracted_content).map((a) => ({ name: a.file_name || "file", text: a.extracted_content })),
    }));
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

  window.MarginClaude = { getOrgId, createConversation, getConversation, projectOf, transcript, warm, send, renameConversation, ROOT_PARENT };
})();
