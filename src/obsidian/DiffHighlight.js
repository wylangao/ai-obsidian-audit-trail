// GitHub-style diff drawn in the open note's editor (Live Preview and Source mode):
//   - text the AI added: green highlight
//   - text the AI removed: shown in red, struck through, where it used to be
//   - a gutter with line numbers: "+" green on lines with additions,
//     "−" red on lines where text was removed, "±" on lines with both
// The ranges come from core/inline.js; this file only draws them.
// Uses CodeMirror 6, which Obsidian provides to plugins.

const { StateField, StateEffect } = require("@codemirror/state");
const { Decoration, EditorView, WidgetType, gutter, GutterMarker } = require("@codemirror/view");

/** Effect carrying a new diff ({ added, removed, lines }) or null to clear it. */
const setDiff = StateEffect.define();

class RemovedText extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }
  eq(other) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "csl-inline-removed";
    span.textContent = this.text;
    span.setAttribute("aria-label", "Removed by AI");
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

const SIGN = { added: "+", removed: "−", changed: "±" };

class LineNumber extends GutterMarker {
  constructor(n, kind) {
    super();
    this.n = n;
    this.kind = kind || "";
  }
  eq(other) {
    return other.n === this.n && other.kind === this.kind;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = `csl-gutter-line${this.kind ? ` is-${this.kind}` : ""}`;
    el.textContent = `${this.n} ${SIGN[this.kind] || " "}`;
    return el;
  }
}

/** Decorations for one diff, in document order. */
function buildDecorations(state, diff) {
  const docLen = state.doc.length;
  const ranges = [];
  for (const [n, kind] of diff.lines) {
    if (n > state.doc.lines) continue;
    ranges.push(Decoration.line({ class: `csl-line-${kind}` }).range(state.doc.line(n).from));
  }
  for (const r of diff.added) {
    if (r.to > docLen) continue;
    ranges.push(Decoration.mark({ class: "csl-inline-added" }).range(r.from, r.to));
  }
  for (const r of diff.removed) {
    ranges.push(Decoration.widget({ widget: new RemovedText(r.text), side: -1 }).range(Math.min(r.at, docLen)));
  }
  return Decoration.set(ranges, true);
}

/** The diff shown in one editor: { decorations, lines } (lines: Map line -> kind). */
const diffField = StateField.define({
  create: () => ({ decorations: Decoration.none, lines: null }),
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setDiff)) return e.value ? { decorations: buildDecorations(tr.state, e.value), lines: e.value.lines } : { decorations: Decoration.none, lines: null };
    }
    // Typing moves the highlights along until the plugin recomputes them.
    return tr.docChanged ? { ...value, decorations: value.decorations.map(tr.changes) } : value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

/** Line numbers, only while a diff is shown. */
const diffGutter = gutter({
  class: "csl-diff-gutter",
  lineMarker(view, line) {
    const { lines } = view.state.field(diffField);
    if (!lines) return null;
    const n = view.state.doc.lineAt(line.from).number;
    return new LineNumber(n, lines.get(n));
  },
  lineMarkerChange: (update) => update.transactions.some((tr) => tr.effects.some((e) => e.is(setDiff))) || update.docChanged,
  initialSpacer: () => new LineNumber(999, "changed"),
});

/** Marks the editor while a diff is shown, so the gutter only takes space then. */
const diffClass = EditorView.editorAttributes.compute([diffField], (state) => (state.field(diffField).lines ? { class: "csl-diff-on" } : {}));

/** Register once with Plugin.registerEditorExtension. */
const diffExtension = [diffField, diffGutter, diffClass];

/** The diff each editor is showing, so an unchanged one isn't redrawn. */
const shown = new WeakMap();

/** Show a diff in a MarkdownView's editor, or clear it (diff = null). */
function showDiff(markdownView, diff) {
  const cm = markdownView && markdownView.editor && markdownView.editor.cm;
  if (!cm || !cm.state.field(diffField, false)) return false;
  if (shown.has(cm) && shown.get(cm) === diff) return true;
  shown.set(cm, diff);
  cm.dispatch({ effects: setDiff.of(diff) });
  return true;
}

module.exports = { diffExtension, showDiff };
