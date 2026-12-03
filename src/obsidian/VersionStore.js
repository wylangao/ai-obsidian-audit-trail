// Saves each note's versions to disk and remembers recent note text in memory.
//
// Versions live in the plugin folder, one JSON file per note:
//   .obsidian/plugins/copilot-step-log/versions/<note>_<hash>.json

const { normalizePath } = require("obsidian");

const RECENT_PER_NOTE = 15;

class VersionStore {
  constructor(app, pluginDir) {
    this.app = app;
    this.dir = normalizePath(`${pluginDir}/versions`);
    this.cache = new Map(); // note path -> version list
    this.recent = new Map(); // note path -> [{ t, content }], memory only
    this.positions = new Map(); // note path -> index shown by the bar (null = live)
  }

  fileFor(notePath) {
    let h = 0;
    for (const c of notePath) h = (h * 31 + c.charCodeAt(0)) | 0;
    const safe = notePath.replace(/[^A-Za-z0-9]+/g, "_").slice(-60);
    return normalizePath(`${this.dir}/${safe}_${(h >>> 0).toString(36)}.json`);
  }

  async load(notePath) {
    if (this.cache.has(notePath)) return this.cache.get(notePath);
    const adapter = this.app.vault.adapter;
    const file = this.fileFor(notePath);
    let list = [];
    try {
      if (await adapter.exists(file)) list = JSON.parse(await adapter.read(file)).versions || [];
    } catch (e) {
      list = [];
    }
    this.cache.set(notePath, list);
    return list;
  }

  async save(notePath, list) {
    this.cache.set(notePath, list);
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(this.dir))) await adapter.mkdir(this.dir);
    await adapter.write(this.fileFor(notePath), JSON.stringify({ note: notePath, versions: list }));
  }

  /** Forget a note's versions (when its history is deleted). */
  async remove(notePath) {
    const file = this.fileFor(notePath);
    if (await this.app.vault.adapter.exists(file)) await this.app.vault.adapter.remove(file);
    this.cache.delete(notePath);
    this.recent.delete(notePath);
    this.positions.delete(notePath);
  }

  /** Move a note's versions when the note is renamed or moved. */
  async rename(oldPath, newPath) {
    const list = await this.load(oldPath);
    if (list.length) await this.save(newPath, list);
    const oldFile = this.fileFor(oldPath);
    if (list.length && (await this.app.vault.adapter.exists(oldFile))) await this.app.vault.adapter.remove(oldFile);
    this.cache.delete(oldPath);
    if (this.recent.has(oldPath)) this.recent.set(newPath, this.recent.get(oldPath));
    this.recent.delete(oldPath);
    this.positions.delete(oldPath);
  }

  /** Remember a note's current text, so the text from before a Copilot edit is known later. */
  async remember(file) {
    const content = await this.app.vault.cachedRead(file);
    const list = this.recent.get(file.path) || [];
    if (list.length && list[list.length - 1].content === content) return;
    list.push({ t: Date.now(), content });
    while (list.length > RECENT_PER_NOTE) list.shift();
    this.recent.set(file.path, list);
  }

  snapshots(notePath) {
    return this.recent.get(notePath) || [];
  }

  position(notePath) {
    return this.positions.has(notePath) ? this.positions.get(notePath) : null;
  }

  setPosition(notePath, pos) {
    this.positions.set(notePath, pos);
  }
}

module.exports = { VersionStore };
