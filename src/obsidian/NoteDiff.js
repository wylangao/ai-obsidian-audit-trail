// The GitHub-style diff in an open note: the note now vs. the note before the
// last AI change. Works out what to compare with, computes the diff (cached,
// since the bar redraws often) and makes the "+12 −3" toolbar badge.
// Drawing in the editor is obsidian/DiffHighlight.js; the diff is core/inline.js.

const { formatCentral, parseStamp } = require("../core/text");
const { inlineDiff, lineRanges, diffBadge } = require("../core/inline");
const { showDiff } = require("./DiffHighlight");

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

class NoteDiff {
  constructor(plugin) {
    this.plugin = plugin;
    this.hidden = new Set(); // notes whose highlights you switched off
    this.bases = new Map(); // note path -> base (null = AI never changed it)
    this.last = new Map(); // note path -> { base, now, diff }: skip recomputing an unchanged diff
  }

  /** Forget cached bases (after a new Copilot run, a rename or a delete). */
  invalidate() {
    this.bases.clear();
    this.last.clear();
  }

  /**
   * What the note is compared with: its text frozen before the latest AI
   * change (the newest receipt's Before snapshot), or the newest "Before
   * Copilot" version for older runs. Null if AI hasn't changed the note.
   * @returns {{ text, when, request } | null}
   */
  async base(notePath) {
    if (this.bases.has(notePath)) return this.bases.get(notePath);
    const { history, store } = this.plugin;
    let found = null;
    const runs = this.plugin.runsThatEdited(notePath).sort((a, b) => (a.time < b.time ? 1 : -1));
    for (const e of runs) {
      const texts = await history.snapshotTexts(notePath, e);
      if (texts.before != null) {
        found = { text: texts.before, when: formatCentral(parseStamp(e.time)) || e.time, request: e.request };
        break;
      }
    }
    if (!found) {
      const list = await store.load(notePath);
      const v = list.slice().reverse().find((x) => String(x.label || "").startsWith("Before Copilot"));
      if (v) found = { text: v.content, when: formatCentral(v.t) || v.at || "", request: "" };
    }
    this.bases.set(notePath, found);
    return found;
  }

  /** The diff for a note's current text, reusing the last one if nothing changed. */
  diffFor(notePath, base, now) {
    const last = this.last.get(notePath);
    if (last && last.base === base.text && last.now === now) return last.diff;
    const d = inlineDiff(base.text, now);
    const diff = d.lines.size ? d : null;
    this.last.set(notePath, { base: base.text, now, diff });
    return diff;
  }

  /**
   * Draw (or clear) the highlights in a note pane and return the toolbar badge
   * link, or null when there is nothing to show.
   * @param live  true when the bar shows the note's live text (not an older version)
   * @param redraw  called after the badge is clicked
   */
  async apply(view, file, live, redraw) {
    const base = live ? await this.base(file.path) : null;
    if (view.file !== file) return null; // the pane switched notes meanwhile
    const diff = base ? this.diffFor(file.path, base, view.editor ? view.editor.getValue() : await this.plugin.app.vault.cachedRead(file)) : null;
    const hidden = this.hidden.has(file.path);
    showDiff(view, diff && !hidden && this.plugin.settings.highlightAIChanges ? diff : null);
    if (!diff) return null;
    return {
      text: diffBadge(diff.stats),
      active: !hidden,
      label: [
        `${hidden ? "Show" : "Hide"} AI changes, like a GitHub diff`,
        `Compared with the note before the last AI change (${base.when}${base.request ? `: “${base.request}”` : ""})`,
        `${plural(diff.stats.added, "word")} added (green) · ${diff.stats.removed} removed (red) · ${diff.lines.size === 1 ? "line" : "lines"} ${lineRanges(diff.lines)}`,
      ].join("\n"),
      onClick: () => {
        if (hidden) this.hidden.delete(file.path);
        else this.hidden.add(file.path);
        redraw();
      },
    };
  }
}

module.exports = { NoteDiff };
