import type { MapPath, PathKind, Point, SnapPoint, Vec, VertexRef } from "./types";
import { driftAt, follow, pull, seenLines, seenVertex, shownPaths } from "./bundle";
import { corner, hostsOf, intersect, onCurve } from "./geometry";
import { app, lineOf, options } from "./state";
import { round1, roundVec } from "./util";

export const GRID = 10;

export const toGrid = (v: number) => (options.grid ? Math.round(v / GRID) * GRID : Math.round(v));

const DIRECTIONS: Vec[] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

export const sameKind = (k: PathKind) => (q: MapPath) => (k == "line" ? q.k == "line" : q.k != "line");

function nearVertex(p: Vec, k: PathKind, tol: number, skip?: MapPath, sharp?: boolean) {
  let b: { d: number; p: Vec } | null = null;
  for (const q of app.map.paths)
    if (sameKind(k)(q) && q !== skip)
      for (const [i, v] of q.pts.entries()) {
        if (sharp && v[2] && corner(q.pts, i, q.closed)) continue;
        const d = Math.hypot(v[0] - p[0], v[1] - p[1]);
        if (d < tol && (!b || d < b.d)) b = { d, p: [v[0], v[1]] };
      }
  return b;
}

const hitAt = (x: number, y: number, o?: Vec): SnapPoint =>
  Object.assign([x, y] as Point, { hit: true }, o && { o });

/** 찍은 점이 화면에서 보이는 자리. */
export const seenAt = (p: SnapPoint): Vec => (p.o ? [p[0] + p.o[0], p[1] + p.o[1]] : [p[0], p[1]]);

/* 노선은 옆으로 비켜 그려질 수 있어서, 화면에 보이는 자리에서 붙을 곳을 찾고 원래 자리를 돌려준다 */
function snapLine(at: Vec, free?: boolean): SnapPoint {
  const tol = 11 / app.view.k,
    drawn: SnapPoint[] = app.draft?.pts ?? [],
    f = drawn[0],
    a = drawn.at(-1);
  if (f && drawn.length > 2 && Math.hypot(seenAt(f)[0] - at[0], seenAt(f)[1] - at[1]) < tol)
    return Object.assign(hitAt(f[0], f[1], f.o), { close: true });
  /* 다른 노선 위에서 시작해 같은 노선 위를 누르면 모서리를 돌아 따라간다 */
  const f2 = a && !free ? follow(a, at, tol, app.draft?.line) : null;
  if (f2) return Object.assign(hitAt(f2.to[0], f2.to[1], driftAt(f2.to, at)), { via: f2.via });
  const v = seenVertex(at, tol, undefined, true);
  if (v) return hitAt(v.d[0], v.d[1], v.o);
  const H = seenLines(at, tol * 1.6),
    h = H[0],
    on = h && h.far < tol ? hitAt(round1(h.d[0]), round1(h.d[1]), h.o) : null;
  const put = (x: number, y: number, o: Vec): SnapPoint => Object.assign([x, y] as Point, { o });
  if (!a || !options.octo || free) return on ?? put(toGrid(at[0]), toGrid(at[1]), [0, 0]);
  /* 비켜 보이는 자리에서 시작한 첫 구간은 45°를 지키느라 통째로 옆으로 비켜 보인다 */
  const o: Vec = (drawn.length == 1 && a.o) || [0, 0],
    n = Math.round(Math.atan2(at[1] - a[1] - o[1], at[0] - a[0] - o[0]) / (Math.PI / 4)),
    d: Vec = [Math.round(Math.cos((n * Math.PI) / 4)), Math.round(Math.sin((n * Math.PI) / 4))];
  if (h?.h.v != null) {
    if (on) return on;
  } else if (h) {
    const meet = (q: MapPath, from: Vec) => {
        const A = q.pts[h.h.i],
          B = q.pts[h.h.j];
        return intersect(from, d, A, [B[0] - A[0], B[1] - A[1]]);
      },
      c = meet(h.h.q, [a[0], a[1]]),
      x = meet(h.s, [a[0] + o[0], a[1] + o[1]]);
    if (c && x && Math.hypot(x[0] - at[0], x[1] - at[1]) < tol * 2)
      return hitAt(round1(c[0]), round1(c[1]), [x[0] - c[0], x[1] - c[1]]);
  }
  const l = d[0] && d[1] ? 2 : 1,
    L = ((at[0] - a[0]) * d[0] + (at[1] - a[1]) * d[1]) / l,
    /* 끝점이 다음 45° 선과 나란해지도록 격자 단위로 */
    s = options.grid ? Math.round(L / GRID) * GRID : Math.round(L),
    t = (o[0] * d[0] + o[1] * d[1]) / l;
  return put(a[0] + d[0] * s, a[1] + d[1] * s, [o[0] - d[0] * t, o[1] - d[1] * t]);
}

export function snapDraw(at: Vec, k: PathKind, free?: boolean): SnapPoint {
  if (k == "line") return snapLine(at, free);
  const tol = 11 / app.view.k,
    p = at,
    v = nearVertex(p, k, tol, undefined, true);
  const drawn = app.draft?.pts ?? [],
    f = drawn[0];
  if (drawn.length > 2 && Math.hypot(f[0] - p[0], f[1] - p[1]) < tol)
    return Object.assign(hitAt(f[0], f[1]), { close: true });
  const a = drawn.at(-1);
  if (v) return hitAt(v.p[0], v.p[1]);
  if (a && options.octo && !free) {
    const dx = p[0] - a[0],
      dy = p[1] - a[1],
      n = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)),
      d: Vec = [Math.round(Math.cos((n * Math.PI) / 4)), Math.round(Math.sin((n * Math.PI) / 4))];
    const h = hostsOf(p, app.map, tol * 1.6, sameKind(k))[0];
    if (h && h.v != null) {
      if (h.d < tol) return hitAt(round1(h.x), round1(h.y));
    } else if (h) {
      const A = h.q.pts[h.i],
        B = h.q.pts[h.j],
        c = intersect(a, d, A, [B[0] - A[0], B[1] - A[1]]);
      if (c && Math.hypot(c[0] - p[0], c[1] - p[1]) < tol * 2) return hitAt(round1(c[0]), round1(c[1]));
    }
    const L = (dx * d[0] + dy * d[1]) / (d[0] && d[1] ? 2 : 1);
    /* 끝점이 다음 45° 선과 나란해지도록 격자 단위로 */
    const s = options.grid ? Math.round(L / GRID) * GRID : Math.round(L);
    return [a[0] + d[0] * s, a[1] + d[1] * s];
  }
  const h = hostsOf(p, app.map, tol, sameKind(k))[0];
  if (h) return hitAt(round1(h.x), round1(h.y));
  return [toGrid(p[0]), toGrid(p[1])];
}

/** 꼭짓점을 화면의 at으로 끌 때 놓일 자리. g는 그 꼭짓점이 비켜 보이는 만큼, with는 함께 끌려오는 꼭짓점. */
export function snapVertex(
  at: Vec,
  q: MapPath,
  i: number,
  free?: boolean,
  g: Vec = [0, 0],
  mates: VertexRef[] = [],
): Vec {
  app.guides = [];
  const tol = 9 / app.view.k,
    p: Vec = [at[0] - g[0], at[1] - g[1]],
    tip = !q.closed && (!i || i == q.pts.length - 1);
  if (q.k == "line") {
    const v = seenVertex(at, tol, (o, j) => o === q || mates.some(([id, k]) => id == o.id && k == j), tip);
    if (v) return v.d;
    const x = tip && !free && snapTip(at, tol, q, i, mates);
    if (x) return x;
  } else {
    const v = nearVertex(p, q.k, tol, q);
    if (v) return v.p;
  }
  if (options.octo && !free) {
    const n = q.pts.length,
      nb: Point[] = [];
    if (q.closed || i > 0) nb.push(q.pts[(i - 1 + n) % n]);
    if (q.closed || i < n - 1) nb.push(q.pts[(i + 1) % n]);
    type Guide = [number, number, number, number];
    let best: { d: number; p: Vec; g: Guide[] } | null = null;
    const [first = [], second = []] = nb.map((b) => DIRECTIONS.map((d) => ({ b, d })));
    for (const A of first)
      for (const B of second) {
        const x = intersect(A.b, A.d, B.b, B.d);
        if (x) {
          const d = Math.hypot(x[0] - p[0], x[1] - p[1]);
          /* 양쪽이 모두 45°가 되는 자리에는 멀리서도 붙는다. 한쪽만 맞으면 다른 쪽이 기운다 */
          const flat =
            Math.min(Math.hypot(x[0] - A.b[0], x[1] - A.b[1]), Math.hypot(x[0] - B.b[0], x[1] - B.b[1])) < 5;
          if (d < tol * (flat ? 1.3 : 3) && (!best || d < best.d))
            best = {
              d,
              p: x,
              g: [
                [A.b[0], A.b[1], ...A.d],
                [B.b[0], B.b[1], ...B.d],
              ],
            };
        }
      }
    if (!best)
      for (const A of [...first, ...second]) {
        const u = A.d,
          l = u[0] * u[0] + u[1] * u[1],
          t = ((p[0] - A.b[0]) * u[0] + (p[1] - A.b[1]) * u[1]) / l,
          s = options.grid ? Math.round(t / 5) * 5 : Math.round(t),
          x: Vec = [A.b[0] + u[0] * t, A.b[1] + u[1] * t],
          d = Math.hypot(x[0] - p[0], x[1] - p[1]);
        if (d < tol && (!best || d < best.d))
          best = { d, p: [A.b[0] + u[0] * s, A.b[1] + u[1] * s], g: [[A.b[0], A.b[1], ...u]] };
      }
    if (best) {
      app.guides = best.g;
      return roundVec(best.p);
    }
  }
  return [toGrid(p[0]), toGrid(p[1])];
}

/* 선의 끝을 다른 선의 몸통에 붙인다. 45° 맞춤이 켜져 있으면 가지의 방향도 맞춘다 */
function snapTip(at: Vec, tol: number, q: MapPath, i: number, mates: VertexRef[]): Vec | null {
  const b = q.pts[i ? i - 1 : 1],
    h = seenLines(at, tol).find(({ h }) => {
      const A = h.q.pts[h.i],
        B = h.q.pts[h.j],
        /* 나란히 끌고 가는 중이면 붙이지 않는다 */
        turn = Math.sin(Math.atan2(at[1] - b[1], at[0] - b[0]) - Math.atan2(B[1] - A[1], B[0] - A[0]));
      return h.q !== q && !mates.some(([id]) => id == h.q.id) && Math.abs(turn) > 0.2;
    });
  if (!h) return null;
  let best = h.d,
    least = tol * 2;
  if (options.octo && h.h.v == null) {
    const A = h.h.q.pts[h.h.i],
      B = h.h.q.pts[h.h.j];
    for (const d of DIRECTIONS) {
      const x = intersect(b, d, A, [B[0] - A[0], B[1] - A[1]]),
        far = x ? Math.hypot(x[0] - h.d[0], x[1] - h.d[1]) : Infinity;
      if (x && far < least && hostsOf(x, { paths: [h.h.q] }, 0.5).length) {
        best = x;
        least = far;
      }
    }
  }
  return [round1(best[0]), round1(best[1])];
}

/** 노선에 붙는 거리. 크게 확대해도 눈에 보이는 선의 몸통 위라면 어디든 붙는다. */
export function touch(p: Vec): number {
  const on = hostsOf(p, shownPaths(), 80).find((h) => h.d <= (lineOf(h.q.line)?.w ?? 13) * 0.75 + 2);
  return Math.max(14 / app.view.k, on ? on.d + 0.5 : 0);
}

/* 확대하면 격자도 촘촘해져서 커서에서 멀리 튀지 않는다 */
const fine = () => [GRID, 5, 2].find((g) => g * app.view.k <= 14) ?? 1;

export function snapStation(at: Vec, free?: boolean): Vec {
  const tol = touch(at),
    p = free ? at : pull(at, tol);
  /* 옆으로 비켜 그려져 거기 보이지 않는 노선에는 붙지 않는다 */
  const h = free || !seenLines(at, tol).length ? undefined : hostsOf(p, app.map, tol)[0];
  if (!h) {
    const g = options.grid && !free ? fine() : 1;
    return [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g];
  }
  const step = Math.min(5, fine());
  if (h.v != null) return [round1(h.x), round1(h.y)];
  const a = h.q.pts[h.i],
    b = h.q.pts[h.j],
    on = (p: Vec) => roundVec(onCurve(h.q, p, h.i, h.j));
  if (options.grid) {
    if (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[0] - b[0]) > 20)
      return on([
        Math.max(Math.min(a[0], b[0]), Math.min(Math.max(a[0], b[0]), Math.round(h.x / step) * step)),
        h.y,
      ]);
    if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) > 20)
      return on([
        h.x,
        Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), Math.round(h.y / step) * step)),
      ]);
  }
  return [round1(h.x), round1(h.y)];
}
