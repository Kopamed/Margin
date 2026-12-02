# Changelog

## v0.11.0

**A new look.** Every part of Margin was redrawn to feel calm and quick: frosted-glass panels, softer shadows, rounder shapes, a system font, and short springy motion when a note opens, settles, moves or answers.

- **The question box** is one rounded field with a send arrow ↑, the quick questions under it, and a ✕ to close (clicking anywhere else still closes it).
- **Notes** are cleaner: no coloured stripe, the quote as a quiet line with an accent bar, a shimmer while the answer is coming, and the answer rising in as it streams. The follow-up field is a rounded field with its own ↑.
- **The notes bar and the on/off button** match: a glass pill, a glass list that springs open, and a small green dot on ✎ while Margin is on.
- **Choose how much detail.** A small *Brief · Normal · Deep* slider in the question box and on every note sets how long the next answer is. Drag it, click the word, or use the arrow keys. Settings sets where new notes start.
- **See which model answered.** Each note shows the model and the detail level, for example *Haiku 5.5 · Brief*.
- **Pick the model for notes on Claude** in Settings: *Same as claude.ai* (default), Haiku (fastest), Sonnet or Opus (deepest). If claude.ai doesn't accept the choice, the note uses your usual model and Margin tells you once.
- Scrolling a chat full of notes stays at full speed with the new look.
- If your system asks for less motion, Margin keeps still.

## v0.10.1

- **Faster first answer on Claude.** Margin fetches what it needs while you type your question, and sets up the side chat at the same time. On long chats, the wait before your question is sent drops from about a second to a quarter of a second.
- **Calmer notes.** *Make bigger* and *Hide* only appear when you point at a note. A note right under its line no longer repeats that line.
- **Hidden notes** show as a small ring at their line, and their line is no longer tinted.
- **More room in the margin:** slightly narrower windows now get notes beside the answer instead of in between its lines.
- On a Mac, Settings shows ⌥ Option instead of Alt.

## v0.10.0

**New**
- **Gemini.** Margin now works on gemini.google.com too, the same way as on ChatGPT: double-click a line, ask, and the answer comes back as a note.
- **ChatGPT's new page.** ChatGPT rebuilt its web app and Margin couldn't find answers or send questions there anymore. Fixed by [@Kopamed](https://github.com/Kopamed) in [#1](https://github.com/fakitson/margin/pull/1), checked on the real chatgpt.com. Thank you!
- **The newer Claude Projects.** Their threads are Claude Code sessions (`claude.ai/code/session_…`). Margin works on those pages too, and it never types into a project's own chat page.
- **One-click on/off.** The round ✎ in the bottom-right corner turns Margin off on that site (no hover highlight, no double-click, notes hidden) and back on.
- **Colour-coding is optional** (Settings → Notes), off by default. New notes no longer get a different colour each.
- **A short welcome.** Installing Margin opens a one-screen "how to start", and the first chat you open shows a small card that says what to do.

**Fixed**
- Two quick questions in a row no longer create two side chats on Claude.
- One "Claude is busy" error no longer switches Margin to a background tab until you reload; it waits a moment and tries again.
- If your browser can't save your notes, Margin now tells you instead of losing them quietly. Margin can also use more storage space than before.
- A note whose line disappeared (for example after you regenerate an answer) no longer slows the page while Claude is typing.
- On smaller screens, a folded note stays as a one-line title under its line instead of turning into a number.
- The colour picker no longer closes by itself on pages that fire small scroll events.
- Lines with a note are clearly highlighted (the tint was too faint before).
- The "double-click to ask" hint and the "Ask about this" button sit beside the line instead of covering it.
- "Ask in the main chat" adds the quote after what you'd already typed instead of replacing it.

**Faster and cleaner**
- Much less work while an answer streams, with or without notes on the page.
- The first question in a long chat leaves sooner; streaming notes redraw only the new text.
- One word for everything: *notes*. *Minimize* is now *Hide*, and *Tidy up* is now *Put all back*.

## v0.9.0

Notes became a notebook: movable, pinnable, colour-coded notes, a notes list, full-conversation context, settings and a double-tap shortcut.
