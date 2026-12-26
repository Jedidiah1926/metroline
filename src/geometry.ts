import type { Hit, MapPath, MetroMap, Point, Vec } from "./types";
import { point, round1, wrapAngle } from "./util";

export const segsOf = (p: MapPath) => {
  const n = p.pts.length,
    r: [number, number][] = [];
  for (let i = 0; i < n - (p.closed ? 0 : 1); i++) r.push([i, (i + 1) % n]);
  return r;
};

export function project(p: Point | Vec, a: Point | Vec, b: Point | Vec) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    L = dx * dx + dy * dy,
    t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0,
    x = a[0] + dx * t,
    y = a[1] + dy * t;
  return { x, y, t, d: Math.hypot(p[0] - x, p[1] - y) };
}

/* 둥근 모서리의 실제 호. 그리기와 역 붙이기가 같은 모양을 쓴다 */
export function corner(pts: Point[], i: number, closed?: boolean) {
  const n = pts.length,
    p = pts[i],
    r = p[2] || 0;
  if (!r || (!closed && (!i || i == n - 1))) return null;
  const a = pts[(i - 1 + n) % n],
    b = pts[(i + 1) % n],
    u = [a[0] - p[0], a[1] - p[1]],
    v = [b[0] - p[0], b[1] - p[1]],
    lu = Math.hypot(...u),
    lv = Math.hypot(...v);
  if (lu <= 0.1 || lv <= 0.1) return null;
  const f = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / lu / lv))) / 2;
  if (f <= 0.05 || f >= 1.55) return null;
  const tn = Math.tan(f),
    c = Math.min(r / tn, lu / 2, lv / 2),
    R = c * tn,
    s: Vec = [p[0] + (u[0] / lu) * c, p[1] + (u[1] / lu) * c],
    e: Vec = [p[0] + (v[0] / lv) * c, p[1] + (v[1] / lv) * c],
    w = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv],
    k = R / Math.sin(f) / Math.hypot(...w),
    o = [p[0] + w[0] * k, p[1] + w[1] * k];
  const a0 = Math.atan2(s[1] - o[1], s[0] - o[0]),
    da = wrapAngle(Math.atan2(e[1] - o[1], e[0] - o[0]) - a0);
  return {
    s,
    e,
    R,
    sw: u[0] * v[1] - u[1] * v[0] < 0 ? 1 : 0,
    o,
    a0,
    da,
    at: (t: number): Vec => [o[0] + R * Math.cos(a0 + da * t), o[1] + R * Math.sin(a0 + da * t)],
  };
}

interface Shape {
  /** 계산할 때의 꼭짓점과 닫힘 여부 */
  key: number[];
  corners: ReturnType<typeof corner>[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const shapes = new WeakMap<MapPath, Shape>();

/* 역마다 모든 노선을 살피므로 모서리와 범위를 기억해 둔다. 꼭짓점은 제자리에서 바뀌므로 매번 비교한다 */
function shapeOf(q: MapPath): Shape {
  const P = q.pts,
    old = shapes.get(q),
    closed = q.closed ? 1 : 0;
  if (old && old.key.length == P.length * 3 + 1 && old.key[P.length * 3] == closed) {
    let i = 0;
    while (
      i < P.length &&
      old.key[i * 3] == P[i][0] &&
      old.key[i * 3 + 1] == P[i][1] &&
      old.key[i * 3 + 2] == (P[i][2] || 0)
    )
      i++;
    if (i == P.length) return old;
  }
  const s: Shape = {
    key: [...P.flatMap((v) => [v[0], v[1], v[2] || 0]), closed],
    corners: P.map((_, i) => corner(P, i, q.closed)),
    x0: Math.min(...P.map((v) => v[0])),
    y0: Math.min(...P.map((v) => v[1])),
    x1: Math.max(...P.map((v) => v[0])),
    y1: Math.max(...P.map((v) => v[1])),
  };
  shapes.set(q, s);
  return s;
}

/* 점 p에서 가장 가까운 곳을 구간과 호마다 하나씩. i·j·t는 꺾은선 기준, v·u는 호 기준 */
function curveHits(q: MapPath, p: Point | Vec): Hit[] {
  const P = q.pts,
    n = P.length,
    K = shapeOf(q).corners,
    r: Hit[] = [],
    raw = (i: number, j: number, h: Vec) => {
      const a = P[i],
        b = P[j],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        L = dx * dx + dy * dy;
      return L ? Math.max(0, Math.min(1, ((h[0] - a[0]) * dx + (h[1] - a[1]) * dy) / L)) : 0;
    };
  for (const [i, j] of segsOf(q)) {
    const h = project(p, K[i]?.e || P[i], K[j]?.s || P[j]);
    r.push({
      x: h.x,
      y: h.y,
      d: h.d,
      q,
      i,
      j,
      t: raw(i, j, [h.x, h.y]),
      ang: Math.atan2(P[j][1] - P[i][1], P[j][0] - P[i][0]),
    });
  }
  K.forEach((k, v) => {
    if (!k) return;
    let u = wrapAngle(wrapAngle(Math.atan2(p[1] - k.o[1], p[0] - k.o[0]) - k.a0)) / k.da;
    if (!(u >= 0 && u <= 1))
      u = Math.hypot(p[0] - k.s[0], p[1] - k.s[1]) <= Math.hypot(p[0] - k.e[0], p[1] - k.e[1]) ? 0 : 1;
    const h = k.at(u),
      i = u < 0.5 ? (v - 1 + n) % n : v,
      j = u < 0.5 ? v : (v + 1) % n;
    r.push({
      x: h[0],
      y: h[1],
      d: Math.hypot(p[0] - h[0], p[1] - h[1]),
      q,
      i,
      j,
      t: raw(i, j, h),
      v,
      u,
      ang: k.a0 + k.da * u + (Math.sign(k.da) * Math.PI) / 2,
    });
  });
  return r;
}

/* 꺾은선 위의 점을 같은 자리의 곡선 위로 옮긴다 */
export function onCurve(q: MapPath, p: Vec, i: number, j: number): Vec {
  const h = curveHits(q, p)
    .filter((h) => (h.v == null ? h.i == i && h.j == j : h.v == i || h.v == j))
    .sort((a, b) => a.d - b.d)[0];
  return h ? [h.x, h.y] : p;
}

/* 기억해 둔 자리가 지금 선에서는 어디인지 */
export function onPath(q: MapPath, h: Pick<Hit, "i" | "j" | "t" | "v" | "u">): Vec | null {
  if (h.v != null && q.pts[h.v]) {
    const k = corner(q.pts, h.v, q.closed);
    return k ? k.at(h.u ?? 0) : [q.pts[h.v][0], q.pts[h.v][1]];
  }
  const a = q.pts[h.i],
    b = q.pts[h.j];
  return a && b ? onCurve(q, [a[0] + (b[0] - a[0]) * h.t, a[1] + (b[1] - a[1]) * h.t], h.i, h.j) : null;
}

/* 점 p에서 tol 안에 있는 선들, 가까운 순서로 */
export function hostsOf(
  p: Point | Vec,
  m: Pick<MetroMap, "paths">,
  tol: number,
  f?: (q: MapPath) => boolean,
): Hit[] {
  const r: Hit[] = [];
  for (const q of m.paths) {
    if (f ? !f(q) : q.k != "line") continue;
    /* 둥근 모서리는 꼭짓점들의 범위를 벗어나지 않는다. 1은 반올림 여유 */
    const s = shapeOf(q),
      far = tol + 1;
    if (p[0] < s.x0 - far || p[0] > s.x1 + far || p[1] < s.y0 - far || p[1] > s.y1 + far) continue;
    for (const h of curveHits(q, p)) if (h.d <= tol) r.push(h);
  }
  return r.sort((a, b) => a.d - b.d);
}

/* 서로 다른 두 노선이 만나는 곳 가운데 p에서 tol 안에 있는 가장 가까운 곳 */
export function crossingNear(p: Point | Vec, m: Pick<MetroMap, "paths">, tol: number): Vec | null {
  const Q = [...new Set(hostsOf(p, m, tol).map((h) => h.q))],
    near = (q: MapPath, x: Vec) => curveHits(q, x).reduce((a, b) => (b.d < a.d ? b : a)),
    far = (x: Vec) => Math.hypot(x[0] - p[0], x[1] - p[1]);
  let best: Vec | null = null;
  Q.forEach((a, i) =>
    Q.slice(i + 1).forEach((b) => {
      if (a.line == b.line) return;
      /* 가장 가까운 두 점에서 접선끼리 만나는 곳으로 옮겨 가며 좁힌다 */
      let x: Vec = [p[0], p[1]];
      for (let n = 0; n < 8; n++) {
        const A = near(a, x),
          B = near(b, x);
        if (Math.abs(Math.sin(A.ang - B.ang)) > 0.05 && Math.hypot(A.x - B.x, A.y - B.y) < 0.05) {
          const c: Vec = [A.x, A.y];
          if (far(c) <= tol && (!best || far(c) < far(best))) best = c;
          return;
        }
        const c = intersect(
          [A.x, A.y],
          [Math.cos(A.ang), Math.sin(A.ang)],
          [B.x, B.y],
          [Math.cos(B.ang), Math.sin(B.ang)],
        );
        x = c && far(c) < tol * 3 ? c : [(A.x + B.x) / 2, (A.y + B.y) / 2];
      }
    }),
  );
  return best;
}

export function intersect(a: Point | Vec, d: Vec, b: Point | Vec, e: Vec): Vec | null {
  const c = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(c) < 1e-9) return null;
  const t = ((b[0] - a[0]) * e[1] - (b[1] - a[1]) * e[0]) / c;
  return [a[0] + d[0] * t, a[1] + d[1] * t];
}

export function pathData(pts: Point[], closed?: boolean) {
  let d = "";
  pts.forEach((p, i) => {
    const k = corner(pts, i, closed),
      s = k ? k.s : p;
    d +=
      (i ? "L" : "M") +
      round1(s[0]) +
      " " +
      round1(s[1]) +
      (k ? `A${round1(k.R)} ${round1(k.R)} 0 0 ${k.sw} ${round1(k.e[0])} ${round1(k.e[1])}` : "");
  });
  return d + (closed ? "Z" : "");
}

/* 옆으로 o만큼 나란히 벌린 꼭짓점 */
export function offsetPts(p: MapPath, o: number): Point[] {
  const n = p.pts.length,
    S = segsOf(p).map(([i, j]) => {
      const a = p.pts[i],
        b = p.pts[j],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy) || 1;
      return {
        a: [a[0] - (dy / l) * o, a[1] + (dx / l) * o] as Vec,
        b: [b[0] - (dy / l) * o, b[1] + (dx / l) * o] as Vec,
        d: [dx, dy] as Vec,
      };
    });
  return p.pts.map((v, i) => {
    const A = S[p.closed ? (i - 1 + n) % n : i - 1],
      B = S[i],
      q = A && B ? intersect(A.a, A.d, B.a, B.d) || B.a : A ? A.b : B.a;
    return point(round1(q[0]), round1(q[1]), v[2]);
  });
}

export function insidePolygon(p: Vec, P: Point[]) {
  let r = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (
      P[i][1] > p[1] != P[j][1] > p[1] &&
      p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]
    )
      r = !r;
  return r;
}
