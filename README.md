# Copilot Step Log

An Obsidian plugin for [Obsidian Copilot](https://github.com/logancyang/obsidian-copilot) agent mode.

- **Steps History per note:** every note gets its own `<Note> - Steps History.md` in `step-log-history/` (mirroring your folders), created when you make the note. Each Copilot run on the note is added to it, newest first: when it ran (Central Time), what you asked, the steps the agent took (Read, Edit, Write, Grep…), and a link to the chat. It follows the note if you rename or move it.
- **A change log per Copilot edit:** each change also gets its own file in `step-log-history/<Note> - Changes/`, linked from the Steps History.
- **« ‹ 1/3 › » bar:** in the note's toolbar, left of the Copilot icon. Step backward and forward through the note's versions from before and after each Copilot edit, or jump to the first or most recent one. Typing in an older version is saved as a new version, so nothing is lost. On a Steps History or change log, the same bar steps through the note's change logs ("Log · 3 changes", "2 / 3") and updates live.
- The plugin only *reads* Copilot's conversation notes. It does not add anything to your notes' text.

## Requirements and privacy

- Obsidian 1.6.6 or later, and the [Obsidian Copilot](https://github.com/logancyang/obsidian-copilot) plugin in agent mode (this plugin reads the chats Copilot saves).
- **No network use and no telemetry.** Everything stays in your vault.
- **What it reads:** Copilot's saved chats (by default `copilot/copilot-conversations/`) and Copilot's folder setting from `.obsidian/plugins/copilot/data.json`. You can set the chats folder yourself in the plugin's settings instead.
- Not affiliated with Obsidian or with the Obsidian Copilot plugin.

## Project layout

```
src/
  main.js                 plugin entry: wires everything together
  settings.js             defaults and upgrades from older versions
  core/                   pure logic, no Obsidian APIs (unit tested)
    text.js               small helpers (timestamps, file names)
    conversation.js       parses Copilot's saved chats into log entries
    render.js             Markdown for Steps History notes and the inline box
    versions.js           version list + first/prev/next/latest moves
    logs.js               the bar on step logs: which note, which change, moves
  obsidian/               the parts that touch the vault or the screen
    VaultPaths.js         which files are chats, history notes, normal notes
    VersionStore.js       versions on disk + recent note text in memory
    HistoryNotes.js       writes each note's Steps History / the inline box
    ConfirmModal.js       reusable yes/no dialog (e.g. "delete the note's history?")
    NavBar.js             the « ‹ › » toolbar bar
    SettingsTab.js        Settings → Copilot Step Log
scripts/build.js          bundles src/ into dist/main.js (no dependencies)
test/                     node:test unit tests + an end-to-end test of dist/main.js
manifest.json, styles.css
```

## Develop

Needs Node 22 or later. No npm packages are required.

```powershell
npm run build                                                   # src/ -> dist/
npm test                                                        # run after build
npm run deploy -- "C:\path\to\your\vault"                       # build + copy into a vault
```

After deploying, switch the plugin off and on in **Settings → Community plugins**.
Deploy only replaces `main.js`, `manifest.json` and `styles.css`. Your saved log (`data.json`) and versions (`versions/`) stay.

Edit files in `src/`, never `dist/main.js`. The build overwrites it.

## Install

Until it is in Obsidian's community plugin directory: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/wylangao/copilot-step-log/releases/latest), put them in `<your vault>/.obsidian/plugins/copilot-step-log/`, then enable **Copilot Step Log** in **Settings → Community plugins**.

## What it writes

- `step-log-history/` in your vault: a Steps History for every new note (turn this off in the plugin's settings), plus one change log per Copilot edit.
- `.obsidian/plugins/copilot-step-log/versions/`: the saved versions behind the « ‹ › » bar.

Your notes' own text is only changed when you use the « ‹ › » bar to switch versions.

## License

[MIT](LICENSE). Free to use, change and share.
