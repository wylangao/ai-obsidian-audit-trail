// Writes the AI Evidence audit trail:
//  - "<Note> - Steps History.md": every Copilot run on a note, newest first
//    (created when you make a new note, updated after every Copilot run),
//  - "<Note> - Receipts/<time> - <Note>.md": one receipt per Copilot change,
//    linked from the Steps History, with what changed and fingerprints,
//  - "<Note> - Snapshots/": the note frozen before each prompt, and after,
//  - "Audit Trail.md": every receipt in the vault, newest first, or
//  - a folded box inside the note ("inside the note" mode).
//
//   AI Evidence/
//     Audit Trail.md
//     Essay - Steps History.md
//     Essay - Receipts/
//       2026-12-02 194136 - Essay.md      (the receipt)
//     Essay - Snapshots/
//       2026-12-02 194136 - Before.md     (the note frozen before the prompt)
//       2026-12-02 194136 - After.md      (the note after the run)

const { TFile, normalizePath } = require("obsidian");
const { formatCentral, parseStamp, isoLocal, createdOf, noExt } = require("../core/text");
const {
  noteHistoryPathFor,
  renderNoteHistory,
  changesFolderFor,
  changePathFor,
  snapshotsFolderFor,
  snapshotPathFor,
  renderChangeNote,
  renderInlineBlock,
  applyBlock,
  hasBlock,
  removeBlock,
} = require("../core/render");
const { renderDiff, diffStats } = require("../core/diff");
const { renderAuditTrail, verifyReceipt } = require("../core/audit");

const AUDIT_TRAIL = "Audit Trail.md";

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

  /**
   * The "created" property for a note we rewrite: kept from the note if it has
   * one, else the file's creation time, else now (a brand-new file).
   */
  async createdFor(path) {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) return isoLocal(Date.now());
    const kept = createdOf(await this.app.vault.cachedRead(f));
    if (kept) return kept;
    return isoLocal(f.stat && f.stat.ctime ? f.stat.ctime : Date.now());
  }

  /** The vault path of a note's "- Receipts" folder. */
  changesFolder(notePath) {
    return normalizePath(changesFolderFor(notePath, this.paths.historyFolder()));
  }

  /**
   * Create or update a note's Steps History, plus one receipt for every
   * run that edited the note (rewritten if the run gained steps).
   * @returns the Steps History path
   */
  async write(note, allEntries) {
    const runs = allEntries.filter((e) => this.paths.entryTouches(e, note));
    const historyPath = this.pathFor(note.path);
    const changeFiles = new Map(); // entry key -> receipt path
    for (const e of runs) {
      if (!this.editedNote(e, note)) continue;
      const path = this.receiptPath(note.path, e);
      const ev = await this.evidenceFor(note.path, e);
      await this.writeFile(path, renderChangeNote(note.path, e, { historyPath, formatTime: centralTime, ...ev }));
      changeFiles.set(e.key, path);
    }
    const created = await this.createdFor(historyPath);
    await this.writeFile(historyPath, renderNoteHistory(note.path, runs, centralTime, (e) => changeFiles.get(e.key) || null, { created }));
    return historyPath;
  }

  /** The vault path of a note's "- Snapshots" folder. */
  snapshotsFolder(notePath) {
    return normalizePath(snapshotsFolderFor(notePath, this.paths.historyFolder()));
  }

  snapshotPath(notePath, entry, which) {
    return normalizePath(snapshotPathFor(notePath, entry, this.paths.historyFolder(), which));
  }

  /**
   * Freeze one run's snapshots as .md files. "Before" is written once and
   * never changed. "After" follows the run if Copilot keeps editing.
   * @param before  the note's text just before the prompt, or null if unknown
   */
  async writeSnapshots(notePath, entry, before, after) {
    const beforePath = this.snapshotPath(notePath, entry, "before");
    if (before != null && !this.app.vault.getAbstractFileByPath(beforePath)) await this.writeFile(beforePath, before);
    await this.writeFile(this.snapshotPath(notePath, entry, "after"), after);
  }

  /** The vault path of one run's receipt for a note. */
  receiptPath(notePath, entry) {
    return normalizePath(changePathFor(notePath, entry, this.paths.historyFolder()));
  }

  async readIfExists(path) {
    const f = this.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile ? this.app.vault.cachedRead(f) : null;
  }

  /** A run's snapshots for a note: { before, after } text (null = no file). */
  async snapshotTexts(notePath, entry) {
    return {
      before: await this.readIfExists(this.snapshotPath(notePath, entry, "before")),
      after: await this.readIfExists(this.snapshotPath(notePath, entry, "after")),
    };
  }

  /**
   * What a receipt shows besides the run's steps, read from its snapshots:
   * the "What changed" diff, word counts, the fingerprints and snapshot links.
   */
  async evidenceFor(notePath, entry) {
    const proof = (entry.proof && entry.proof[notePath]) || null;
    const texts = await this.snapshotTexts(notePath, entry);
    if (texts.after == null) return { proof };
    const strip = noExt;
    const links = {
      before: texts.before == null ? null : strip(this.snapshotPath(notePath, entry, "before")),
      after: strip(this.snapshotPath(notePath, entry, "after")),
    };
    const stats = texts.before == null ? null : diffStats(texts.before, texts.after);
    return { proof, links, stats, diff: renderDiff(texts.before, texts.after, links) };
  }

  /** Check one receipt's snapshots against its fingerprints (core/audit.verifyReceipt). */
  async verify(notePath, entry) {
    const proof = (entry.proof && entry.proof[notePath]) || null;
    return verifyReceipt(proof, await this.snapshotTexts(notePath, entry));
  }

  /**
   * Every receipt in the vault, for "Audit Trail.md" and the verify command.
   * @param notes  [{ path, entries }]: each changed note and the runs that edited it
   */
  async auditRows(notes) {
    const rows = [];
    for (const { path, entries } of notes) {
      for (const e of entries) {
        const receiptPath = this.receiptPath(path, e);
        if (!this.app.vault.getAbstractFileByPath(receiptPath)) continue;
        const proof = (e.proof && e.proof[path]) || null;
        let stats = proof && proof.added != null ? proof : null; // word counts saved with the fingerprints
        if (!stats) {
          const texts = await this.snapshotTexts(path, e);
          if (texts.before != null && texts.after != null) stats = diffStats(texts.before, texts.after);
        }
        rows.push({
          time: e.time,
          requestTime: e.requestTime,
          notePath: path,
          request: e.request,
          receiptPath,
          removed: stats ? stats.removed : null,
          added: stats ? stats.added : null,
          status: await this.verify(path, e),
        });
      }
    }
    return rows;
  }

  /** The vault path of "Audit Trail.md". */
  auditTrailPath() {
    return normalizePath(`${this.paths.historyFolder()}/${AUDIT_TRAIL}`);
  }

  /** Rewrite "Audit Trail.md" from every receipt. @returns the rows written */
  async writeAuditTrail(notes) {
    const rows = await this.auditRows(notes);
    const created = await this.createdFor(this.auditTrailPath());
    await this.writeFile(this.auditTrailPath(), renderAuditTrail(rows, centralTime, { created }));
    return rows;
  }

  editedNote(entry, note) {
    return entry.edited.some((t) => this.paths.resolve(t)?.path === note.path);
  }

  /** A brand-new note gets an empty Steps History right away. */
  async createFor(note) {
    const path = this.pathFor(note.path);
    if (!this.app.vault.getAbstractFileByPath(path)) await this.writeFile(path, renderNoteHistory(note.path, [], centralTime, undefined, { created: isoLocal(Date.now()) }));
  }

  /** Keep the Steps History and the Changes folder with their note after a rename or move. */
  async renameFor(oldNotePath, note, allEntries) {
    await this.move(this.pathFor(oldNotePath), this.pathFor(note.path));
    await this.move(this.changesFolder(oldNotePath), this.changesFolder(note.path));
    await this.move(this.snapshotsFolder(oldNotePath), this.snapshotsFolder(note.path));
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

  /** Move a note's Steps History, Receipts and Snapshots folders to the trash (respects the user's trash setting). */
  async trashFor(notePath) {
    const f = this.fileFor(notePath);
    if (f) await this.app.fileManager.trashFile(f);
    for (const folder of [this.changesFolder(notePath), this.snapshotsFolder(notePath)]) {
      const f = this.app.vault.getAbstractFileByPath(folder);
      if (f) await this.app.fileManager.trashFile(f);
    }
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
