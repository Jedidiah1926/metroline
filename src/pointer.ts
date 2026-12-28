import type { Arrow, Grabbed, ItemKind, Layer, Point, Selection, Station, Vec, VertexRef } from "./types";
import { alignCorners, unbend } from "./align";
import { $, svg } from "./dom";
import { lineAt, rooted, setOrder, shiftOf, shownPath } from "./bundle";
import { clearNames, dragEnd, dragSide, sortEnds, toggleStop, trackOf } from "./express";
import { hostsOf, intersect } from "./geometry";
import { haul, startHaul } from "./haul";
import { drawPanel, refresh } from "./panel";
import { closePop } from "./popup";
import { dropAt, itemAt, itemOf, legend, loosen, resize } from "./legend";
import { CHIP, chipsAt, draw, drawOverlay } from "./render";
import { addVertex, ride, riders, twins } from "./riders";
import { GRID, snapStation, snapVertex, toGrid } from "./snap";
import {
  app,
  commit,
  getItem,
  isSel,
  locked,
  onlySelected,
  options,
  pathOf,
  snapshot,
  updateUndoButtons,
  visible,
} from "./state";
import { crossingOf, linesAt, linkCrossings, snapStop, spots, tidyMoved, tidyName } from "./stations";
import { scheduleSave } from "./storage";
import { connect } from "./links";
import { toast } from "./toast";
import { dragSlashes } from "./transfer";
import { addPath, clickTool, finishDraft, grabAt, hoverTool } from "./tools";
import { clone, point, round1, roundVec } from "./util";
import { setView, toMap, zoom } from "./view";

const pointers = new Map<number, Vec>();

let pinch: { d: number; x: number; y: number } | null = null;

export function select(s?: Selection, add?: boolean) {
  if (s && add) {
    const i = app.sel.findIndex((x) => x.t == s.t && x.id == s.id);
    i < 0 ? app.sel.push(s) : app.sel.splice(i, 1);
    app.sel = app.sel.filter((x) => x.t != "line");
  } else {
    app.sel = s ? [s] : [];
    app.gather = false;
    app.linking = null;
  }
  app.vertex = null;
  app.leg = null;
  if (s?.t == "path") {
    const p = pathOf(s.id);
    if (p?.k == "line") app.lineId = p.line;
  }
  if (s) app.tab = "prop";
}

svg.addEventListener("pointerdown", (e) => {
  closePop();
  const focus = document.activeElement;
  if (focus instanceof HTMLElement && focus !== document.body) focus.blur();
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  try {
    svg.setPointerCapture(e.pointerId);
  } catch {}
  if (pointers.size == 2) {
    if (app.drag?.pre && app.drag.moved) {
      app.map = JSON.parse(app.drag.pre);
      app.undo.pop();
      updateUndoButtons();
    }
    app.drag = null;
    app.guides = [];
    app.ghost = null;
    if (app.draft?.rect) app.draft = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
    draw();
    return;
  }
  const p = toMap(e.clientX, e.clientY),
    c: Vec = [e.clientX, e.clientY],
    D = { c, p, v0: { ...app.view }, moved: false, e };
  if (e.button == 1 || app.space || app.tool == "hand") {
    app.drag = { ...D, t: "pan" };
    return;
  }
  if (e.button) return;
  const grab = app.tool == "st" ? grabAt(p) : null;
  if (app.tool != "sel" && !grab) {
    app.drag = { ...D, t: "tool" };
    if (e.pointerType != "mouse") hoverTool(e);
    return;
  }
  app.ghost = null;
  const T =
      (grab &&
        document.querySelector(
          `#hits [data-t="st"][data-id="${CSS.escape(grab.s.id)}"]${grab.txt ? "[data-txt]" : ":not([data-txt],[data-tr])"}`,
        )) ||
      (e.target as Element),
    pre = snapshot();
  const v = T.closest<SVGElement>("[data-v]"),
    m = T.closest<SVGElement>("[data-mid]"),
    d = T.closest<SVGElement>("[data-dot]"),
    al = T.closest<SVGElement>("[data-align]"),
    f = T.closest<SVGElement>("[data-chip],[data-near]"),
    h = T.closest<SVGElement>("[data-t]");
  /* 꼭짓점 손잡이는 선 하나만 골랐을 때 나온다 */
  const only = onlySelected("path");
  if (al && only) {
    app.drag = { ...D, t: "align", i: +al.dataset.align! };
    return;
  }
  if (v && only) {
    const q = only,
      i = +v.dataset.v!;
    app.vertex = i;
    app.drag = {
      ...D,
      t: "vert",
      g: shiftOf(q, i),
      tip: rooted(q, i),
      pre,
      q: q.id,
      i,
      tw: twins(q, q.pts[i]),
      R: q.k == "line" ? riders() : [],
    };
    draw();
    drawPanel();
    return;
  }
  const grip = T.closest<SVGElement>("[data-grip]"),
    L = grip && legend();
  if (L) {
    app.drag = { ...D, t: "size", pre, d: grip.dataset.grip!, b: { x: L.x, y: L.y, w: L.w, h: L.h } };
    return;
  }
  const ex = T.closest<SVGElement>("[data-end],[data-stop]"),
    e1 = onlySelected("ex");
  if (ex && e1) {
    sortEnds(e1);
    app.drag = {
      ...D,
      t: "ex",
      pre,
      id: e1.id,
      k: (ex.dataset.end as "a" | "b" | undefined) ?? "stop",
      st: ex.dataset.stop,
    };
    return;
  }
  if (m && only) {
    const i = +m.dataset.mid!;
    app.drag = { ...D, t: "mid", pre, g: shiftOf(only, i, (i + 1) % only.pts.length), q: only.id, i };
    return;
  }
  const one = T.closest("[data-haul]") && onlySelected("st"),
    H = one && startHaul(one);
  if (H) {
    app.drag = { ...D, t: "haul", pre, h: H, was: spots() };
    return;
  }
  if (f) {
    const at = chipsAt(onlySelected("st")!);
    if (at)
      app.drag = {
        ...D,
        t: "order",
        pre,
        ...at,
        now: at.ids,
        was: spots(),
        i: +(f.dataset.chip ?? f.dataset.near!),
        x: p[0],
      };
    return;
  }
  /* 이을 역을 기다리는 중에는 역만 고를 수 있다 */
  const from = app.linking && onlySelected("st");
  if (from) {
    if (h?.dataset.t == "st" && h.dataset.id != from.id) connect(from.id, h.dataset.id!, app.linking!);
    else toast("이을 다른 역을 누르세요");
    return;
  }
  /* 합칠 역을 고르는 중에는 역만, 누를 때마다 더하거나 뺀다 */
  if (app.gather) {
    const id = h?.dataset.t == "st" ? h.dataset.id! : null;
    app.drag = { ...D, t: "box", click: true, add: true, pick: id ? { t: "st", id } : undefined };
    return;
  }
  if (d) {
    app.drag = { ...D, t: "dot", pre, i: +d.dataset.dot! };
    return;
  }
  if (!h) {
    app.drag = { ...D, t: "box", click: true, add: e.shiftKey };
    return;
  }
  const s = { t: h.dataset.t as ItemKind, id: h.dataset.id! } as Selection,
    group = () => ({
      o: app.sel.map((x): Grabbed => ({ s: x, v: clone(getItem(x)!) })),
      R: app.sel.some((x) => x.t == "path" && getItem(x)?.k == "line") ? riders() : [],
    });
  if (s.t == "path") {
    if (app.sel.length > 1 && isSel("path", s.id) && !e.shiftKey) {
      app.drag = { ...D, t: "obj", pre, ...group(), click: true, pick: s };
      return;
    }
    const was = isSel("path", s.id) && app.sel.length == 1;
    if (!was || e.shiftKey) {
      app.drag = { ...D, t: "box", click: true, pick: s, add: e.shiftKey };
      return;
    }
    const q = pathOf(s.id)!,
      k = hostsOf(p, { paths: [shownPath(q)] }, 14 / app.view.k, () => true)[0];
    if (!k) {
      app.drag = {
        ...D,
        t: "whole",
        pre,
        q: q.id,
        o: clone(q.pts),
        R: q.k == "line" ? riders() : [],
        click: true,
      };
      return;
    }
    app.drag = {
      ...D,
      t: "seg",
      pre,
      q: q.id,
      i: k.i,
      j: k.j,
      a: [...q.pts[k.i]],
      b: [...q.pts[k.j]],
      ta: twins(q, q.pts[k.i]),
      tb: twins(q, q.pts[k.j]),
      R: q.k == "line" ? riders() : [],
      click: true,
    };
    return;
  }
  if (s.t == "lk") {
    app.drag = { ...D, t: "box", click: true, pick: s, add: e.shiftKey };
    return;
  }
  if (e.shiftKey) {
    select(s, true);
    refresh();
    return;
  }
  if (s.t == "ex") {
    if (!isSel("ex", s.id) || app.sel.length > 1) select(s);
    app.tab = "prop";
    app.drag = { ...D, t: "ex", pre, id: s.id, k: "side" };
    refresh();
    return;
  }
  /* 고른 범례를 한 번 더 누르면 그 안의 항목을 고른다. 항목을 고른 뒤에는 다른 항목도 바로 끈다 */
  const hit = s.t == "leg" && onlySelected("leg") ? itemAt(p) : null,
    inside = itemOf();
  if (!isSel(s.t, s.id)) select(s);
  else app.tab = "prop";
  if (hit && inside) {
    app.leg = hit;
    app.drag = { ...D, t: "item", pre, k: hit };
    draw();
    drawPanel();
    return;
  }
  app.leg = null;
  /* 지도 끝에 걸려 밀려나 있던 범례는 보이는 자리에서부터 끈다 */
  if (s.t == "leg") app.map.legend.y = Math.round(legend()?.y ?? app.map.legend.y);
  if (h.dataset.tr && app.sel.length == 1) {
    app.drag = { ...D, t: "tr", pre, id: s.id };
    draw();
    drawPanel();
    return;
  }
  const txt = h.dataset.txt && app.sel.length == 1;
  app.drag = {
    ...D,
    t: txt ? "txt" : "obj",
    pre,
    ...group(),
    /* 여럿 가운데 하나를 끌지 않고 누르기만 하면 그것만 고른다 */
    ...(app.sel.length > 1 ? { click: true, pick: s } : {}),
    ...(hit ? { leg: hit } : {}),
  };
  draw();
  drawPanel();
});

svg.addEventListener("pointermove", (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && pointers.size == 2) {
    const [a, b] = [...pointers.values()],
      d = Math.hypot(a[0] - b[0], a[1] - b[1]),
      x = (a[0] + b[0]) / 2,
      y = (a[1] + b[1]) / 2;
    app.view.x -= (x - pinch.x) / app.view.k;
    app.view.y -= (y - pinch.y) / app.view.k;
    zoom(d / (pinch.d || 1), x, y);
    pinch = { d, x, y };
    return;
  }
  let drag = app.drag;
  if (!drag) {
    if (app.tool != "sel" && app.tool != "hand") hoverTool(e);
    return;
  }
  const dc = Math.hypot(e.clientX - drag.c[0], e.clientY - drag.c[1]);
  /* 도구로 찍다가 손이 조금 떨려도 화면이 밀리지 않고 찍힌다 */
  if (!drag.moved && dc < (drag.t == "tool" && app.tool != "area" ? 9 : 4)) return;
  if (!drag.moved) {
    drag.moved = true;
    if (drag.t == "ex" && drag.k == "stop") {
      /* 정차역 동그라미를 끌면 선을 끄는 것과 같다 */
      drag.k = "side";
    }
    if (drag.pre) commit(drag.pre);
    if (drag.t == "item") loosen();
  }
  const p = toMap(e.clientX, e.clientY),
    dx = p[0] - drag.p[0],
    dy = p[1] - drag.p[1],
    free = e.altKey;
  const setV = (L: VertexRef[], q: Point | Vec) => {
    for (const [id, i] of L) {
      const v = pathOf(id)?.pts[i];
      if (v) {
        v[0] = q[0];
        v[1] = q[1];
      }
    }
  };
  if (drag.t == "mid") {
    const q = pathOf(drag.q)!,
      R = q.k == "line" ? riders() : [];
    addVertex(q, drag.i, 0.5, R);
    app.vertex = drag.i + 1;
    drag = app.drag = { ...drag, t: "vert", i: app.vertex, tw: [], R };
  }
  switch (drag.t) {
    case "pan":
    case "tool":
      if ((drag.t == "tool" && app.tool == "area" && !app.draft?.pts.length) || drag.rect) {
        drag.rect = true;
        const a: Vec = [toGrid(drag.p[0]), toGrid(drag.p[1])],
          b: Vec = [toGrid(p[0]), toGrid(p[1])];
        app.ghost = null;
        app.draft = { k: "area", pts: [a, [b[0], a[1]], b, [a[0], b[1]]], rect: true };
        drawOverlay();
        return;
      }
      if (drag.t == "tool" && drag.e.pointerType != "mouse") {
        hoverTool(e);
        return;
      }
      app.view.x = drag.v0.x - (e.clientX - drag.c[0]) / app.view.k;
      app.view.y = drag.v0.y - (e.clientY - drag.c[1]) / app.view.k;
      app.fitted = false;
      setView();
      return;
    case "vert": {
      /* 다른 선에 붙어 비켜 보이던 끝은, 혼자 떼면 제자리에 보인다 */
      const alone = drag.tip && (e.ctrlKey || e.metaKey || drag.tw.every(([id]) => id == drag.q)),
        q = pathOf(drag.q)!,
        n = snapVertex(p, q, drag.i, free, alone ? [0, 0] : drag.g, drag.tw),
        v = q.pts[drag.i];
      v[0] = n[0];
      v[1] = n[1];
      if (!e.ctrlKey && !e.metaKey) setV(drag.tw, n);
      ride(drag.R);
      break;
    }
    case "seg": {
      const q = pathOf(drag.q)!,
        n = q.pts.length,
        { a, b, i, j } = drag,
        u: Vec = [b[0] - a[0], b[1] - a[1]],
        l = Math.hypot(...u) || 1,
        N = [-u[1] / l, u[0] / l];
      let o = dx * N[0] + dy * N[1];
      /* 가로·세로 구간은 격자에, 대각선은 격자 대각선에 맞춘다 */
      const base = N[0] * a[0] + N[1] * a[1],
        st = Math.abs(N[0]) > 0.01 && Math.abs(N[1]) > 0.01 ? GRID / Math.SQRT2 : GRID;
      if (options.grid && !free) o = Math.round((base + o) / st) * st - base;
      const A: Vec = [a[0] + N[0] * o, a[1] + N[1] * o],
        pv = q.closed || i > 0 ? q.pts[(i - 1 + n) % n] : null,
        nx = q.closed || j < n - 1 ? q.pts[(j + 1) % n] : null,
        go = (P: Point | null, o0: Point, f: Vec): Vec => {
          const x = P && intersect(A, u, P, [o0[0] - P[0], o0[1] - P[1]]);
          return roundVec(x && Math.hypot(x[0] - f[0], x[1] - f[1]) < 4000 ? x : f);
        };
      setV([[q.id, i], ...drag.ta], go(pv, a, A));
      setV([[q.id, j], ...drag.tb], go(nx, b, [b[0] + N[0] * o, b[1] + N[1] * o]));
      ride(drag.R);
      break;
    }
    case "whole": {
      const q = pathOf(drag.q)!,
        x = toGrid(dx),
        y = toGrid(dy);
      q.pts = drag.o.map((v) => point(v[0] + x, v[1] + y, v[2]));
      ride(drag.R);
      break;
    }
    case "order": {
      const { ids, i, x0 } = drag,
        n = ids.length - 1,
        x = Math.min(Math.max(p[0], x0 - 10 / app.view.k), x0 + (n * CHIP + 10) / app.view.k),
        to = Math.min(n, Math.max(0, Math.round(((x - x0) * app.view.k) / CHIP))),
        now = ids.filter((_, k) => k != i);
      now.splice(to, 0, ids[i]);
      drag.x = x;
      if (now.join("\n") != drag.now.join("\n")) {
        drag.now = now;
        setOrder(onlySelected("st")!, drag.flip ? [...now].reverse() : now);
      }
      break;
    }
    case "haul":
      haul(drag.h, dx, dy, free);
      break;
    case "tr": {
      const s = getItem({ t: "st", id: drag.id });
      if (s) dragSlashes(s, p);
      break;
    }
    case "ex": {
      const e = getItem({ t: "ex", id: drag.id });
      if (e && drag.k != "stop") drag.k == "side" ? dragSide(e, p) : dragEnd(e, drag.k, p);
      break;
    }
    case "item":
      app.guides = dropAt(drag.k, dx, dy, free);
      break;
    case "size":
      resize(drag.b, drag.d, dx, dy);
      break;
    case "dot": {
      const s = onlySelected("st")!,
        n = snapStation(p, free);
      if (!drag.i) {
        s.dx += s.pts[0][0] - n[0];
        s.dy += s.pts[0][1] - n[1];
      }
      s.pts[drag.i] = n;
      break;
    }
    case "txt": {
      const s = onlySelected("st")!,
        o = drag.o[0].v as Station;
      s.dx = Math.round(o.dx + dx);
      s.dy = Math.round(o.dy + dy);
      break;
    }
    case "obj":
      for (const { s, v } of drag.o)
        if (s.t == "path" && "pts" in v)
          getItem(s)!.pts = v.pts.map((q) => point(q[0] + toGrid(dx), q[1] + toGrid(dy), q[2]));
      /* 노선을 따라온 역도 함께 골랐다면 아래에서 원래 자리 기준으로 다시 놓는다 */
      ride(drag.R);
      for (const { s, v } of drag.o) {
        const alone = drag.o.length == 1;
        if (s.t == "path" || s.t == "line") continue;
        if (s.t == "st" && "mk" in v) {
          const t = getItem(s)!;
          if (alone && v.pts.length == 1) {
            t.pts = [snapStop([v.pts[0][0] + dx, v.pts[0][1] + dy], free)];
            /* 노선이 만나는 곳으로 끌어오면 환승역이 된다 */
            const joins = v.mk == "dot" && linesAt([v.pts[0][0], v.pts[0][1]]) < 2;
            t.mk = joins && !free && linesAt([t.pts[0][0], t.pts[0][1]]) > 1 ? "cap" : v.mk;
          } else t.pts = v.pts.map((q) => [round1(q[0] + toGrid(dx)), round1(q[1] + toGrid(dy))]);
        } else if ("x" in v) {
          const t = getItem(s) as { x: number; y: number };
          if (s.t == "arr") {
            [t.x, t.y] = alone ? snapStation([v.x + dx, v.y + dy]) : [v.x + toGrid(dx), v.y + toGrid(dy)];
            /* 나란한 노선 사이에서는 가리킨 노선으로 옮겨 붙는다 */
            if (alone) (t as Arrow).line = lineAt(p, 14 / app.view.k) ?? (v as Arrow).line;
          } else {
            t.x = Math.round(v.x + dx);
            t.y = Math.round(v.y + dy);
          }
        }
      }
      break;
    case "box":
      drag.b = {
        x: Math.min(p[0], drag.p[0]),
        y: Math.min(p[1], drag.p[1]),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      drawOverlay();
      return;
  }
  draw();
});

function pointerUp(e: PointerEvent) {
  pointers.delete(e.pointerId);
  if (pinch) {
    if (pointers.size < 2) pinch = null;
    return;
  }
  const d = app.drag;
  app.drag = null;
  app.guides = [];
  if (!d || e.type == "pointercancel") {
    if (app.draft?.rect) app.draft = null;
    draw();
    return;
  }
  if (d.t == "align") {
    const q = onlySelected("path");
    tap = null;
    if (!d.moved && q) d.i < 0 ? unbend(q) : alignCorners(q, d.i);
    refresh();
    scheduleSave();
    return;
  }
  if (app.tool == "st" && !d.moved && d.t == "obj") {
    /* 역 도구로 누른 역이 노선이 만나는 곳에 있으면 환승역으로 바꾼다 */
    const s = onlySelected("st");
    if (s && crossingOf(s)) {
      commit();
      linkCrossings([s]);
      toast("환승역으로 바꿨어요");
      refresh();
      scheduleSave();
      return;
    }
  }
  if (d.t == "ex" && !d.moved && d.k != "side") {
    const e = getItem({ t: "ex", id: d.id }),
      t = e && trackOf(e);
    tap = null;
    if (e) toggleStop(e, d.st ?? t?.[d.k == "b" ? "b" : "a"]?.s.id ?? "");
    return;
  }
  if (d.t == "order") {
    const s = onlySelected("st");
    tap = null;
    if (!d.moved && s && d.ids.length == 2) {
      /* 둘뿐이면 누르기만 해도 바뀐다 */
      commit();
      setOrder(s, d.flip ? d.ids : [...d.ids].reverse());
      tidyMoved(d.was);
    } else if (d.moved) tidyMoved(d.was);
    else toast("색을 끌어서 원하는 자리에 놓으세요");
    refresh();
    scheduleSave();
    return;
  }
  {
    const on = !d.moved && app.tool == "sel" && !e.shiftKey && d.t != "vert",
      two = on && tap && e.timeStamp - tap.t < 400 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8;
    tap = on && !two ? { t: e.timeStamp, x: e.clientX, y: e.clientY } : null;
    if (two) queueMicrotask(() => doubleTap(e));
  }
  if (d.t == "tool") {
    if (d.rect) {
      const q = app.draft!;
      app.draft = null;
      app.ghost = null;
      if (Math.abs(q.pts[0][0] - q.pts[2][0]) > 4 && Math.abs(q.pts[0][1] - q.pts[2][1]) > 4) {
        commit();
        addPath({ k: "area", pts: q.pts, closed: true });
      } else drawOverlay();
      return;
    }
    if (!d.moved || d.e.pointerType != "mouse") clickTool(d.moved ? toMap(e.clientX, e.clientY) : d.p, e);
    return;
  }
  if (!d.moved && d.t == "obj" && d.leg) {
    app.leg = d.leg;
    refresh();
    return;
  }
  if (!d.moved && d.click && (d.t == "box" || d.pick)) {
    /* Shift를 누른 채 빈 곳을 누르면 고른 것을 그대로 둔다 */
    if (d.pick || !d.add) select(d.pick, d.add);
    refresh();
    return;
  }
  if (d.t == "box") {
    if (d.b) {
      const b = d.b,
        In = (x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      const ok = (k: Layer) => visible[k] !== false && !locked[k],
        pick = (t: "st" | "arr" | "ico" | "lab" | "path", id: string) => {
          if (!isSel(t, id)) app.sel.push({ t, id });
        };
      app.sel = d.add ? app.sel.filter((x) => x.t != "line") : [];
      app.vertex = null;
      if (ok("st")) for (const s of app.map.stations) if (s.pts.some((p) => In(p[0], p[1]))) pick("st", s.id);
      if (ok("arr")) for (const s of app.map.arrows) if (In(s.x, s.y)) pick("arr", s.id);
      if (ok("ico")) for (const s of app.map.icons) if (In(s.x, s.y)) pick("ico", s.id);
      if (ok("lab")) for (const s of app.map.labels) if (In(s.x, s.y)) pick("lab", s.id);
      /* 선은 통째로 들어왔을 때만, 땅은 배경이라 고르지 않는다 */
      for (const q of app.map.paths)
        if (q.k != "area" && ok(q.k == "river" ? "geo" : q.k) && q.pts.every((p) => In(p[0], p[1])))
          pick("path", q.id);
      app.tab = "prop";
      if (app.gather) app.sel = app.sel.filter((x) => x.t == "st");
    }
    refresh();
    return;
  }
  if (d.t == "haul") {
    tap = null;
    if (d.moved) tidyMoved(d.was);
    else toast("끌면 이 역을 지나는 노선도 함께 움직여요");
  }
  if (d.moved && d.pre) {
    const e = d.t == "ex" && d.k == "side" ? getItem({ t: "ex", id: d.id }) : null;
    if (e) clearNames(e);
    if (isSel("leg", "leg")) app.map.legend.y = Math.round(legend()?.y ?? app.map.legend.y);
    if (d.t == "obj" && d.o.length == 1 && "mk" in d.o[0].v) {
      const s = onlySelected("st");
      if (s && s.mk != d.o[0].v.mk) tidyName(s, true);
    }
    refresh();
    scheduleSave();
  } else draw();
}

svg.addEventListener("pointerup", pointerUp);

svg.addEventListener("pointercancel", pointerUp);

/* 화면이 움직이면 놓일 자리도 커서를 따라 다시 잡고, 커서가 지도를 벗어나면 지운다 */
svg.addEventListener("wheel", (e) => {
  if (!app.drag && app.tool != "sel" && app.tool != "hand") hoverTool(e);
});

svg.addEventListener("pointerleave", () => {
  if (!app.ghost || app.drag) return;
  app.ghost = null;
  drawOverlay();
});

/* 누를 때마다 다시 그려서 브라우저의 dblclick이 오지 않으므로 직접 센다 */
let tap: { t: number; x: number; y: number } | null = null;

function doubleTap(e: PointerEvent) {
  const s = app.sel.length == 1 ? app.sel[0] : null;
  if (s?.t == "path") {
    const q = getItem(s)!,
      h = hostsOf(toMap(e.clientX, e.clientY), { paths: [shownPath(q)] }, 14 / app.view.k, () => true)[0];
    if (h && h.t > 0.02 && h.t < 0.98) {
      commit();
      const R = q.k == "line" ? riders() : [];
      addVertex(q, h.i, h.t, R);
      app.vertex = h.i + 1;
      ride(R);
      refresh();
      scheduleSave();
    }
  } else if (s?.t == "st" || s?.t == "lab" || itemOf()) {
    const i = $<HTMLInputElement>(itemOf() ? '[data-f^="li-ko-"]' : "#f-ko");
    i?.focus();
    i?.select();
  }
}

svg.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (app.draft) finishDraft();
});
