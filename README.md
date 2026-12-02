<div align="center">

<img src="icons/128.png" width="72" alt="">

# Margin

**Double-click any line of a Claude, ChatGPT or Gemini answer. Ask about just that line. Get a short answer right next to it.**

A free, open-source Chrome extension for studying with Claude, ChatGPT and Gemini, built for long derivations where one confusing step shouldn't cost you the whole page.

<p>
<a href="https://github.com/fakitson/margin/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/fakitson/margin?color=c96442&label=download"></a>
<a href="https://github.com/fakitson/margin/actions/workflows/test.yml"><img alt="Tests" src="https://img.shields.io/github/actions/workflow/status/fakitson/margin/test.yml?label=tests"></a>
<a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-6b665b"></a>
<a href="https://github.com/fakitson/margin/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/fakitson/margin?style=social"></a>
</p>

<a href="https://github.com/fakitson/margin/releases/latest/download/margin.zip"><b>⬇ Download for Chrome / Edge</b></a> · <a href="#install">Install in 1 minute</a> · <a href="https://fakitson.github.io/margin/">Website</a>

<img src="docs/demo.gif" alt="Double-clicking a line in a Claude answer, asking 'Where does the minus sign come from?' and getting a short note pinned beside the equation" width="900">

</div>

## Why

You ask Claude for a derivation. It gives you 40 lines. Line 6 makes no sense.

In a normal chat you scroll to the bottom, paste the line, explain which one you mean, and Claude answers with *another* 40 lines. Do that three times and the original answer is lost somewhere far above.

Margin works like pen and paper instead:

- **Double-click any line → ask.** Equations, list items, table rows, code blocks, anything. The line under your mouse is softly highlighted so you know what you'll be asking about.
- **Notes know the whole conversation.** Every question goes with the full chat (on Claude including the text of files you attached), with the answer you're asking about marked. Follow-ups also get anything new in the main chat. Quick questions get short notes; deep ones get the depth they need.
- **Short answers, right where you asked.** They land as a note in the margin, wired to the exact line, not as a new wall of text at the bottom.
- **Branch as much as you want.** Every line gets its own note, every note can take follow-ups. All your trains of thought stay visible on the same page.
- **One-click follow-ups:** *Simpler*, *More detail*, *Give an example*, or type your own.
- **Choose how much detail.** A small Brief · Normal · Deep slider sits in the question box and on every note, so the next answer is as short or as thorough as you want.
- **See which model answered.** Each note shows it (for example *Haiku 5.5 · Brief*). On Claude you can pick the model for notes in Settings: Haiku for the fastest answers, Opus for the deepest.
- **A notebook, not a chat log.** Notes are sticky notes you can arrange:
  - **drag** a note anywhere by its title; it stays tied to its line and scrolls with it,
  - **📌 pin** one to the screen so it stays in view while you scroll the answer,
  - **colour-code** them if you like (switch it on in Settings, then click a note's dot): e.g. red for "still confused", green for "got it",
  - **⤢ expand** a note, or drag its corner to any size,
  - **fold** it to a one-line title (click the title), or **– hide** it (it stays in your notes list),
  - **↺** (or double-click the title) puts a note back next to its line.
- **The notes bar** (bottom right, or **double-tap Ctrl**) lists every note in the chat. Click one to jump to its line, filter by colour, hide or show them all, **Put all back** in one click (everything back in the margin, all folded but the newest), or **copy the whole chat's notes as Markdown** for your own notes app.
- **One click off.** The round ✎ in the bottom-right corner turns Margin off on that site (no highlighting, no double-click, notes hidden) and back on again.
- **Everything is saved.** Notes, their positions, colours and sizes come back exactly as you left them when you reopen the chat. Deleted one by accident? *Undo*.
- **Select a few words** instead of a whole line, and an *Ask about this* chip appears (`Alt+Q` works here too).

## Zero setup

- **Works on claude.ai, chatgpt.com and gemini.google.com** with the login you already have. No API key, no account, no server.
- **Uses your own subscription.** Questions go through your logged-in tab, exactly like typing them yourself (they count toward your normal usage).
- **Where do the answers go?**
  - **Claude:** into one side chat per conversation, `✎ Margin notes · <your chat title>`, in your normal Claude history, **inside the same Project as the chat you're studying** (so a course's Project keeps its side chats together). In the newer Claude Projects, whose threads are Claude Code sessions, Margin works on those pages too; their side chats go into your normal history, because those Projects don't take ordinary chats. Each line is its own branch there, and the `↗` button on a note opens it.
  - **ChatGPT:** asked in one ChatGPT helper tab that Margin opens in the background, right next to your tab. By default in a *temporary chat* (not saved to your history). If the chat you're studying is in a ChatGPT project, or you switch on *Save ChatGPT side chats in my history* in the toolbar popup, the side chat is saved (in that project) and `↗` opens it.
  - **Gemini:** the same way, in one Gemini helper tab in the background. It asks in a new Gemini chat, which is saved in your Gemini activity (Gemini has no temporary-chat link that Margin can use), and `↗` opens it.
- **Your main chat stays clean.** Nothing is added to the conversation you're studying. (Want it there anyway? Every note has *Ask in the main chat*, which drops a proper quote into the chat box for you.)
- **Math renders properly** (KaTeX bundled), and notes follow light and dark mode.
- **Notes are remembered** per chat in your browser, so they're still there tomorrow. The ⧉ button copies a note's Q&A.

## Install

> Chrome Web Store listing coming soon. Until then it takes 30 seconds:

1. [**Download margin.zip**](https://github.com/fakitson/margin/releases/latest/download/margin.zip) and unzip it.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. Open any chat on [claude.ai](https://claude.ai), [chatgpt.com](https://chatgpt.com) or [gemini.google.com](https://gemini.google.com), double-click a line.

Updating: Margin tells you when a new version is out (a small **update** badge on the notes bar and in the toolbar popup). Unzip the new version over the old folder, hit ↻ on Margin in `chrome://extensions` and reload your chat tab.

**Settings** (the toolbar button, or ⚙ in the notes list): Margin on/off per site, the double-tap shortcut (double-tap **Ctrl** opens your notes; pick Alt, Shift, ⌘ or off), how detailed new notes start, which Claude model answers notes, colour-coding, and whether ChatGPT side chats are saved. There's also a *Report a problem* link.

Works in Chrome, Edge, Brave, Arc and other Chromium browsers.

**Firefox (experimental):** download [`margin-firefox.zip`](https://github.com/fakitson/margin/releases/latest/download/margin-firefox.zip), open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick the zip. Then click the puzzle icon and allow Margin on claude.ai, chatgpt.com and gemini.google.com. (Temporary add-ons last until Firefox restarts, until Margin is on addons.mozilla.org.)

## Screenshots

| Wide screen: notes in the margin | Laptop screen: notes open inline, like writing into the page |
| --- | --- |
| <img src="docs/margin.png" alt="Two margin notes wired to their lines"> | <img src="docs/inline.png" alt="A note opened inline under a boundary-condition line"> |
| **Ask about exactly one line** | **On ChatGPT too** |
| <img src="docs/ask.png" alt="The inline composer with quick questions"> | <img src="docs/chatgpt.png" alt="A Margin note on a ChatGPT answer"> |
| **Arrange notes like a notebook: drag, pin, colour** | **Every note in one list** |
| <img src="docs/canvas.png" alt="Notes dragged beside the answer, one pinned, lines tinted in each note's colour"> | <img src="docs/notes-bar.png" alt="The notes list with Put all back, Fold all, Hide all and Copy all"> |

*Screenshots are from the offline test page in `test/`, which mimics a chat so the extension can be tested without an account.*

## How it works

```
your claude.ai tab
 ├─ the chat you're reading          (untouched)
 └─ Margin (content script)
     ├─ finds the lines of each answer and highlights the one under your mouse
     ├─ sends your question + the answer + the exact line
     │    Claude:  to claude.ai's own web endpoints, with your existing session
     │    ChatGPT: types it into a temporary chat in a background ChatGPT tab
     │    Gemini:  types it into a new chat in a background Gemini tab
     └─ streams the reply into a sticky note tied to that line
```

- `src/content.js`: the UI (hover, notes, dragging, wires, layout) and everything that knows about the chat page.
- `src/notes-bar.js`: the notes bar in the corner (list, filters, tidy, export).
- `src/claude-api.js`: the only file that talks to claude.ai's API. If that API ever stops working, Margin automatically asks in a background claude.ai tab instead, so answers keep coming.
- `src/helper.js` + `src/background.js`: the helper tab. ChatGPT and Gemini have no API Margin can use, so there Margin always uses the site's own page in a background tab, exactly as if you typed there (and on Claude only as a fallback).
- If Margin can't find the answers on a page (sites change their markup), the notes bar says so; open it to copy a debug report (page structure only, never your chat text) and paste it in an issue.
- `src/ui-css.js`: styles, isolated in a shadow root so they never clash with the site.
- `src/popup.*`: the toolbar popup. The background also checks GitHub twice a day for a newer release (no other network calls).

The prompt for each note asks Claude for a margin-sized reply (about 120 words, focused only on that line). Follow-ups continue the same branch, so Claude remembers what you already asked about that line.

## Honest limits

- **None of these sites has a public API for this.** Margin uses claude.ai's own private endpoints and ChatGPT's and Gemini's own pages. If a site changes, Margin can break until it's updated. Each site's code is one small file, so fixes are quick. Please [open an issue](../../issues) if something stops working.
- **On Claude, side chats show up in your history** (one per conversation you ask about). On ChatGPT nothing is saved there, but you'll see the ChatGPT helper tab next to yours while you use Margin. If an answer gets stuck, *Show me the ChatGPT tab* in the note takes you there.
- **On Gemini, side chats are saved in your Gemini activity** (one per note). Gemini has no temporary-chat link that we know of. Like on ChatGPT, you'll see the Gemini helper tab next to yours.
- **Notes live in this browser**, not synced across devices yet. *Copy all* in the notes bar gives you them as Markdown.

## Develop

```bash
git clone https://github.com/fakitson/margin && cd margin
# load the folder as an unpacked extension, then edit and hit reload in chrome://extensions
node test/e2e.mjs            # end-to-end test in real Chromium against a mock claude.ai (needs Playwright)
node test/e2e-chatgpt.mjs    # same for a mock chatgpt.com
node test/e2e-gemini.mjs     # same for a mock gemini.google.com
node test/e2e-claude-fallback.mjs  # claude.ai's API "breaks": answers must still arrive via a helper tab
node test/e2e-projects.mjs   # side chats land in the right Claude / ChatGPT project
node test/e2e-canvas.mjs     # drag, pin, colours, resize, notes bar, persistence, many-notes performance
node test/e2e-bar.mjs        # the notes bar on its own
node test/e2e-parity.mjs     # the same steps on claude.ai, chatgpt.com and gemini.google.com must behave the same
node test/e2e.mjs --record   # records test/out/demo.webm
npm run build                # builds dist/margin.zip and dist/margin-firefox.zip
```

The e2e tests load the real extension, serve stand-in chat pages at `https://claude.ai`, `https://chatgpt.com` and `https://gemini.google.com` and fake the replies, so they never touch a real account.

### Roadmap

- [ ] Chrome Web Store + addons.mozilla.org listing
- [x] Drag notes around freely, canvas style
- [x] Side chats inside the same Claude / ChatGPT Project
- [x] Copy a chat's notes as Markdown
- [ ] Share notes and memory across all chats of one Project
- [ ] Sync notes across devices

PRs welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). Thanks to [@Kopamed](https://github.com/Kopamed) for getting Margin working on ChatGPT's rebuilt page. What's new in each version: [CHANGELOG.md](CHANGELOG.md). If Margin saves you during exam season, a ⭐ helps other students find it, and so does telling your study group:

[Share on X](https://twitter.com/intent/tweet?text=Double-click%20any%20line%20of%20a%20Claude%2C%20ChatGPT%20or%20Gemini%20answer%20to%20ask%20about%20just%20that%20line.%20Free%20extension%20for%20studying%3A&url=https%3A%2F%2Fgithub.com%2Ffakitson%2Fmargin) · [Share on Reddit](https://www.reddit.com/submit?url=https%3A%2F%2Fgithub.com%2Ffakitson%2Fmargin&title=Margin%3A%20double-click%20a%20line%20of%20a%20Claude%2FChatGPT%20answer%20to%20ask%20about%20just%20that%20line)

## License

MIT. Bundles [KaTeX](https://katex.org) (MIT). Not affiliated with Anthropic, OpenAI or Google.
