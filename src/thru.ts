import type { Line, MapPath, Point, Vec } from "./types";
import { shownPath } from "./bundle";
import { parallelTo, trackData } from "./express";
import { pathData } from "./geometry";
import { underWork } from "./icons";
import { METRO } from "./metro";
import { refresh } from "./panel";
import { app, commit, lineOf, onlySelected } from "./state";
import { scheduleSave } from "./storage";
import { round2 } from "./util";

/*
 * 직통 운전: 다른 노선의 열차가 들어와 달리는 구간의 둘레에 그 노선의 색을 옅은 띠로 두른다.
 * 구간(MapPath)의 thru에 노선의 id나 색(#rrggbb)을 적는다.
 */

/** 한쪽으로 나오는 띠의 너비. 선 굵기에 견준 값 */
const BAND = 0.75,
  THIN = 0.5;

/** 그 구간에 직통하는 노선들. 없어진 노선은 뺀다. */
export const thruOf = (p: MapPath): { k: string; c: string; l?: Line }[] =>
  (p.thru ?? []).flatMap((k) => {
    if (k.startsWith("#")) return [{ k, c: k }];
    const l = lineOf(k);
    return l && k != p.line ? [{ k, c: l.color, l }] : [];
  });

/** 선의 가운데에서 띠의 바깥까지. */
export function halfWidth(p: MapPath) {
  const w = lineOf(p.line)?.w ?? 13,
    n = underWork(p) ? 0 : thruOf(p).length;
  return w / 2 + w * (n > 2 ? Math.ceil(n / 2) * THIN : n ? BAND : 0);
}

const touches = (o: MapPath, e: Point) =>
  shownPath(o).pts.some((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 2);

/* a에서 b로 가던 길을 1만큼 더 간 곳 */
const past = (a: Vec, b: Vec): Vec => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [b[0] + (b[0] - a[0]) / d, b[1] + (b[1] - a[1]) / d];
};

/** 노선 하나에 두르는 띠들. 같은 색끼리 묶어, 겹치는 이음매가 진해지지 않게 한다. */
export function haloSvg(l: Line, paths: MapPath[]): string {
  const G = new Map<string, string>(),
    put = (c: string, d: string, w: number, x = "") =>
      G.set(
        c,
        (G.get(c) ?? "") +
          `<path d="${d}" fill="none" stroke="${c}" stroke-width="${round2(w)}" stroke-linejoin="round"${x}/>`,
      );
  for (const p of paths) {
    const T = underWork(p) ? [] : thruOf(p);
    if (!T.length) continue;
    const q = shownPath(p);
    if (T.length == 1) {
      const w = l.w * (1 + 2 * BAND);
      put(T[0].c, pathData(q.pts, q.closed), w);
      /* 혼자 끝나는 끝만 둥글게. 다른 띠로 이어지는 끝까지 둥글면 겹친 데가 얼룩진다 */
      if (!q.closed)
        for (const e of [q.pts[0], q.pts.at(-1)!])
          if (!paths.some((o) => o !== p && o.thru?.join() != p.thru?.join() && touches(o, e)))
            put(T[0].c, `M${e[0]} ${e[1]}h.01`, w, ' stroke-linecap="round"');
      continue;
    }
    /* 여럿이면 양옆에 번갈아 두고, 셋부터는 바깥으로 겹겹이 두른다 */
    const b = l.w * (T.length > 2 ? THIN : BAND);
    T.forEach(({ c }, i) => {
      const n = i >> 1,
        side = i % 2 ? 1 : -1,
        inner = n ? l.w / 2 + n * b : 0,
        outer = l.w / 2 + (n + 1) * b;
      const P = parallelTo(q, (side * (inner + outer)) / 2);
      /* 같은 색이 옆 구간에서 이어지면 조금 겹쳐 이음매에 실금이 보이지 않게 한다 */
      const goes = (e: Point) =>
        !q.closed && paths.some((o) => o !== p && thruOf(o).some((t) => t.c == c) && touches(o, e));
      if (P.length > 1 && goes(q.pts[0])) P[0] = past(P[1], P[0]);
      if (P.length > 1 && goes(q.pts.at(-1)!)) P[P.length - 1] = past(P.at(-2)!, P.at(-1)!);
      put(c, trackData(P), outer - inner);
    });
  }
  return [...G.values()].map((s) => `<g opacity=".5">${s}</g>`).join("");
}

/** 범례에 견본으로 쓸 첫 직통 구간의 두 색. */
export function thruSample(): [string, string] | null {
  for (const p of app.map.paths) {
    const t = p.k == "line" && !underWork(p) ? thruOf(p)[0] : undefined;
    if (t) return [lineOf(p.line)?.color ?? "#6B747D", t.c];
  }
  return null;
}

/* ---- 고치기 ---- */

/** 고른 구간, 또는 고른 노선의 모든 구간. */
export function thruPaths(): MapPath[] {
  const l = onlySelected("line"),
    p = onlySelected("path");
  return l ? app.map.paths.filter((p) => p.k == "line" && p.line == l.id) : p?.k == "line" ? [p] : [];
}

/** 고를 수 있는 노선들. */
export const thruChoices = (P: MapPath[]) => {
  const have = (k: string) => P.length > 0 && P.every((p) => p.thru?.includes(k)),
    names = new Set(app.map.lines.map((l) => l.ko));
  return {
    mine: app.map.lines.filter((l) => P.some((p) => p.line != l.id) && !have(l.id)),
    metro: METRO.filter((m) => !names.has(m.ko) && !have(m.color)),
  };
};

const done = () => {
  refresh();
  scheduleSave();
};

/** 직통하는 노선을 더한다. k는 노선 id나 색이고, "+"면 색을 직접 정한다. */
export function addThru(k: string) {
  const P = thruPaths();
  if (!P.length) return;
  const v =
    k == "+"
      ? (["#F2A0C4", "#7DB4DC", "#A8D08D"].find((c) => !P.some((p) => p.thru?.includes(c))) ?? "#C9A27A")
      : k;
  commit();
  for (const p of P) if (p.line != v && !p.thru?.includes(v)) p.thru = [...(p.thru ?? []), v].slice(0, 6);
  done();
}

const change = (f: (T: string[]) => string[]) => {
  commit();
  for (const p of thruPaths()) {
    const T = [...new Set(f(p.thru ?? []))];
    if (T.length) p.thru = T;
    else delete p.thru;
  }
};

export function dropThru(k: string) {
  change((T) => T.filter((x) => x != k));
  done();
}

/** 띠가 놓인 쪽을 서로 바꾼다. */
export function flipThru() {
  change((T) => T.reverse());
  done();
}

/** 없어진 노선의 띠를 지운다. */
export function pruneThru() {
  for (const p of app.map.paths) {
    const T = p.thru?.filter((k) => k.startsWith("#") || lineOf(k));
    if (T?.length) p.thru = T;
    else delete p.thru;
  }
}

/** 띠 하나의 색을 바꾼다. */
export function tintThru(from: string, to: string) {
  for (const p of thruPaths()) if (p.thru) p.thru = [...new Set(p.thru.map((k) => (k == from ? to : k)))];
}
