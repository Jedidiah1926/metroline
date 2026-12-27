import type { MapPath, PathKind, Point, SnapPoint, Vec } from "./types";
import { follow, pull, shownPaths } from "./bundle";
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

const hitAt = (x: number, y: number): SnapPoint => Object.assign([x, y] as Point, { hit: true });

export function snapDraw(at: Vec, k: PathKind, free?: boolean): SnapPoint {
  const tol = 11 / app.view.k,
    p = k == "line" ? pull(at, tol, true) : at,
    v = nearVertex(p, k, tol, undefined, true);
  const drawn = app.draft?.pts ?? [],
    f = drawn[0];
  if (drawn.length > 2 && Math.hypot(f[0] - p[0], f[1] - p[1]) < tol)
    return Object.assign(hitAt(f[0], f[1]), { close: true });
  const a = drawn.at(-1);
  /* 다른 노선 위에서 시작해 같은 노선 위를 누르면 모서리를 돌아 따라간다 */
  const f2 = k == "line" && a && !free ? follow(a, at, tol, app.draft?.line) : null;
  if (f2) return Object.assign(hitAt(f2.to[0], f2.to[1]), { via: f2.via });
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

export function snapVertex(p: Vec, q: MapPath, i: number, free?: boolean): Vec {
  app.guides = [];
  const tol = 9 / app.view.k,
    v = nearVertex(p, q.k, tol, q);
  if (v) return v.p;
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
  const h = free ? undefined : hostsOf(p, app.map, tol)[0];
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
