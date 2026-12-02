# Changelog

## v0.10.0

**New**
- **Gemini.** Margin now works on gemini.google.com too, the same way as on ChatGPT: double-click a line, ask, and the answer comes back as a note.
- **ChatGPT's new page.** ChatGPT rebuilt its web app and Margin couldn't find answers or send questions there anymore. Fixed by [@Kopamed](https://github.com/Kopamed) in [#1](https://github.com/fakitson/margin/pull/1), checked on the real chatgpt.com. Thank you!
- **The newer Claude Projects.** Their threads are Claude Code sessions (`claude.ai/code/session_…`). Margin works on those pages too, and it never types into a project's own chat page.
- **A short welcome.** Installing Margin opens a one-screen "how to start", and the first chat you open shows a small card that says what to do.

**Fixed**
- Two quick questions in a row no longer create two side chats on Claude.
- One "Claude is busy" error no longer switches Margin to a background tab until you reload; it waits a moment and tries again.
- If your browser can't save your notes, Margin now tells you instead of losing them quietly. Margin can also use more storage space than before.
- A note whose line disappeared (for example after you regenerate an answer) no longer slows the page while Claude is typing.
- On smaller screens, a folded note stays as a one-line title under its line instead of turning into a number.
- "Ask in the main chat" adds the quote after what you'd already typed instead of replacing it.

**Faster and cleaner**
- Much less work while an answer streams, with or without notes on the page.
- The first question in a long chat leaves sooner; streaming notes redraw only the new text.
- One word for everything: *notes*. *Minimize* is now *Hide*, and *Tidy up* is now *Put all back*.

## v0.9.0

Notes became a notebook: movable, pinnable, colour-coded notes, a notes list, full-conversation context, settings and a double-tap shortcut.
