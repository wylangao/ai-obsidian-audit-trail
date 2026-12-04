// Copilot Step Log: plugin entry point. Wires the pieces together.
//
//   core/        pure logic, no Obsidian APIs (tested in test/)
//   obsidian/    the parts that touch the vault and the screen
//
// Flow: Copilot saves a chat → we wait until it stops writing → parse the steps →
// write a history note per run → save the note's before/after versions and freeze
// them as .md snapshots → add the "What changed" diff to each change log → redraw the bar.

const { Plugin, Notice, TFile, MarkdownView, addIcon } = require("obsidian");
const { ICON_ID, ICON_SVG } = require("./obsidian/icon");
const { StepGraphView, VIEW_TYPE: GRAPH_VIEW } = require("./obsidian/StepGraphView");
const { loadSettings } = require("./settings");
const { parseConversation, sameEntry } = require("./core/conversation");
const { parseStamp, noExt, formatCentral } = require("./core/text");
const { logTarget, changeTime, sortChanges, logBarState, logMove } = require("./core/logs");
const { removeBlock, CHANGES_SUFFIX, LEGACY_CHANGES_SUFFIX } = require("./core/render");
const { sha256, statusText } = require("./core/audit");
const { diffStats } = require("./core/diff");

/** Words removed/added by a change, kept with its fingerprints. */
function wordCounts(before, after) {
  const { removed, added } = diffStats(before, after);
  return { removed, added };
}
const { addRunVersions, move, barState, barTooltip, contentBefore } = require("./core/versions");
const { VaultPaths } = require("./obsidian/VaultPaths");
const { VersionStore } = require("./obsidian/VersionStore");
const { HistoryNotes } = require("./obsidian/HistoryNotes");
const { NavBar } = require("./obsidian/NavBar");
const { diffExtension } = require("./obsidian/DiffHighlight");
const { NoteDiff } = require("./obsidian/NoteDiff");
const { StepLogSettingTab } = require("./obsidian/SettingsTab");
const { ConfirmModal } = require("./obsidian/ConfirmModal");

/** Wait this long after Copilot's last write to a chat before reading it. */
const SETTLE_MS = 4000;
/** Runs requested this long before the plugin started count as old. */
const OLD_RUN_GRACE_MS = 60000;
/** Notes deleted within this window (e.g. a whole folder) get one question. */
const DELETE_BATCH_MS = 300;

// Command ids are kept from earlier versions so existing hotkeys still work.
const MOVE_COMMANDS = [
  { id: "first-version", move: "first", name: "First Copilot version of this note" },
  { id: "previous-version", move: "prev", name: "Previous Copilot version of this note" },
  { id: "next-version", move: "next", name: "Next Copilot version of this note" },
  { id: "latest-version", move: "latest", name: "Most recent Copilot version of this note" },
];

class CopilotStepLogPlugin extends Plugin {
  async onload() {
    const saved = (await this.loadData()) || {};
    this.settings = loadSettings(saved.settings);
    this.entries = saved.entries || {}; // entry key -> entry
    this.loadedAt = Date.now();
    this.timers = new Map();
    this.navigating = false;
    this.pendingDeletes = []; // note paths waiting for the "delete history?" question
    this.confirm = (opts) => ConfirmModal.ask(this.app, opts); // replaceable in tests

    this.paths = new VaultPaths(this.app, () => this.settings);
    await this.paths.loadCopilotFolder();
    this.store = new VersionStore(this.app, this.manifest.dir);
    this.history = new HistoryNotes(this.app, this.paths, () => this.settings);

    this.addSettingTab(new StepLogSettingTab(this.app, this));
    addIcon(ICON_ID, ICON_SVG);
    this.registerView(GRAPH_VIEW, (leaf) => new StepGraphView(leaf, this));
    this.registerEditorExtension(diffExtension);
    this.noteDiff = new NoteDiff(this);
    this.addRibbonIcon(ICON_ID, "Open AI Evidence", () => this.openStepGraph());
    this.registerCommands();
    this.app.workspace.onLayoutReady(async () => {
      await this.moveOldEvidence();
      this.registerWatchers();
    });
  }

  onunload() {
    for (const t of this.timers.values()) window.clearTimeout(t);
    window.clearTimeout(this.deleteTimer);
    NavBar.clearAll();
  }

  // ----- setup -----

  /**
   * The original note behind the active file: the note itself, or for a step
   * log the note it belongs to. Null if there is no such note (no file open,
   * or a Copilot chat).
   */
  activeOriginalNotePath() {
    const file = this.app.workspace.getActiveFile();
    if (!file) return null;
    if (this.paths.isHistoryNote(file)) {
      const target = logTarget(file.path, this.paths.historyFolder());
      return target ? target.notePath : null;
    }
    return this.paths.isTrackable(file) ? file.path : null;
  }

  /**
   * Ribbon logo: open the step graph for the current note (green = the note,
   * red = its history). With no note open, every note that has history.
   */
  async openStepGraph() {
    // Read the open note first: opening the new tab makes it the active (empty) one.
    const notePath = this.activeOriginalNotePath();
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: GRAPH_VIEW, active: true, state: { notePath } });
  }

  /** Every normal note in the vault (no chats, no step logs), by path. */
  trackableNotes() {
    return this.app.vault.getMarkdownFiles().filter((f) => this.paths.isTrackable(f)).map((f) => f.path).sort();
  }

  // ----- the audit trail -----

  /**
   * v0.10 renamed "step-log-history" to "AI Evidence" and "<Note> - Changes"
   * to "<Note> - Receipts". Move what an older version wrote, then rewrite the
   * Steps History notes and receipts so their links point to the new places.
   */
  async moveOldEvidence() {
    const vault = this.app.vault;
    const folder = this.paths.historyFolder();
    let moved = false;
    const from = this.settings.moveFrom;
    if (from) {
      const old = vault.getAbstractFileByPath(from);
      if (old && !vault.getAbstractFileByPath(folder)) {
        await vault.rename(old, folder);
        moved = true;
      }
      delete this.settings.moveFrom;
      await this.saveState();
    }
    // Old "- Changes" folders inside the evidence folder become "- Receipts".
    const dirs = new Set();
    for (const f of vault.getMarkdownFiles()) {
      const dir = f.path.split("/").slice(0, -1).join("/");
      if (dir.startsWith(folder + "/") && dir.endsWith(LEGACY_CHANGES_SUFFIX)) dirs.add(dir);
    }
    for (const dir of dirs) {
      const to = dir.slice(0, -LEGACY_CHANGES_SUFFIX.length) + CHANGES_SUFFIX;
      const f = vault.getAbstractFileByPath(dir);
      if (f && !vault.getAbstractFileByPath(to)) {
        await vault.rename(f, to);
        moved = true;
      }
    }
    if (!moved) return;
    for (const { path } of this.auditNotes()) {
      const note = vault.getAbstractFileByPath(path);
      if (note instanceof TFile) await this.history.write(note, Object.values(this.entries));
    }
    await this.history.writeAuditTrail(this.auditNotes());
    new Notice(`AI Evidence: your step logs are now in the “${folder}” folder, with a receipt for each Copilot change.`);
  }

  /** The runs that edited a note. */
  runsThatEdited(notePath) {
    return Object.values(this.entries).filter((e) => (e.edited || []).some((t) => this.paths.resolve(t)?.path === notePath));
  }

  /** Every note an AI changed, with the runs that changed it: [{ path, entries }]. */
  auditNotes() {
    const byPath = new Map();
    for (const e of Object.values(this.entries)) {
      for (const t of e.edited || []) {
        const note = this.paths.resolve(t);
        if (!note || !this.paths.isTrackable(note)) continue;
        if (!byPath.has(note.path)) byPath.set(note.path, []);
        const list = byPath.get(note.path);
        if (!list.includes(e)) list.push(e);
      }
    }
    return [...byPath.entries()].map(([path, entries]) => ({ path, entries }));
  }

  /** Command: check every receipt's fingerprints and rewrite "Audit Trail.md". */
  async verifyReceipts() {
    const rows = await this.history.writeAuditTrail(this.auditNotes());
    const bad = rows.filter((r) => r.status && (r.status.status === "edited" || r.status.status === "missing"));
    const ok = rows.filter((r) => r.status && r.status.status === "verified").length;
    if (!rows.length) new Notice("AI Evidence: no receipts yet.");
    else if (!bad.length) new Notice(`AI Evidence: ${rows.length} receipt${rows.length === 1 ? "" : "s"} checked. ✔ ${ok} verified, no problems.`);
    else {
      new Notice(`AI Evidence: ⚠ ${bad.length} of ${rows.length} receipts have a problem:\n` + bad.slice(0, 5).map((r) => `${noExt(r.notePath).split("/").pop()}, ${r.time}: ${statusText(r.status)}`).join("\n"), 12000);
    }
    await this.openAuditTrail();
    return rows;
  }

  async openAuditTrail() {
    const path = this.history.auditTrailPath();
    if (!this.app.vault.getAbstractFileByPath(path)) await this.history.writeAuditTrail(this.auditNotes());
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(f);
  }

  /** Command: open the current note's Steps History (created if missing). */
  async openStepsHistory() {
    const notePath = this.activeOriginalNotePath();
    if (!notePath) {
      new Notice("Open a note first to see its Steps History.");
      return;
    }
    const note = this.app.vault.getAbstractFileByPath(notePath);
    if (!this.history.fileFor(notePath) && note instanceof TFile) await this.history.createFor(note);
    const history = this.history.fileFor(notePath);
    if (history) await this.app.workspace.getLeaf("tab").openFile(history);
  }

  registerCommands() {
    this.addCommand({ id: "open-steps-history", name: "Open Steps History for this note", callback: () => this.openStepsHistory() });
    this.addCommand({ id: "open-step-graph", name: "Open AI Evidence (history red, original green)", callback: () => this.openStepGraph() });
    this.addCommand({ id: "open-audit-trail", name: "Open AI Evidence audit trail (every receipt)", callback: () => this.openAuditTrail() });
    this.addCommand({ id: "verify-receipts", name: "Verify AI Evidence receipts (check snapshot fingerprints)", callback: () => this.verifyReceipts() });
    for (const c of MOVE_COMMANDS) {
      this.addCommand({
        id: c.id,
        name: c.name,
        callback: () => {
          const view = this.app.workspace.getActiveViewOfType(MarkdownView);
          if (view && view.file) this.moveVersion(view.file, c.move);
        },
      });
    }
    this.addCommand({
      id: "scan-all-conversations",
      name: "Log steps from all past Copilot conversations",
      callback: () => this.scanAll(),
    });
    this.addCommand({
      id: "remove-from-current-note",
      name: "Remove old Copilot steps link/box from current note",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) this.app.vault.process(f, removeBlock);
        return true;
      },
    });
  }

  registerWatchers() {
    const { vault, workspace } = this.app;
    this.registerEvent(vault.on("modify", (f) => this.onFileChanged(f)));
    this.registerEvent(vault.on("create", (f) => this.onFileCreated(f)));
    this.registerEvent(vault.on("rename", (f, oldPath) => this.onFileRenamed(f, oldPath)));
    this.registerEvent(vault.on("delete", (f) => this.onFileDeleted(f)));
    this.registerEvent(workspace.on("file-open", (f) => { if (f) this.remember(f); this.refreshBar(); }));
    this.registerEvent(workspace.on("active-leaf-change", () => this.refreshBar()));
    this.registerEvent(workspace.on("layout-change", () => this.refreshBar()));
    for (const view of this.noteViews()) this.remember(view.file);
    this.refreshBar();
  }

  // ----- watching -----

  onFileChanged(file) {
    if (!(file instanceof TFile)) return;
    if (this.paths.isConversation(file)) return this.scheduleConversation(file);
    if (this.paths.isHistoryNote(file)) return this.refreshLogBars(); // a log changed: update open log panes
    if (!this.paths.isTrackable(file)) return;
    this.remember(file);
    if (!this.navigating) this.refreshBar(file);
  }

  /** A new note gets its own "<Note> - Steps History" right away. */
  async onFileCreated(file) {
    this.onFileChanged(file);
    if (this.settings.mode === "history" && this.settings.createHistoryForNewNotes && this.paths.isTrackable(file)) {
      await this.history.createFor(file);
    }
  }

  /** Keep the Steps History and saved versions with a note that was renamed or moved. */
  async onFileRenamed(file, oldPath) {
    if (!this.paths.isTrackable(file)) return;
    await this.store.rename(oldPath, file.path);
    for (const e of Object.values(this.entries)) {
      if (e.proof && e.proof[oldPath]) {
        e.proof[file.path] = e.proof[oldPath];
        delete e.proof[oldPath];
      }
    }
    await this.saveState();
    this.noteDiff.invalidate();
    if (this.settings.mode === "history") {
      await this.history.renameFor(oldPath, file, Object.values(this.entries));
      await this.history.writeAuditTrail(this.auditNotes());
    }
    this.refreshBar(file);
  }

  /**
   * A note was deleted: ask before deleting its Steps History too.
   * Deleting a folder deletes many notes at once, so deletions that arrive
   * close together are gathered into one question.
   */
  onFileDeleted(file) {
    if (!(file instanceof TFile) || !this.paths.isTrackable(file)) return;
    if (!this.history.fileFor(file.path)) return;
    this.pendingDeletes.push(file.path);
    window.clearTimeout(this.deleteTimer);
    this.deleteTimer = window.setTimeout(() => this.askToDeleteHistories(), DELETE_BATCH_MS);
  }

  async askToDeleteHistories() {
    const notePaths = this.pendingDeletes.splice(0);
    if (!notePaths.length) return;
    const one = notePaths.length === 1;
    const yes = await this.confirm({
      title: one ? "Delete the note's history?" : `Delete the history of ${notePaths.length} notes?`,
      message: one
        ? `Are you sure you want to delete the note's history? “${noExt(notePaths[0]).split("/").pop()}” was deleted. Its Steps History, change logs and saved versions will go to the trash.`
        : `Are you sure you want to delete these notes' history? Their Steps History notes, change logs and saved versions will go to the trash.`,
      details: one ? [] : notePaths.map((p) => noExt(p)),
      confirmText: one ? "Delete history" : "Delete all",
      cancelText: "Keep history",
    });
    if (!yes) return;
    for (const p of notePaths) {
      await this.history.trashFor(p);
      await this.store.remove(p);
    }
    await this.history.writeAuditTrail(this.auditNotes()); // their receipts leave the audit trail
    this.noteDiff.invalidate();
    new Notice(one ? "Steps History deleted." : `Deleted the Steps History of ${notePaths.length} notes.`);
  }

  remember(file) {
    if (this.paths.isTrackable(file)) return this.store.remember(file);
  }

  scheduleConversation(file) {
    window.clearTimeout(this.timers.get(file.path));
    this.timers.set(file.path, window.setTimeout(() => {
      this.timers.delete(file.path);
      this.processConversation(file, true);
    }, SETTLE_MS));
  }

  async scanAll() {
    const files = this.app.vault.getMarkdownFiles().filter((f) => this.paths.isConversation(f));
    let n = 0;
    for (const f of files) n += await this.processConversation(f, false);
    new Notice(`Copilot Step Log: ${n} new step entries from ${files.length} conversations.`);
  }

  // ----- logging a conversation -----

  /**
   * Copilot saves a chat several times while it works, so a run can show up
   * first with only "Read" and later with "Edit". New runs AND runs whose steps
   * changed are handled; unchanged runs are skipped.
   *
   * @param live  true when triggered by Copilot saving a chat right now.
   *              Earlier runs in a continued chat are only marked as seen.
   * @returns number of new or updated entries
   */
  async processConversation(file, live) {
    const text = await this.app.vault.cachedRead(file);
    let changed = [];
    for (const e of parseConversation(text, file.path, this.settings)) {
      const old = this.entries[e.key];
      if (old && sameEntry(old, e)) continue;
      if (old) e.historyPath = old.historyPath;
      this.entries[e.key] = e;
      changed.push(e);
    }
    if (!changed.length) return 0;
    await this.saveState();

    if (live) changed = changed.filter((e) => !(parseStamp(e.requestTime) < this.loadedAt - OLD_RUN_GRACE_MS));
    if (!changed.length) return 0;

    for (const note of this.notesTouchedBy(changed)) {
      const mine = changed.filter((e) => this.paths.entryTouches(e, note));
      if (this.settings.mode === "inline") {
        await this.history.writeInline(note, Object.values(this.entries));
        continue;
      }
      const historyPath = await this.history.write(note, Object.values(this.entries));
      for (const e of mine) e.historyPath = historyPath;
      await this.history.removeOldBlock(note);
      if (live) await this.recordVersions(note, mine.filter((e) => e.edited.length));
    }
    await this.saveState();
    this.refreshBar();
    return changed.length;
  }

  notesTouchedBy(entries) {
    const byPath = new Map();
    for (const e of entries) {
      for (const t of e.targets) {
        const note = this.paths.resolve(t);
        if (note && this.paths.isTrackable(note)) byPath.set(note.path, note);
      }
    }
    return [...byPath.values()];
  }

  /**
   * Save before/after versions for each run that edited this note, oldest first.
   * A run's "after" is the text just before the next run's request, or the
   * note's current text for the newest run.
   */
  async recordVersions(note, entries) {
    if (!entries.length) return;
    const runs = entries.slice().sort((a, b) => parseStamp(a.requestTime) - parseStamp(b.requestTime));
    const snapshots = this.store.snapshots(note.path);
    const current = await this.app.vault.read(note);
    let list = await this.store.load(note.path);
    const frozen = []; // [{ entry, before, after }] for the .md snapshots
    const edits = runs.filter((e) => this.history.editedNote(e, note)); // runs with a change log
    runs.forEach((e, i) => {
      const next = runs[i + 1];
      // The note as it was when you sent the prompt. If the plugin never saw
      // it, fall back to the last saved version (the previous run's "after").
      const before = contentBefore(snapshots, parseStamp(e.requestTime)) ?? (list.length ? list[list.length - 1].content : null);
      const after = next ? contentBefore(snapshots, parseStamp(next.requestTime)) : current;
      if (after != null) {
        const meta = { requestTime: e.requestTime, time: e.time, request: e.request, historyPath: e.historyPath, runKey: e.key };
        list = addRunVersions(list, before, after, meta, this.settings.maxVersionsPerNote);
      }
      // Snapshots only for runs that edited this note. Runs that only read it
      // don't change it, so "after" is the text before the next *editing* run.
      const k = edits.indexOf(e);
      if (k < 0) return;
      const nextEdit = edits[k + 1];
      const frozenAfter = nextEdit ? contentBefore(snapshots, parseStamp(nextEdit.requestTime)) : current;
      if (frozenAfter != null) frozen.push({ entry: e, before, after: frozenAfter });
    });
    await this.store.save(note.path, list);
    this.store.setPosition(note.path, null);
    // Freeze each run as .md files and fingerprint them, then rewrite the
    // receipts ("What changed", proof) and the vault's Audit Trail.
    for (const f of frozen) {
      await this.history.writeSnapshots(note.path, f.entry, f.before, f.after);
      const texts = await this.history.snapshotTexts(note.path, f.entry);
      f.entry.proof = f.entry.proof || {};
      const proof = f.entry.proof[note.path] || {};
      if (!proof.before && texts.before != null) proof.before = await sha256(texts.before); // set once: Before is frozen
      if (texts.after != null) proof.after = await sha256(texts.after); // follows the run while Copilot is still editing
      if (texts.before != null && texts.after != null) Object.assign(proof, wordCounts(texts.before, texts.after));
      f.entry.proof[note.path] = proof;
    }
    if (frozen.length) {
      this.noteDiff.invalidate(); // the note has a new "before"
      await this.history.write(note, Object.values(this.entries));
      await this.history.writeAuditTrail(this.auditNotes());
    }
  }

  // ----- the « ‹ › » bar -----

  /** Every open note pane (not just the active one), so the bar stays visible
   *  when you click into the Copilot chat or another pane. */
  noteViews() {
    return this.app.workspace
      .getLeavesOfType("markdown")
      .map((leaf) => leaf.view)
      .filter((view) => view instanceof MarkdownView && view.file);
  }

  async moveVersion(file, moveName) {
    const list = await this.store.load(file.path);
    if (!list.length) {
      new Notice("No Copilot edits recorded for this note yet.");
      return;
    }
    const live = await this.app.vault.read(file);
    const r = move(list, this.store.position(file.path), live, moveName);
    if (r.list.length !== list.length) await this.store.save(file.path, r.list);
    this.store.setPosition(file.path, r.pos);
    if (r.write != null) {
      this.navigating = true;
      try { await this.app.vault.process(file, () => r.write); } finally { this.navigating = false; }
    }
    this.refreshBar(file);
  }

  /**
   * Redraw the bar in every open note pane.
   * @param onlyFile  if given, only panes showing this note
   */
  async refreshBar(onlyFile) {
    for (const view of this.noteViews()) {
      if (!onlyFile || view.file.path === onlyFile.path) await this.renderPane(view);
    }
  }

  /** Redraw the bar in every open step-log pane (after a log was written). */
  async refreshLogBars() {
    for (const view of this.noteViews()) {
      if (this.paths.isHistoryNote(view.file)) await this.renderPane(view);
    }
  }

  async renderPane(view) {
    const file = view.file;
    if (this.settings.mode !== "history") return NavBar.clear(view);
    if (this.paths.isHistoryNote(file)) return this.renderLogPane(view);
    if (!this.paths.isTrackable(file)) return NavBar.clear(view);

    const list = await this.store.load(file.path); // may be empty: the bar then shows 1 / 1
    const live = await this.app.vault.cachedRead(file);
    if (view.file !== file) return; // the pane switched notes meanwhile
    const state = barState(list, this.store.position(file.path), live);
    const historyPath = this.history.pathFor(file.path);
    const links = this.app.vault.getAbstractFileByPath(historyPath)
      ? [{ icon: "history", label: "Open Steps History", onClick: () => this.openInNewTab(historyPath, file.path) }]
      : [];

    // GitHub-style diff: the note now vs. the note before the last AI change
    // (only on the live version, not while the bar shows an older one).
    const badge = await this.noteDiff.apply(view, file, this.store.position(file.path) == null, () => this.renderPane(view));
    if (view.file !== file) return;
    if (badge) links.unshift(badge);

    NavBar.render(view, state, {
      tooltip: barTooltip(state, file.stat && file.stat.mtime),
      onMove: (m) => this.moveVersion(file, m),
      links,
    });
  }

  /** The bar on a Steps History or change log: step through the note's change logs. */
  renderLogPane(view) {
    const file = view.file;
    const target = logTarget(file.path, this.paths.historyFolder());
    if (!target) return NavBar.clear(view);
    const changes = this.changeFilesFor(target.notePath);
    const state = logBarState(changes, file.path);
    const name = noExt(target.notePath).split("/").pop();
    const newest = changes[changes.length - 1];
    const when = (p) => formatCentral(changeTime(p)) || "time unknown";
    const tooltip = target.kind === "history"
      ? `Steps History for “${name}”: ${changes.length} change log${changes.length === 1 ? "" : "s"}${newest ? `\nNewest: ${when(newest)}` : ""}`
      : `Change ${state.index + 1} of ${changes.length} to “${name}”\n${when(file.path)}`;

    const links = [{ icon: "file-text", label: `Open “${name}”`, onClick: () => this.openInNewTab(target.notePath, file.path) }];
    if (target.kind === "change") {
      links.push({ icon: "history", label: "Open Steps History", onClick: () => view.leaf.openFile(this.history.fileFor(target.notePath)) });
    }
    NavBar.render(view, state, {
      tooltip,
      links,
      onMove: (m) => {
        const next = logMove(changes, file.path, m);
        const f = next && this.app.vault.getAbstractFileByPath(next);
        if (f instanceof TFile) view.leaf.openFile(f);
      },
    });
  }

  /** A note's change log files, oldest first. */
  changeFilesFor(notePath) {
    const folder = this.app.vault.getAbstractFileByPath(this.history.changesFolder(notePath));
    const children = (folder && folder.children) || [];
    return sortChanges(children.filter((c) => c instanceof TFile && c.extension === "md").map((c) => c.path));
  }

  openInNewTab(path, fromPath) {
    return this.app.workspace.openLinkText(path, fromPath, true);
  }

  // ----- persistence -----

  async saveState() {
    const { moveFrom, ...settings } = this.settings; // moveFrom is only for this session's move
    await this.saveData({ settings, entries: this.entries });
  }
}

module.exports = CopilotStepLogPlugin;
