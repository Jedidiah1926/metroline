import type { Vec } from "./types";
import { $, svg } from "./dom";
import { duplicate, nudge, removeSelected } from "./edit";
import { itemOf } from "./legend";
import { refresh } from "./panel";
import { closePop } from "./popup";
import { app, stepHistory } from "./state";
import { TOOLS, finishDraft, setTool } from "./tools";
import { fit, zoom } from "./view";

document.addEventListener("keydown", (e) => {
  const focus = document.activeElement as HTMLInputElement | null,
    inp =
      /INPUT|SELECT|TEXTAREA/.test(focus?.tagName || "") &&
      !["checkbox", "range", "color"].includes(focus!.type),
    k = e.key.toLowerCase(),
    c = e.ctrlKey || e.metaKey;
  if (e.key == "Escape") {
    if (!$("#pop").hidden) {
      closePop();
      return;
    }
    if (inp) {
      focus!.blur();
      return;
    }
    if (app.linking) {
      app.linking = null;
      refresh();
      return;
    }
    app.gather = false;
    if (app.draft) {
      app.draft = null;
      app.ghost = null;
      refresh();
      return;
    }
    if (app.tool != "sel") setTool("sel");
    else if (itemOf()) {
      app.leg = null;
      refresh();
    } else {
      app.sel = [];
      app.vertex = null;
      refresh();
    }
    return;
  }
  /* 노선을 그리다 Alt를 눌렀다 떼면 브라우저 메뉴로 넘어가지 않게 */
  if (e.key == "Alt" && app.tool == "line") {
    e.preventDefault();
    return;
  }
  if (inp) {
    if (e.key == "Enter") focus!.blur();
    return;
  }
  if (c && k == "z") {
    e.preventDefault();
    e.shiftKey ? stepHistory(app.redo, app.undo) : stepHistory(app.undo, app.redo);
    return;
  }
  if (c && k == "y") {
    e.preventDefault();
    stepHistory(app.redo, app.undo);
    return;
  }
  if (c && k == "d") {
    e.preventDefault();
    duplicate();
    return;
  }
  if (c) return;
  if (e.key == "Enter" && app.draft) {
    e.preventDefault();
    finishDraft();
    return;
  }
  if (e.key == "Backspace" || e.key == "Delete") {
    e.preventDefault();
    if (app.draft) {
      app.draft.pts.pop();
      if (!app.draft.pts.length) app.draft = null;
      refresh();
    } else removeSelected();
    return;
  }
  if (e.key == " " && !/BUTTON|INPUT|TEXTAREA/.test(focus?.tagName || "")) {
    e.preventDefault();
    app.space = true;
    svg.style.cursor = "grab";
    return;
  }
  const s = e.shiftKey ? 10 : 1,
    arrow = (
      { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, Vec>
    )[e.key];
  if (arrow && focus?.type != "range" && app.sel.length) {
    e.preventDefault();
    nudge(...arrow);
    return;
  }
  if (k == "0") {
    fit();
    return;
  }
  if (k == "=" || k == "+") {
    zoom(1.25);
    return;
  }
  if (k == "-") {
    zoom(0.8);
    return;
  }
  const t = TOOLS.find((t) => t && (t[2].toLowerCase() == k || "Key" + t[2] == e.code));
  if (t) setTool(t[0]);
});

document.addEventListener("keyup", (e) => {
  if (e.key == " ") {
    app.space = false;
    svg.style.cursor = app.tool == "sel" ? "default" : app.tool == "hand" ? "grab" : "crosshair";
  }
});
