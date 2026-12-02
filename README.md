<div align="center">

<img src="icons/128.png" width="72" alt="">

# Margin

**Tap any line of a Claude answer. Ask about just that line. Get a short answer pinned right next to it.**

A free, open-source Chrome extension for studying with Claude, built for long derivations where one confusing step shouldn't cost you the whole page.

<img src="docs/demo.gif" alt="Hovering a line in a Claude answer, tapping +, asking 'Where does the minus sign come from?' and getting a short note pinned beside the equation" width="900">

</div>

## Why

You ask Claude for a derivation. It gives you 40 lines. Line 6 makes no sense.

In a normal chat you scroll to the bottom, paste the line, explain which one you mean, and Claude answers with *another* 40 lines. Do that three times and the original answer is lost somewhere far above.

Margin works like pen and paper instead:

- **Hover any line → tap `+` → ask.** Equations, list items, table rows, code blocks, anything.
- **Short answers, right where you asked.** They land as a note in the margin, wired to the exact line, not as a new wall of text at the bottom.
- **Branch as much as you want.** Every line gets its own note, every note can take follow-ups. All your trains of thought stay visible on the same page.
- **Select a few words** instead of a whole line, and an *Ask about this* chip appears.

## Zero setup

- **Uses your own claude.ai login.** No API key, no account, no server. If you can chat on claude.ai, Margin works.
- **Uses your own subscription.** Questions go through your logged-in claude.ai tab, exactly like typing them yourself (they count toward your normal usage).
- **Everything stays in your account.** Margin keeps one side chat per conversation, called `✎ Margin notes · <your chat title>`, in your normal Claude history. Each line you ask about is its own branch there, and the `↗` button on a note opens it.
- **Your main chat stays clean.** Nothing is added to the conversation you're studying. (Want it there anyway? Every note has *Ask in the main chat*, which drops a proper quote into the chat box for you.)
- **Math renders properly** (KaTeX bundled), and notes follow light and dark mode.
- **Notes are remembered** per chat in your browser, so they're still there tomorrow.

## Install

> Chrome Web Store listing coming soon. Until then it takes 30 seconds:

1. [Download the latest `margin.zip`](../../releases/latest) and unzip it.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. Open any chat on [claude.ai](https://claude.ai), hover a line, tap **+**.

Works in Chrome, Edge, Brave, Arc and other Chromium browsers.

## Screenshots

| Wide screen: notes in the margin | Laptop screen: notes open inline, like writing into the page |
| --- | --- |
| <img src="docs/margin.png" alt="Two margin notes wired to their lines"> | <img src="docs/inline.png" alt="A note opened inline under a boundary-condition line"> |
| **Ask about exactly one line** | **Dark mode** |
| <img src="docs/ask.png" alt="The inline composer with quick questions"> | <img src="docs/dark.png" alt="Margin notes in dark mode"> |

*Screenshots are from the offline test page in `test/`, which mimics a chat so the extension can be tested without an account.*

## How it works

```
your claude.ai tab
 ├─ the chat you're reading          (untouched)
 └─ Margin (content script)
     ├─ finds the lines of each answer and shows the + button
     ├─ sends your question + the answer + the exact line
     │    to claude.ai's own web endpoints, with your existing session
     └─ streams the reply into a note pinned to that line
```

- `src/content.js`: the UI (hover button, notes, wires, layout) and everything that knows about claude.ai's page.
- `src/claude-api.js`: the only file that talks to claude.ai.
- `src/ui-css.js`: styles, isolated in a shadow root so they never clash with claude.ai.

The prompt for each note asks Claude for a margin-sized reply (about 120 words, focused only on that line). Follow-ups continue the same branch, so Claude remembers what you already asked about that line.

## Honest limits

- **claude.ai has no public API for this.** Margin uses the same private endpoints the claude.ai website uses. If Anthropic changes them, Margin can break until it's updated. All of that code is in one small file (`src/claude-api.js`) so fixes are quick. Please [open an issue](../../issues) if something stops working.
- **Side chats show up in your history.** That's on purpose (it's what keeps everything in your account), but you'll see one extra chat per conversation you annotate.
- **Notes live in this browser.** They're saved locally per chat, not synced across devices yet. The answers themselves are always in your claude.ai side chat.
- **Claude only for now.** ChatGPT support is next on the list.

## Develop

```bash
git clone https://github.com/fakitson/margin && cd margin
# load the folder as an unpacked extension, then edit and hit reload in chrome://extensions
node test/e2e.mjs            # end-to-end test in real Chromium against a mock claude.ai (needs Playwright)
node test/e2e.mjs --record   # same, and records test/out/demo.webm
npm run zip                  # builds margin.zip for a release
```

The e2e test loads the real extension, serves a stand-in chat page at `https://claude.ai` and fakes the endpoints, so it never touches a real account.

### Roadmap

- [ ] ChatGPT support
- [ ] Chrome Web Store + Firefox listing
- [ ] Projects: share notes and memory across all chats of one course or problem set
- [ ] Export a chat with its notes to Markdown / PDF
- [ ] Drag notes around freely, canvas style

PRs welcome. If Margin saves you during exam season, a ⭐ helps other students find it.

## License

MIT. Bundles [KaTeX](https://katex.org) (MIT). Not affiliated with Anthropic.
