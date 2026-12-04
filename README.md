# AI Obsidian Audit Trail (Copilot Step Log)

An Obsidian plugin for [Obsidian Copilot](https://github.com/logancyang/obsidian-copilot) agent mode that keeps **receipts of every change an AI makes to your notes**: what you asked, what it changed, and proof of the text before and after. Everything stays on your computer as plain Markdown.

## How it works, in pictures

The demo below asks Copilot to fix the grammar in an essay, one paragraph at a time.

### 1. Ask Copilot to edit a note, and see exactly what it changed

Open the note and the change shows up like a GitHub diff: **added words in green**, **removed words in red with a line through them**, and line numbers on the left marked **+** (added), **−** (removed) or **±** (both). The bar at the top steps back and forth through the note's versions (« ‹ 5 / 5 › »).

![The essay after Copilot's first edit, with added words in green, removed words in red, and line numbers](docs/images/1-note-diff.jpg)

The **`+18 −20`** badge counts the words added and removed. Click it to hide or show the highlights; hover it to see what the note is compared with: the time of the last AI change, your exact prompt, and which lines changed.

![Hovering the +18 −20 badge shows the prompt, the time and the changed lines](docs/images/2-diff-badge.jpg)

### 2. Each prompt is compared with the note just before it

Ask for another fix and only the **new** change is highlighted (`+11 −10`, paragraph 3). The first paragraphs, already accepted, show as normal text. The bar is now at version 6 / 6.

![After a second prompt, only the third paragraph's changes are highlighted](docs/images/3-next-change.jpg)

### 3. Every change gets a receipt

A receipt is a note in the `AI Evidence/` folder. Its properties are the record: when it was **created** and **prompted**, which note it's for, the prompt, a link to the chat, words removed and added, and the **SHA-256 fingerprints** of the note before and after. Because they're properties, Obsidian can sort and filter receipts like a table.

![A receipt's properties: created, prompted, the prompt, word counts and fingerprints](docs/images/4-receipt-properties.jpg)

Further down, **What changed** shows the edit, with links to the frozen **Before** and **After** copies of the note, and **Proof** lists their fingerprints. If anyone edits a snapshot later, its fingerprint stops matching. Notice that this receipt's *before* fingerprint (`41cb39…`) is the previous receipt's *after*: the receipts chain together.

![What changed and Proof sections of a receipt](docs/images/5-receipt-proof.jpg)

### 4. One audit trail for the whole vault

`AI Evidence/Audit Trail.md` lists every receipt, newest first: when, which note, the prompt, words −/+, a link to the receipt, and whether it checks out. Run **Verify AI Evidence receipts** from the command palette to re-check every fingerprint.

![The Audit Trail table with two verified receipts](docs/images/6-audit-trail.jpg)

### 5. See it all as a graph

Click the magnifying glass in the left ribbon. **Green** = a note AI changed, **red** = its history (Steps History and receipts), **gray** = not changed by AI yet, and an **orange ring** marks a receipt whose snapshot was edited after it was made. « ‹ › » at the top steps through the changes in time order.

![The AI Evidence graph with its legend](docs/images/7-graph.jpg)

## Features

- **Steps History per note:** every note gets its own `<Note> - Steps History.md` in `AI Evidence/` (mirroring your folders), created when you make the note. Each Copilot run on the note is added to it, newest first: when it ran (Central Time), what you asked, the steps the agent took (Read, Edit, Write, Grep…), and a link to the chat. It follows the note if you rename or move it.
- **A receipt per Copilot edit:** each change gets its own receipt in `AI Evidence/<Note> - Receipts/`, linked from the Steps History. Its **What changed** section shows the difference: removed words in red with a line through, added words in green.
- **Frozen snapshots as .md:** before each prompt, the note is frozen into `AI Evidence/<Note> - Snapshots/<time> - Before.md`, and the result is saved as `<time> - After.md`. "Before" is never changed afterward. Every prompt adds a new pair, so the full history stays as plain Markdown files.
- **« ‹ 1/3 › » bar:** in the note's toolbar, left of the Copilot icon. Step backward and forward through the note's versions from before and after each Copilot edit, or jump to the first or most recent one. Typing in an older version is saved as a new version, so nothing is lost. On a Steps History or change log, the same bar steps through the note's change logs ("Log · 3 changes", "2 / 3") and updates live.
- **GitHub-style diff in the note:** open a note AI changed and its text is compared with the note frozen before the last AI change. Added text is highlighted green, removed text shows in red with a line through where it used to be, and a gutter shows line numbers with + (added), − (removed) or ± (both). The "+12 −3" badge in the toolbar turns it on and off and lists the changed lines. Works in Live Preview and Source mode.
- **AI Evidence:** click the magnifying glass in the left ribbon. It opens a graph where each note Copilot changed is a green dot linked to its history (red dots: the Steps History and each change log), and every other note is a gray dot: not changed by AI yet.
  - It moves like Obsidian's graph (a [d3-force](https://d3js.org/d3-force) style model with center, repel and link forces): drag dots, scroll to zoom, drag the background to pan. Once settled, each cluster gently breathes.
  - Hover a green dot to list all its history; hover a red dot and the original note slides in from the right. Click any dot to open it.
  - « ‹ › » in the graph's header steps through the changes in time order: the current change gets a ring, later ones fade out, and a note AI hadn't changed yet at that point shows gray until you step past its first change. The bar shows when the change happened; hover it to see the prompt.
  - On a note, the graph shows every note in that note's folder and the folders inside it (the note you came from gets a ring); with no note open, every note in the vault. Up to 400 dots, AI-changed notes first.
- The plugin only *reads* Copilot's conversation notes. It does not add anything to your notes' text.

## The audit trail (receipts)

Everything stays on your computer, as plain Markdown in your vault's `AI Evidence/` folder:

```
AI Evidence/
  Audit Trail.md                              every receipt in the vault, newest first
  Essay - Steps History.md                    every Copilot run on Essay
  Essay - Receipts/2026-12-02 194136 - Essay.md     one receipt per change
  Essay - Snapshots/2026-12-02 194136 - Before.md   the note frozen before the prompt
  Essay - Snapshots/2026-12-02 194136 - After.md    the note after the run
```

- **A receipt** records when it happened, the prompt, the chat, the steps the AI took, what changed (red removed, green added), the words removed/added, and the **SHA-256 fingerprints** of the Before/After snapshots. Its properties (`receipt-for`, `prompt`, `words-added`, `before-sha256`…) let Obsidian list receipts as a table.
- **Receipts are only added, never replaced.** "Before" is frozen when it is written.
- **Checking:** if a snapshot is edited after its receipt was made, its fingerprint stops matching. The AI Evidence graph puts an orange ring on that receipt's dot, and the **Verify AI Evidence receipts** command lists the problem and updates `Audit Trail.md`.
- Upgrading from 0.9: the `step-log-history` folder moves to `AI Evidence` and `- Changes` folders become `- Receipts`. Receipts made before 0.10 have no fingerprints and say so.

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
    render.js             Markdown for Steps History notes, change logs, snapshot paths
    diff.js               "What changed": line + word diff of before/after
    versions.js           version list + first/prev/next/latest moves
    logs.js               the bar on step logs: which note, which change, moves
    graph.js              the step graph's dots, hover lists and « ‹ › » timeline
    physics.js            the graph's forces, dragging and breathing (d3-force model)
  obsidian/               the parts that touch the vault or the screen
    VaultPaths.js         which files are chats, history notes, normal notes
    VersionStore.js       versions on disk + recent note text in memory
    HistoryNotes.js       writes each note's Steps History / the inline box
    ConfirmModal.js       reusable yes/no dialog (e.g. "delete the note's history?")
    NavBar.js             the « ‹ › » toolbar bar
    StepGraphView.js      the AI Evidence tab (drawing, hovers, slide-in panel)
    icon.js               the magnifying-glass logo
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

Until it is in Obsidian's community plugin directory: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/wylangao/ai-obsidian-audit-trail/releases/latest), put them in `<your vault>/.obsidian/plugins/copilot-step-log/`, then enable **Copilot Step Log** in **Settings → Community plugins**.

## What it writes

- `AI Evidence/` in your vault: a Steps History for every new note (turn this off in the plugin's settings), one change log per Copilot edit, and a Before/After snapshot pair per Copilot edit.
- `.obsidian/plugins/copilot-step-log/versions/`: the saved versions behind the « ‹ › » bar.

Your notes' own text is only changed when you use the « ‹ › » bar to switch versions.

## License

[MIT](LICENSE). Free to use, change and share.

## Credits

- The graph's physics follows the model of [d3-force](https://github.com/d3/d3-force) (ISC license). It is a small reimplementation; no d3 code is bundled.
- The logo follows the style of [Lucide](https://lucide.dev)'s icons (ISC license).
