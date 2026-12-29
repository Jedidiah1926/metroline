import type { MapPath, Selection, Station } from "./types";
import { refresh } from "./panel";
import { copyItem, dropItem, forget, itemOf, loosen, shiftItem } from "./legend";
import { copyLinks, pruneLinks } from "./links";
import { draw } from "./render";
import { reattach, removeVertex, ride, riders, twins } from "./riders";
import { COLLECTIONS, app, commit, getItem, lineOf, onlySelected, pathOf } from "./state";
import { scheduleSave } from "./storage";
import { placeName } from "./text";
import { pruneThru } from "./thru";
import { clone, uid } from "./util";

export function removeSelected() {
  if (!app.sel.length) return;
  if (itemOf()) return dropItem();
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
    if (x.t == "line") {
      app.map.paths = app.map.paths.filter((p) => p.line != x.id);
      app.map.icons = app.map.icons.filter((i) => i.kind != "n-" + x.id);
      for (const l of app.map.labels) if (l.n == x.id) delete l.n;
      forget("l-" + x.id);
    }
  }
  /* 본선이 없어진 급행도 함께 지운다 */
  app.map.express = app.map.express.filter((e) => {
    if (pathOf(e.path)) return true;
    forget("e-" + e.id);
    return false;
  });
  pruneLinks();
  pruneThru();
  app.sel = [];
  app.vertex = null;
  if (!lineOf(app.lineId)) app.lineId = app.map.lines[0]?.id;
  refresh();
  scheduleSave();
}

export function duplicate() {
  if (itemOf()) return copyItem();
  const S = app.sel.filter((s) => s.t != "leg" && s.t != "line" && s.t != "lk");
  if (!S.length) return;
  commit();
  const ids = new Map<string, string>();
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
    if ("off" in o && "stops" in o) o.off += Math.sign(o.off) * 16;
    (app.map[COLLECTIONS[s.t]] as { id: string }[]).push(o);
    ids.set(s.id, o.id);
    return { t: s.t, id: o.id } as Selection;
  });
  copyLinks(ids);
  refresh();
  scheduleSave();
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
  if (!app.sel.length || app.sel.every((s) => s.t == "line" || s.t == "ex" || s.t == "lk")) return;
  if (!nudgeTimer) {
    commit();
    if (itemOf()) loosen();
  }
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => (nudgeTimer = undefined), 600);
  const k = itemOf();
  if (k) {
    shiftItem(k, dx, dy);
    draw();
    scheduleSave();
    return;
  }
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
