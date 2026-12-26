import type { MapPath, Selection, Station } from "./types";
import { refresh } from "./panel";
import { draw } from "./render";
import { reattach, removeVertex, ride, riders, twins } from "./riders";
import { COLLECTIONS, app, commit, getItem, lineOf, onlySelected, pathOf } from "./state";
import { scheduleSave } from "./storage";
import { placeName } from "./text";
import { toast } from "./toast";
import { clone, uid } from "./util";

export function removeSelected() {
  if (!app.sel.length) return;
  const s = app.sel[0];
  if (app.sel.length == 1 && s.t == "path" && app.vertex != null) {
    const q = getItem(s);
    if (q && q.pts.length > (q.closed ? 3 : 2)) {
      commit();
      const R = q.k == "line" ? riders() : [];
      removeVertex(q, app.vertex, R);
      app.vertex = null;
      ride(R);
      reattach();
      refresh();
      scheduleSave();
      return;
    }
  }
  commit();
  for (const x of app.sel) {
    if (x.t == "leg") {
      app.map.legend.on = false;
      continue;
    }
    const list: { id: string }[] = app.map[COLLECTIONS[x.t]],
      i = list.findIndex((o) => o.id == x.id);
    if (i >= 0) list.splice(i, 1);
    if (x.t == "line") app.map.paths = app.map.paths.filter((p) => p.line != x.id);
  }
  app.sel = [];
  app.vertex = null;
  if (!lineOf(app.lineId)) app.lineId = app.map.lines[0]?.id;
  refresh();
  scheduleSave();
}

export function duplicate() {
  const S = app.sel.filter((s) => s.t != "leg" && s.t != "line");
  if (!S.length) return;
  commit();
  app.sel = S.map((s) => {
    const o = { ...clone(getItem(s)!), id: uid() };
    if ("pts" in o)
      o.pts.forEach((p) => {
        p[0] += 30;
        p[1] += 30;
      });
    else if ("x" in o) {
      o.x += 30;
      o.y += 30;
    }
    (app.map[COLLECTIONS[s.t]] as { id: string }[]).push(o);
    return { t: s.t, id: o.id } as Selection;
  });
  refresh();
  scheduleSave();
}

export function merge() {
  const S = app.sel.flatMap((s) => (s.t == "st" ? (getItem(s) ?? []) : []));
  if (S.length < 2) return;
  commit();
  const a = S[0];
  const o = [a.pts[0][0] + a.dx, a.pts[0][1] + a.dy];
  a.pts = S.flatMap((s) => s.pts).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  a.dx = o[0] - a.pts[0][0];
  a.dy = o[1] - a.pts[0][1];
  a.mk = "cap";
  a.bold = true;
  a.ic = [...new Set(S.flatMap((s) => s.ic || []))];
  app.map.stations = app.map.stations.filter((s) => s == a || !S.includes(s));
  app.sel = [{ t: "st", id: a.id }];
  refresh();
  scheduleSave();
  toast("환승역으로 묶었어요");
}

export function split() {
  const s = onlySelected("st");
  if (!s) return;
  commit();
  const n = s.pts.slice(1).map((p) => {
    const o: Station = { ...s, id: uid(), pts: [p], mk: "dot", bold: false, ic: [] };
    placeName(o, "s");
    return o;
  });
  s.pts = [s.pts[0]];
  s.mk = "dot";
  app.map.stations.push(...n);
  app.sel = [s, ...n].map((o): Selection => ({ t: "st", id: o.id }));
  refresh();
  scheduleSave();
}

let nudgeTimer: ReturnType<typeof setTimeout> | undefined;

/** 방향키로 옮기기. 이어서 누르는 동안은 되돌리기 한 번으로 묶는다. */
export function nudge(dx: number, dy: number) {
  if (!app.sel.length || app.sel.every((s) => s.t == "line")) return;
  if (!nudgeTimer) commit();
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => (nudgeTimer = undefined), 600);
  const R = riders(),
    others = app.sel.flatMap((s) => (s.t == "path" || s.t == "line" ? [] : { s, v: clone(getItem(s)!) })),
    paths = app.sel.flatMap((s) => (s.t == "path" ? (getItem(s) ?? []) : []));
  for (const o of paths) {
    const v = app.vertex != null ? o.pts[app.vertex] : undefined;
    if (v) {
      for (const [id, i] of twins(o, v)) {
        if (id == o.id && i == app.vertex) continue;
        const w = pathOf(id)!.pts[i];
        w[0] += dx;
        w[1] += dy;
      }
      v[0] += dx;
      v[1] += dy;
    } else
      o.pts.forEach((p) => {
        p[0] += dx;
        p[1] += dy;
      });
  }
  if (paths.some((p) => p.k == "line")) ride(R);
  for (const { s, v } of others) {
    const o = getItem(s)!;
    if ("pts" in o && "pts" in v) o.pts = v.pts.map((p) => [p[0] + dx, p[1] + dy]);
    else if ("x" in o && "x" in v) {
      o.x = v.x + dx;
      o.y = v.y + dy;
    }
  }
  draw();
  scheduleSave();
}

/** 땅과 강의 겹치는 순서를 한 칸 바꾼다. */
export function order(d: 1 | -1) {
  const o = onlySelected("path");
  if (!o) return;
  const G: MapPath[] = app.map.paths.filter((p) => p.k == "area" || p.k == "river"),
    n = G[G.indexOf(o) + d];
  if (!n) return;
  commit();
  const a = app.map.paths.indexOf(o),
    b = app.map.paths.indexOf(n);
  [app.map.paths[a], app.map.paths[b]] = [n, o];
  refresh();
  scheduleSave();
}
