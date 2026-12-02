# Contributing to Margin

Thanks for helping! Margin stays small on purpose: double-click a line, get a short answer beside it, using the user's own login. Ideas that keep it that simple are the most welcome.

## Run it

1. Clone the repo and load the folder as an unpacked extension (`chrome://extensions` → Developer mode → Load unpacked).
2. Edit, then click ↻ on Margin and reload your claude.ai / chatgpt.com / gemini.google.com tab.

## Where things are

| File | What it does |
| --- | --- |
| `src/content.js` | Everything on the page: finding answer lines, hover, double-click, bubbles, layout |
| `src/claude-api.js` | The only code that calls claude.ai's private web API |
| `src/helper.js` | The "helper tab" that asks ChatGPT and Gemini (always) or Claude (fallback) by typing like a person |
| `src/background.js` | Opens/reuses helper tabs, update check |
| `src/popup.*` | Toolbar popup |
| `src/ui-css.js` | Styles (inside a shadow root) |

When claude.ai, ChatGPT or Gemini change their pages, the fix is almost always in the selectors at the top of `src/content.js` (`site`) or `src/helper.js` (`SITE`).

## Tests

```bash
npm install --no-save playwright && npx playwright install chromium
node test/e2e.mjs                 # Claude, with a stand-in claude.ai
node test/e2e.mjs --markup=unknown  # same, as if Claude renamed all its classes
node test/e2e-chatgpt.mjs         # ChatGPT, with a stand-in chatgpt.com
node test/e2e-gemini.mjs          # Gemini, with a stand-in gemini.google.com
node test/e2e-claude-fallback.mjs # Claude's API "breaks": answers must still arrive
node test/e2e-projects.mjs        # side chats go into the same Claude/ChatGPT project
```

They run automatically on every pull request. No accounts are needed: everything runs against local stand-in pages.

## Releasing

Bump `version` in `manifest.json` on `main`. GitHub Actions builds `margin.zip` and `margin-firefox.zip` and publishes the release.
