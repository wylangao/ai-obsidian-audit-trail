// The step graph view must not override Obsidian's own view lifecycle methods.
// (A helper named open() broke the view: Obsidian calls View.open(containerEl).)
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "obsidian") return { ItemView: class {}, MarkdownRenderer: {}, TFile: class {} };
  return realLoad.call(this, request, ...rest);
};
const { StepGraphView } = require("../src/obsidian/StepGraphView");
Module._load = realLoad;

const RESERVED = ["open", "close", "load", "unload", "onload", "onunload", "register", "addChild", "removeChild", "onResize", "onPaneMenu", "getEphemeralState", "setEphemeralState"];

test("StepGraphView doesn't override Obsidian view/component methods", () => {
  const own = Object.getOwnPropertyNames(StepGraphView.prototype);
  for (const name of RESERVED) assert.ok(!own.includes(name), `StepGraphView defines ${name}()`);
  for (const name of ["getViewType", "getDisplayText", "getIcon", "getState", "setState", "onOpen", "onClose"]) assert.ok(own.includes(name), name);
});
