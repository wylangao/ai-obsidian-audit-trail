// Writes the step logs:
//  - "<Note> - Steps History.md": every Copilot run on a note, newest first
//    (created when you make a new note, updated after every Copilot run),
//  - "<Note> - Changes/<time> - <Note>.md": one new file per Copilot change,
//    linked from the Steps History, or
//  - a folded box inside the note ("inside the note" mode).
//
//   step-log-history/
//     Essay - Steps History.md
//     Essay - Changes/
//       2026-12-02 194136 - Essay.md

const { TFile, normalizePath } = require("obsidian");
const { formatCentral, parseStamp } = require("../core/text");
const {
  noteHistoryPathFor,
  renderNoteHistory,
  changesFolderFor,
  changePathFor,
  renderChangeNote,
  renderInlineBlock,
  applyBlock,
  hasBlock,
  removeBlock,
} = require("../core/render");

const centralTime = (copilotStamp) => formatCentral(parseStamp(copilotStamp)) || copilotStamp;

class HistoryNotes {
  /**
   * @param {import("./VaultPaths").VaultPaths} paths
   * @param {() => object} getSettings
   */
  constructor(app, paths, getSettings) {
    this.app = app;
    this.paths = paths;
    this.getSettings = getSettings;
  }

  /** The vault path of a note's Steps History. */
  pathFor(notePath) {
    return normalizePath(noteHistoryPathFor(notePath, this.paths.historyFolder()));
  }

  /** The vault path of a note's "- Changes" folder. */
  changesFolder(notePath) {
    return normalizePath(changesFolderFor(notePath, this.paths.historyFolder()));
  }

  /**
   * Create or update a note's Steps History, plus one change file for every
   * run that edited the note (rewritten if the run gained steps).
   * @returns the Steps History path
   */
  async write(note, allEntries) {
    const runs = allEntries.filter((e) => this.paths.entryTouches(e, note));
    const historyPath = this.pathFor(note.path);
    const changeFiles = new Map(); // entry key -> change file path
    for (const e of runs) {
      if (!this.editedNote(e, note)) continue;
      const path = normalizePath(changePathFor(note.path, e, this.paths.historyFolder()));
      await this.writeFile(path, renderChangeNote(note.path, e, { historyPath, formatTime: centralTime }));
      changeFiles.set(e.key, path);
    }
    await this.writeFile(historyPath, renderNoteHistory(note.path, runs, centralTime, (e) => changeFiles.get(e.key) || null));
    return historyPath;
  }

  editedNote(entry, note) {
    return entry.edited.some((t) => this.paths.resolve(t)?.path === note.path);
  }

  /** A brand-new note gets an empty Steps History right away. */
  async createFor(note) {
    const path = this.pathFor(note.path);
    if (!this.app.vault.getAbstractFileByPath(path)) await this.writeFile(path, renderNoteHistory(note.path, [], centralTime));
  }

  /** Keep the Steps History and the Changes folder with their note after a rename or move. */
  async renameFor(oldNotePath, note, allEntries) {
    await this.move(this.pathFor(oldNotePath), this.pathFor(note.path));
    await this.move(this.changesFolder(oldNotePath), this.changesFolder(note.path));
    if (this.app.vault.getAbstractFileByPath(this.pathFor(note.path))) await this.write(note, allEntries); // refresh names and links
  }

  async move(fromPath, toPath) {
    const vault = this.app.vault;
    const from = vault.getAbstractFileByPath(fromPath);
    if (!from || vault.getAbstractFileByPath(toPath)) return;
    await this.paths.ensureFolder(toPath.split("/").slice(0, -1).join("/"));
    await vault.rename(from, toPath);
  }

  /** The note's Steps History file, or null if it has none. */
  fileFor(notePath) {
    const f = this.app.vault.getAbstractFileByPath(this.pathFor(notePath));
    return f instanceof TFile ? f : null;
  }

  /** Move a note's Steps History and Changes folder to the trash (respects the user's trash setting). */
  async trashFor(notePath) {
    const f = this.fileFor(notePath);
    if (f) await this.app.fileManager.trashFile(f);
    const changes = this.app.vault.getAbstractFileByPath(this.changesFolder(notePath));
    if (changes) await this.app.fileManager.trashFile(changes);
  }

  async writeFile(path, content) {
    const vault = this.app.vault;
    const existing = vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) {
      // Vault.process for background edits (Obsidian guideline); skip if unchanged.
      if ((await vault.cachedRead(existing)) !== content) await vault.process(existing, () => content);
      return;
    }
    await this.paths.ensureFolder(path.split("/").slice(0, -1).join("/"));
    await vault.create(path, content);
  }

  /** "Inside the note" mode: rewrite the folded box from all entries for this note. */
  async writeInline(file, allEntries) {
    const s = this.getSettings();
    const mine = allEntries
      .filter((e) => this.paths.entryTouches(e, file))
      .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
      .slice(-s.maxEntriesPerNote);
    if (!mine.length) return;
    const block = renderInlineBlock(mine, s);
    await this.app.vault.process(file, (text) => applyBlock(text, block));
  }

  /** Remove the link line or box that older versions added. */
  async removeOldBlock(file) {
    await this.app.vault.process(file, (text) => (hasBlock(text) ? removeBlock(text) : text));
  }
}

module.exports = { HistoryNotes };
