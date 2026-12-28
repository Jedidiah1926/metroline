import type { Express, MapPath, Station, Vec } from "./types";
import { markerPts, once, perDraw, scaleOf, shownPath, shownPaths } from "./bundle";
import { corner, hostsOf, intersect, segsOf } from "./geometry";
import { refresh } from "./panel";
import { app, commit, lineOf, onlySelected, pathOf } from "./state";
import { scheduleSave } from "./storage";
import { tidyName } from "./stations";
import { stationBox } from "./text";
import { toast } from "./toast";
import { clone, round1, round2, uid } from "./util";

/* 급행은 노선 한 구간에 붙어 옆으로 나란히 달리는 가는 선이다. 본선이 움직이면 저절로 따라온다 */

const gap = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* 나아가는 방향의 오른쪽 */
const rightOf = (ang: number): Vec => [-Math.sin(ang), Math.cos(ang)];

/** 선을 오른쪽으로 off만큼 옮긴 모습. 둥근 모서리는 중심이 같은 호로 그리고 촘촘한 점으로 돌려준다. */
export function parallelTo(q: MapPath, off: number): Vec[] {
  const pts = q.pts,
    S = segsOf(q).filter(([i, j]) => gap([pts[i][0], pts[i][1]], [pts[j][0], pts[j][1]]) > 0.01),
    r: Vec[] = [];
  if (!S.length) return r;
  const dir = ([i, j]: [number, number]): Vec => {
      const d = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
      return [(pts[j][0] - pts[i][0]) / d, (pts[j][1] - pts[i][1]) / d];
    },
    move = (i: number, u: Vec): Vec => [pts[i][0] - u[1] * off, pts[i][1] + u[0] * off];
  if (!q.closed) r.push(move(S[0][0], dir(S[0])));
  S.forEach((s, k) => {
    const next = S[k + 1] ?? (q.closed ? S[0] : null),
      u = dir(s);
    if (!next) {
      r.push(move(s[1], u));
      return;
    }
    const v = dir(next),
      i = s[1],
      turn = u[0] * v[1] - u[1] * v[0],
      c = corner(pts, i, q.closed),
      R = c ? c.R - off * Math.sign(turn) : 0;
    if (c && R > 1) {
      const n = Math.max(
        2,
        Math.ceil(Math.abs(c.da) / Math.min(0.3, 2 * Math.acos(1 - 0.04 / Math.max(R, 1)))),
      );
      for (let t = 0; t <= n; t++) {
        const a = c.a0 + (c.da * t) / n;
        r.push([c.o[0] + R * Math.cos(a), c.o[1] + R * Math.sin(a)]);
      }
      return;
    }
    const a = move(i, u),
      b = move(next[0], v),
      x = Math.abs(turn) > 0.02 ? intersect(a, u, b, v) : null;
    /* 아주 뾰족한 모서리는 끝을 잘라 멀리 튀어나가지 않게 한다 */
    if (x && gap(x, [pts[i][0], pts[i][1]]) < Math.abs(off) * 3) r.push(x);
    else r.push(a, b);
  });
  if (q.closed) r.push([r[0][0], r[0][1]]);
  return r;
}

/** 급행선 옆의 역 하나. */
export interface Stop {
  s: Station;
  /** 급행선 위의 자리와, 선을 따라 잰 거리 */
  p: Vec;
  at: number;
  /** 본선에서 급행선 쪽 */
  n: Vec;
}

/* 점들을 이은 선에서 p와 가장 가까운 곳까지의 길이 */
function along(P: Vec[], p: Vec): { at: number; p: Vec; d: number } {
  let len = 0,
    best = { at: 0, p: P[0], d: Infinity };
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1],
      b = P[i],
      l = gap(a, b);
    if (l) {
      const t = Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l),
        ),
        x: Vec = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        d = gap(x, p);
      if (d < best.d - 1e-6) best = { at: len + l * t, p: x, d };
    }
    len += l;
  }
  return best;
}

const lengthOf = (P: Vec[]) => P.reduce((n, p, i) => (i ? n + gap(P[i - 1], p) : 0), 0);

/* 점선을 두 거리 사이만 잘라 낸다 */
function slice(P: Vec[], from: number, to: number): Vec[] {
  const r: Vec[] = [];
  let len = 0;
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1],
      b = P[i],
      l = gap(a, b),
      cut = (v: number): Vec => [a[0] + ((b[0] - a[0]) * v) / l, a[1] + ((b[1] - a[1]) * v) / l];
    if (l) {
      if (!r.length && from <= len + l) r.push(cut(Math.max(0, from - len)));
      if (r.length) {
        if (to <= len + l) {
          r.push(cut(Math.max(0, to - len)));
          return r;
        }
        r.push(b);
      }
    }
    len += l;
  }
  return r;
}

/** 그 구간 위의 역들을 옆으로 off만큼 옮긴 자리. 선을 따라 차례대로. */
export function stopsAlong(q: MapPath, off: number, P = parallelTo(shownPath(q), off)): Stop[] {
  if (P.length < 2) return [];
  const v = shownPath(q);
  return app.map.stations
    .flatMap((s): Stop[] => {
      const p =
        s.pts.find((p) => hostsOf(p, { paths: [q] }, 4).length) ??
        (s.join?.includes(q.line!) ? s.pts.find((p) => hostsOf(p, { paths: [q] }, 60).length) : undefined);
      if (!p) return [];
      const h = hostsOf(p, { paths: [v] }, 1e4)[0];
      if (!h) return [];
      const g = Math.sign(off) || 1,
        n = rightOf(h.ang).map((x) => x * g) as Vec,
        k = Math.abs(off);
      return [{ s, n, ...along(P, [h.x + n[0] * k, h.y + n[1] * k]) }];
    })
    .sort((a, b) => a.at - b.at);
}

/** 급행 한 줄의 지금 모습. */
export interface Track {
  /** 그릴 선 */
  P: Vec[];
  /** 다니는 구간의 역들과, 그 가운데 서는 역 */
  all: Stop[];
  stops: Set<string>;
  /** 두 끝의 역. 끝 역이 없어졌으면 비어 있다 */
  a?: Stop;
  b?: Stop;
}

/** 급행이 다니는 곳. 붙어 있던 구간이 없으면 null. */
export const trackOf = (e: Express) => once(tracks(), e, findTrack);

/* 모듈이 서로를 불러오므로 처음 쓸 때 등록한다 */
let known: Map<Express, Track | null> | null = null;
function tracks() {
  if (!known) perDraw.push((known = new Map()));
  return known;
}

function findTrack(e: Express): Track | null {
  const q = pathOf(e.path);
  if (!q || q.k != "line") return null;
  const P = parallelTo(shownPath(q), e.off);
  if (P.length < 2) return null;
  const S = stopsAlong(q, e.off, P),
    L = lengthOf(P);
  let a = S.find((x) => x.s.id == e.a),
    b = S.find((x) => x.s.id == e.b);
  if (!q.closed && a && b && a.at > b.at) [a, b] = [b, a];
  const from = a?.at ?? 0,
    to = b?.at ?? L,
    stops = new Set([...e.stops, ...[a, b].flatMap((x) => x?.s.id ?? [])]);
  /* 순환선에서는 시작점을 지나 이어질 수 있다 */
  if (q.closed && a && b && from >= to) {
    const all = a === b ? [...S] : [...S.filter((x) => x.at >= from), ...S.filter((x) => x.at <= to)];
    return { P: [...slice(P, from, L), ...slice(P, 0, to)], all, stops, a, b };
  }
  return {
    P: slice(P, from, to),
    all: S.filter((x) => x.at >= from - 0.01 && x.at <= to + 0.01),
    stops,
    a,
    b,
  };
}

export const trackData = (P: Vec[]) =>
  P.map((p, i) => `${i ? "L" : "M"}${round1(p[0])} ${round1(p[1])}`).join("");

/** 정차역 고리의 바깥 반지름. */
export const stopSize = (e: Express) => e.w * 1.5 + 1.8;

export const stopSvg = (e: Pick<Express, "w" | "color">, p: Vec, r: number) => {
  const b = Math.max(1.2, r * 0.32);
  return `<circle cx="${round1(p[0])}" cy="${round1(p[1])}" r="${round2(r - b / 2)}" fill="#fff" stroke="${e.color}" stroke-width="${round2(b)}"/>`;
};

export function expressSvg(e: Express): string {
  const t = trackOf(e);
  if (!t) return "";
  return (
    `<path d="${trackData(t.P)}" fill="none" stroke="${e.color}" stroke-width="${e.w}" stroke-linejoin="round" stroke-linecap="round"/>` +
    t.all
      .filter((x) => t.stops.has(x.s.id))
      .map((x) => stopSvg(e, x.p, stopSize(e)))
      .join("")
  );
}

/** 그 구간에 붙은 급행들. */
export const expressOn = (path: string) => app.map.express.filter((e) => e.path == path);

/** 이 역을 지나는 급행들과, 그 급행이 여기 서는지. 끝 역에는 늘 선다. */
export const expressAt = (s: Station) =>
  app.map.express.flatMap((e) => {
    const t = trackOf(e);
    return t?.all.some((x) => x.s === s)
      ? [{ e, on: t.stops.has(s.id), end: t.a?.s === s || t.b?.s === s }]
      : [];
  });

/* ---- 고치기 ---- */

function done() {
  refresh();
  scheduleSave();
}

/* 급행선을 놓기 좋은 쪽과 거리. 이름과 다른 노선을 덜 가리는 쪽이다 */
function bestSide(q: MapPath): number {
  const w = lineOf(q.line)?.w ?? 13,
    score = (g: number) => {
      const S = stopsAlong(q, g * (w * 0.5 + 14));
      let far = w * 0.5 + 9;
      for (const { s, p, n } of S) {
        const c: Vec = [p[0] - n[0] * (w * 0.5 + 14), p[1] - n[1] * (w * 0.5 + 14)],
          half = s.mk == "dot" ? 7 : (s.mk == "cap" ? 17.5 : 13.5) * scaleOf(s);
        for (const m of markerPts(s)) far = Math.max(far, (m[0] - c[0]) * n[0] + (m[1] - c[1]) * n[1] + half);
      }
      const off = Math.round(Math.min(far + 8, w * 0.5 + 40)) * g;
      let bad = 0;
      for (const { s, p } of stopsAlong(q, off)) {
        for (const o of app.map.stations) {
          const b = gap([o.pts[0][0], o.pts[0][1]], p) < 400 ? stationBox(o) : null;
          if (b && p[0] > b.x - 6 && p[0] < b.x + b.w + 6 && p[1] > b.y - 6 && p[1] < b.y + b.h + 6)
            bad += o === s ? 1 : 1.2;
        }
        bad += hostsOf(p, shownPaths(), 40).filter(
          (h) => h.d < (lineOf(h.q.line)?.w ?? 13) / 2 + 5 && Math.abs(Math.sin(h.ang - angAt(q, p))) < 0.3,
        ).length;
      }
      return { off, bad };
    },
    [r, l] = [score(1), score(-1)];
  return l.bad < r.bad || (l.bad == r.bad && Math.abs(l.off) < Math.abs(r.off)) ? l.off : r.off;
}

const angAt = (q: MapPath, p: Vec) => hostsOf(p, { paths: [shownPath(q)] }, 1e4)[0]?.ang ?? 0;

/** 급행선 쪽에 있는 이름을 선 바깥으로 밀어 놓는다. 그래도 가려지면 다른 쪽으로 옮긴다. */
export function clearNames(e: Express) {
  for (const { s, p, n } of trackOf(e)?.all ?? []) {
    const b = stationBox(s);
    if (!b) continue;
    const reach = (x: number, y: number) => (x - p[0]) * n[0] + (y - p[1]) * n[1],
      c = [reach(b.x, b.y), reach(b.x + b.w, b.y), reach(b.x, b.y + b.h), reach(b.x + b.w, b.y + b.h)],
      need = stopSize(e) + 7 - Math.min(...c);
    if (need > 0 && Math.max(...c) > 0) {
      s.dx = Math.round(s.dx + n[0] * need);
      s.dy = Math.round(s.dy + n[1] * need);
    }
    tidyName(s, true);
  }
}

/** 고른 구간이나 노선에 급행을 넣는다. 처음에는 끝에서 끝까지, 환승역마다 선다. */
export function addExpress() {
  const l = onlySelected("line"),
    len = (p: MapPath) => lengthOf(parallelTo(p, 0)),
    q =
      onlySelected("path") ??
      (l && app.map.paths.filter((p) => p.k == "line" && p.line == l.id).sort((a, b) => len(b) - len(a))[0]);
  if (!q || q.k != "line") {
    toast("먼저 이 노선을 그려 주세요");
    return;
  }
  const S = stopsAlong(q, 1).map((x) => x.s);
  if (S.length < 2) {
    toast("노선 위에 역을 두 개 이상 놓은 뒤에 넣어 주세요");
    return;
  }
  commit();
  const last = app.map.express.at(-1),
    e: Express = {
      id: uid(),
      path: q.id,
      ko: last?.ko ?? "급행",
      en: last?.en ?? "Express",
      color: last?.color ?? "#E60012",
      w: last?.w ?? round1(Math.max(2, Math.min(6, (lineOf(q.line)?.w ?? 13) * 0.24))),
      off: bestSide(q),
      a: S[0].id,
      b: q.closed ? S[0].id : S[S.length - 1].id,
      stops: S.filter((s) => s.mk != "dot").map((s) => s.id),
    };
  /* 이미 급행이 있으면 그 바깥에 놓는다 */
  const same = expressOn(q.id).filter((o) => Math.sign(o.off) == Math.sign(e.off));
  if (same.length)
    e.off =
      Math.sign(e.off) * (Math.max(...same.map((o) => Math.abs(o.off))) + Math.round(stopSize(e) * 2 + 3));
  app.map.express.push(e);
  clearNames(e);
  app.sel = [{ t: "ex", id: e.id }];
  app.vertex = null;
  app.tool = "sel";
  app.tab = "prop";
  done();
  toast("작은 동그라미를 누르면 서는 역을 바꿀 수 있어요");
}

/** 그 역에 서거나 지나가게 한다. */
export function toggleStop(e: Express, id: string) {
  const t = trackOf(e);
  if (t?.a?.s.id == id || t?.b?.s.id == id) {
    toast("끝 역에는 늘 서요. 끝을 끌면 다니는 구간이 바뀌어요");
    return;
  }
  commit();
  e.stops = e.stops.includes(id) ? e.stops.filter((x) => x != id) : [...e.stops, id];
  done();
}

/** 서는 역을 한꺼번에: 모두 서거나, 환승역에만 서거나. */
export function setStops(all: boolean) {
  const e = onlySelected("ex"),
    t = e && trackOf(e);
  if (!e || !t) return;
  commit();
  e.stops = t.all.filter((x) => all || x.s.mk != "dot").map((x) => x.s.id);
  done();
}

/** 급행선을 본선의 반대쪽으로 옮긴다. */
export function flipSide() {
  const e = onlySelected("ex");
  if (!e) return;
  commit();
  e.off = -e.off;
  clearNames(e);
  done();
}

/** 급행선을 끌어 본선과의 간격과 쪽을 바꾼다. */
export function dragSide(e: Express, p: Vec) {
  const q = pathOf(e.path),
    h = q && hostsOf(p, { paths: [shownPath(q)] }, 1e4)[0];
  if (!q || !h) return;
  const n = rightOf(h.ang),
    v = (p[0] - h.x) * n[0] + (p[1] - h.y) * n[1],
    least = Math.ceil((lineOf(q.line)?.w ?? 13) / 2 + e.w / 2 + 1);
  e.off = (v < 0 ? -1 : 1) * Math.min(200, Math.max(least, Math.round(Math.abs(v))));
}

/** 급행선의 끝을 끌어 가장 가까운 역까지로 바꾼다. */
export function dragEnd(e: Express, k: "a" | "b", p: Vec) {
  const q = pathOf(e.path);
  if (!q) return;
  const s = stopsAlong(q, e.off).sort((a, b) => gap(a.p, p) - gap(b.p, p))[0]?.s.id,
    other = e[k == "a" ? "b" : "a"];
  if (s && (s != other || q.closed)) e[k] = s;
}

/** 끝을 끌기 전에 a가 늘 앞쪽 끝이 되게 맞춘다. */
export function sortEnds(e: Express) {
  const t = trackOf(e);
  if (t?.a) e.a = t.a.s.id;
  if (t?.b) e.b = t.b.s.id;
}

/** "청량리~고색 급행"처럼 지도에 적는다. */
export function labelExpress() {
  const e = onlySelected("ex"),
    t = e && trackOf(e);
  if (!e || !t) return;
  commit();
  const at = t.b ?? t.all.at(-1),
    n = at?.n ?? [1, 0],
    p = at?.p ?? t.P[t.P.length - 1],
    name = (x?: Stop) => x?.s.ko.replace(/\n/g, "") ?? "",
    r = stopSize(e) + 7,
    id = uid();
  app.map.labels.push({
    id,
    ko: `${name(t.a)}~${name(t.b)} ${e.ko}`.replace(/^~ /, ""),
    en: "",
    x: Math.round(p[0] + n[0] * r),
    y: Math.round(p[1] + n[1] * r + (n[1] > 0.5 ? 14 : n[1] < -0.5 ? 0 : 6)),
    size: 16,
    color: e.color,
    al: n[0] > 0.5 ? "start" : n[0] < -0.5 ? "end" : "middle",
    it: false,
    wt: 500,
  });
  app.sel = [{ t: "lab", id }];
  done();
  toast("끌어서 원하는 자리에 놓으세요");
}

/* ---- 본선이 바뀔 때 ---- */

/** 본선의 방향을 뒤집으면 같은 쪽에 그대로 있게 한다. */
export function reverseExpress(q: MapPath) {
  for (const e of expressOn(q.id)) {
    e.off = -e.off;
    [e.a, e.b] = [e.b, e.a];
  }
}

/** 역이 다른 역에 합쳐지면 그 역으로 바꿔 적는다. */
export function mergeStops(from: string[], to: string) {
  const f = (id?: string) => (id && from.includes(id) ? to : id);
  for (const e of app.map.express) {
    e.a = f(e.a);
    e.b = f(e.b);
    e.stops = [...new Set(e.stops.map((x) => f(x)!))];
  }
}

/** 구간 q의 뒤쪽이 o로 나뉜 뒤, 급행도 다니던 데까지 나눈다. all은 나누기 전에 지나던 역들. */
export function cutExpress(q: MapPath, o: MapPath, was: Map<Express, Set<string>>) {
  const on = (p: MapPath, all: Set<string>) => stopsAlong(p, 1).filter((x) => all.has(x.s.id)).length;
  for (const [e, all] of was) {
    const n = on(o, all);
    if (!on(q, all)) e.path = o.id;
    else if (n > 1) app.map.express.push({ ...clone(e), id: uid(), path: o.id });
  }
}

/** 급행마다 지나는 역들. cutExpress에 넘긴다. */
export const riding = (q: MapPath) =>
  new Map(
    expressOn(q.id).map((e) => {
      sortEnds(e);
      return [e, new Set(trackOf(e)?.all.map((x) => x.s.id))];
    }),
  );
