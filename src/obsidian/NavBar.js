// The « ‹ 1/3 › » bar in a pane's header toolbar, left of the Copilot icon.
// On a note it steps through the note's versions; on a step log it steps
// through the note's change logs.
// Each open note pane gets its own bar, so it stays visible when you click
// into the Copilot chat or another pane.

const { setIcon } = require("obsidian");

const BAR_CLASS = "csl-bar";
const ICON_CLASSES = "clickable-icon view-action csl-btn";

/** Buttons in order. `disabledWhen` names a barState flag. */
const BUTTONS = [
  { move: "first", icon: "chevrons-left", label: "First version", disabledWhen: "atStart" },
  { move: "prev", icon: "chevron-left", label: "Previous version", disabledWhen: "atStart" },
  { counter: true },
  { move: "next", icon: "chevron-right", label: "Next version", disabledWhen: "atEnd" },
  { move: "latest", icon: "chevrons-right", label: "Most recent version", disabledWhen: "atEnd" },
];

class NavBar {
  /** Remove the bar from one pane. */
  static clear(view) {
    view.containerEl.querySelectorAll(`.${BAR_CLASS}`).forEach((el) => el.remove());
  }

  /** Remove every bar (on unload). */
  static clearAll() {
    document.querySelectorAll(`.${BAR_CLASS}`).forEach((el) => el.remove());
  }

  /**
   * Draw the bar in one pane.
   * @param view     the MarkdownView showing the note or step log
   * @param state    barState() (core/versions) or logBarState() (core/logs);
   *                 an optional state.text replaces the "2 / 3" counter;
   *                 an optional state.stamp (a time) is shown before it
   * @param options  { tooltip, onMove(move), links: [{ icon, label, onClick }] }
   *                 links: extra buttons after the arrows (open note, Steps History…);
   *                 a link with `text` is a text button (`active` = pressed)
   */
  static render(view, state, { tooltip, onMove, links = [] }) {
    NavBar.clear(view);
    const actions = view.containerEl.querySelector(".view-header .view-actions");
    if (!actions || !state) return;

    const bar = document.createElement("div");
    bar.className = BAR_CLASS;
    const copilotIcon = actions.querySelector('[aria-label*="copilot" i]');
    if (copilotIcon) actions.insertBefore(bar, copilotIcon);
    else actions.prepend(bar);

    for (const b of BUTTONS) {
      if (b.counter) {
        // Optional time of the change, before the counter ("Dec 2, 8:29 PM  Change 6 / 6").
        if (state.stamp) bar.createSpan({ cls: "csl-label csl-stamp", text: state.stamp, attr: { "aria-label": tooltip } });
        bar.createSpan({
          cls: "csl-label",
          text: state.text || (state.edited ? `Edited · ${state.total}` : `${state.index + 1} / ${state.total}`),
          attr: { "aria-label": tooltip },
        });
        continue;
      }
      const btn = NavBar.button(bar, b.icon, b.label, () => onMove(b.move));
      if (state[b.disabledWhen]) btn.addClass("is-disabled");
    }

    for (const l of links) {
      if (l.text) {
        // A text button, e.g. the "+12 −3" diff badge.
        const el = bar.createEl("a", { cls: `clickable-icon view-action csl-badge${l.active ? " is-active" : ""}`, text: l.text, attr: { "aria-label": l.label } });
        el.addEventListener("click", l.onClick);
      } else NavBar.button(bar, l.icon, l.label, l.onClick);
    }
  }

  static button(parent, icon, label, onClick) {
    const el = parent.createEl("a", { cls: ICON_CLASSES, attr: { "aria-label": label } });
    setIcon(el, icon);
    el.addEventListener("click", onClick);
    return el;
  }
}

module.exports = { NavBar };
