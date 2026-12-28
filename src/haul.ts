import { corner, hostsOf, intersect, onPath } from "./geometry";
import { app, options, pathOf } from "./state";
import type { Arrow, Hit, MapPath, Point, Station, Vec } from "./types";
import { GRID } from "./snap";
import { point, round1 } from "./util";

/* 역을 지나는 노선과 함께 옮기기.
   역에 닿은 곧은 구간을 통째로 나란히 밀고, 이웃한 구간은 늘이거나 줄여서 모든 각도를 지킨다. */

interface Leg {
  q: MapPath;
  i: number;
  j: number;
  a: Point;
  b: Point;
  u: Vec;
  len: number;
}

export interface Haul {
  id: string;
  /** 옮기기 전 역의 점들 */
  from: Point[];
  /** 옮기기 전 모든 노선. 매번 여기서부터 다시 계산한다 */
  old: MapPath[];
  legs: Map<MapPath, Leg[]>;
  /** 함께 밀리는 구간들 */
  moving: Set<Leg>;
  stations: [Station, Point[]][];
  arrows: [Arrow, Vec][];
  /** 구간의 끝이 다른 선에 닿아 있을 때, 그 선의 구간 */
  mates: Map<Point, Leg>;
}

const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const sub = (a: Point | Vec, b: Point | Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const normal = (u: Vec): Vec => [-u[1], u[0]];

/* 점이 구간 위에 있는지 */
function on(l: Leg, p: Point | Vec, tol = 1.2) {
  const d = sub(p, l.a),
    t = d[0] * l.u[0] + d[1] * l.u[1];
  return Math.abs(cross(l.u, d)) < tol && t > -tol && t < l.len + tol;
}

/* 한 직선 위에서 겹치거나, 같은 노선으로 이어지는지 */
function same(a: Leg, b: Leg) {
  if (Math.abs(cross(a.u, b.u)) > 0.03) return false;
  const at = (p: Point) => {
      const d = sub(p, a.a);
      return { t: d[0] * a.u[0] + d[1] * a.u[1], o: Math.abs(cross(a.u, d)) };
    },
    p = at(b.a),
    q = at(b.b),
    lo = Math.max(0, Math.min(p.t, q.t)),
    hi = Math.min(a.len, Math.max(p.t, q.t));
  if (hi - lo < (a.q.line == b.q.line ? -0.6 : 3)) return false;
  const off = (t: number) => p.o + ((q.o - p.o) * (t - p.t)) / (q.t - p.t || 1);
  return Math.abs(off(lo)) < 1.2 && Math.abs(off(hi)) < 1.2;
}

/** 역을 노선과 함께 옮길 준비를 한다. 지나는 노선이 없으면 null. */
export function startHaul(s: Station): Haul | null {
  const old = app.map.paths
      .filter((q) => q.k == "line")
      .map((q): MapPath => ({ ...q, pts: q.pts.map((p) => [...p] as Point) })),
    legs = new Map(
      old.map((q) => {
        const n = q.pts.length,
          L: Leg[] = [];
        for (let i = 0; i < (q.closed ? n : n - 1); i++) {
          const j = (i + 1) % n,
            a = q.pts[i],
            b = q.pts[j],
            len = gap(a, b);
          if (len > 0.5) L.push({ q, i, j, a, b, len, u: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] });
        }
        return [q, L];
      }),
    ),
    all = [...legs.values()].flat(),
    moving = new Set<Leg>();
  for (const p of s.pts)
    for (const h of hostsOf(p, { paths: old }, 4)) {
      const n = h.q.pts.length,
        /* 모서리에 놓인 역이면 양쪽 구간을 함께 민다 */
        v = h.v ?? h.q.pts.findIndex((x) => gap(x, p) < 1.2),
        I = v < 0 ? [h.i] : [(v - 1 + n) % n, v];
      for (const l of legs.get(h.q)!) if (I.includes(l.i)) moving.add(l);
    }
  if (!moving.size) return null;
  for (const l of moving) for (const o of all) if (!moving.has(o) && same(l, o)) moving.add(o);
  const mates = new Map<Point, Leg>();
  for (const q of old) {
    if (q.closed) continue;
    for (const [e, l] of [
      [q.pts[0], legs.get(q)![0]],
      [q.pts.at(-1)!, legs.get(q)!.at(-1)],
    ] as [Point, Leg | undefined][]) {
      if (!l) continue;
      const M = all.filter((o) => o.q !== q && Math.abs(cross(o.u, l.u)) > 0.1 && on(o, e));
      M.sort((a, b) => Number(b.q.line == q.line) - Number(a.q.line == q.line));
      if (M[0]) mates.set(e, M[0]);
    }
  }
  return {
    id: s.id,
    from: s.pts.map((p) => [...p] as Point),
    old,
    legs,
    moving,
    stations: app.map.stations.map((x) => [x, x.pts.map((p) => [...p] as Point)]),
    arrows: app.map.arrows.map((x) => [x, [x.x, x.y]]),
    mates,
  };
}

/** 처음 자리에서 (dx, dy)만큼 옮긴다. free면 격자에 맞추지 않는다. */
export function haul(H: Haul, dx: number, dy: number, free?: boolean) {
  const g = options.grid && !free ? GRID : 1,
    D: Vec = [Math.round(dx / g) * g, Math.round(dy / g) * g],
    by = (l: Leg) => {
      const n = normal(l.u);
      return H.moving.has(l) ? D[0] * n[0] + D[1] * n[1] : 0;
    },
    lane = (l: Leg, p: Point | Vec): Vec => {
      const n = normal(l.u),
        o = by(l);
      return [p[0] + n[0] * o, p[1] + n[1] * o];
    },
    /* 두 구간이 만나던 점의 새 자리 */
    meet = (p: Point | Vec, a?: Leg, b?: Leg): Vec => {
      if (a && b && Math.abs(cross(a.u, b.u)) > 0.03) {
        const x = intersect(lane(a, p), a.u, lane(b, p), b.u);
        if (x && gap(x, p) < 4000) return x;
      }
      const l = a && by(a) ? a : (b ?? a);
      return l ? lane(l, p) : [p[0], p[1]];
    },
    mine = (p: Point | Vec) => H.from.some((f) => gap(f, p) < 1.2),
    now = new Map<MapPath, MapPath>();
  for (const q of H.old) {
    const L = H.legs.get(q)!,
      pts = q.pts.map((v, i): Point => {
        const a = L.find((l) => l.j == i),
          b = L.find((l) => l.i == i),
          /* 끝점은 닿아 있던 선과 만나는 자리로 */
          to: Vec = mine(v) ? [v[0] + D[0], v[1] + D[1]] : meet(v, a ?? b, a && b ? b : H.mates.get(v));
        return point(round1(to[0]), round1(to[1]), v[2]);
      });
    now.set(q, { ...q, pts });
    const live = pathOf(q.id);
    if (live) live.pts = pts.map((p) => [...p] as Point);
  }
  const follow = (p: Point | Vec): Vec => {
    if (mine(p)) return [p[0] + D[0], p[1] + D[1]];
    const hits: Hit[] = hostsOf(p, { paths: H.old }, 2.5),
      L = [
        ...new Set(
          hits.flatMap((h) => (h.v == null ? (H.legs.get(h.q)!.find((l) => l.i == h.i) ?? []) : [])),
        ),
      ],
      a = L.find((l) => by(l));
    /* 둥근 모서리 위의 역은 그 모서리를 따라간다 */
    const arc = hits.find((h) => h.v != null && corner(h.q.pts, h.v, h.q.closed));
    if (!a) return (arc && onPath(now.get(arc.q)!, arc)) || [p[0], p[1]];
    const x = meet(
        p,
        a,
        L.find((l) => Math.abs(cross(l.u, a.u)) > 0.1),
      ),
      /* 구간이 짧아졌으면 그 끝에 머문다 */
      h = hostsOf(x, { paths: [now.get(a.q)!] }, 1e4)[0];
    return h && h.d > 0.5 ? [h.x, h.y] : x;
  };
  const go = (p: Point | Vec): Vec => {
    const x = follow(p);
    return [round1(x[0]), round1(x[1])];
  };
  for (const [s, pts] of H.stations)
    s.pts = s.id == H.id ? pts.map((p) => [p[0] + D[0], p[1] + D[1]]) : pts.map(go);
  for (const [a, p] of H.arrows) [a.x, a.y] = go(p);
}
