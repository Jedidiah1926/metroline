import type { MapPath, Point, Vec, VertexRef } from "./types";
import { hasDots } from "./bundle";
import { hostsOf } from "./geometry";
import { addVertex, ride, riders, twins } from "./riders";
import { app, commit, pathOf } from "./state";
import { round1 } from "./util";

/*
 * 노선의 각도를 지키며 꼭짓점을 옮긴다.
 * 구간의 방향, 움직이면 안 되는 역, 맞닿은 노선을 모두 일차식으로 적고
 * 그것을 만족하면서 가장 적게 움직이는 자리를 구한다.
 */

/* 이보다 덜 기울면 곧은 것으로 본다 */
const TILT = 0.005;
const MOST = 150;

const sub = (a: Point | Vec, b: Point | Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (d: Vec): Vec => {
  const l = Math.hypot(...d) || 1;
  return [d[0] / l, d[1] / l];
};
/* 가장 가까운 45° 방향 */
const octo = (d: Vec): Vec => {
  const n = Math.round(Math.atan2(d[1], d[0]) / (Math.PI / 4)) * (Math.PI / 4);
  return [Math.cos(n), Math.sin(n)];
};
const crooked = (a: Point | Vec, b: Point | Vec) => {
  const d = sub(b, a),
    off = Math.abs(cross(octo(d), d));
  return off > 0.5 && off / Math.hypot(...d) > TILT;
};
const segs = (q: MapPath) =>
  q.pts.slice(q.closed ? 0 : 1).map((_, i) => [i, (i + 1) % q.pts.length] as const);

/** 45° 각도에서 벗어난 구간들. */
export const crookedOf = (q: MapPath) =>
  q.k == "line" ? segs(q).flatMap(([i, j]) => (crooked(q.pts[i], q.pts[j]) ? [i] : [])) : [];

export interface Lift {
  /** 옮길 꼭짓점과 방향, 거리 */
  i: number;
  u: Vec;
  d: number;
}
interface Plan {
  q: MapPath;
  to: Vec[];
  with: VertexRef[][];
  far: number;
}

/* o에 a와 b를 바로 잇는 구간이 있으면 그 번호 */
const between = (o: MapPath, a: Point | Vec, b: Point | Vec) =>
  segs(o).find(
    ([x, y]) =>
      (gap(o.pts[x], a) < 0.6 && gap(o.pts[y], b) < 0.6) ||
      (gap(o.pts[x], b) < 0.6 && gap(o.pts[y], a) < 0.6),
  )?.[0];

/* 여러 노선이 만나서 옮길 수 없는 역. 함께 옮겨지는 노선(mate)은 세지 않는다 */
const isHeld = (p: Point | Vec, q: MapPath, mate = (_: MapPath) => false) =>
  app.map.stations.some(
    (s) =>
      s.pts.some((v) => gap(v, p) < 4) &&
      (s.pts.length > 1 ||
        !!s.join?.length ||
        hostsOf(p, app.map, hasDots(s) ? 4 : 1.3).some((h) => h.q.line != q.line && !mate(h.q))),
  );

/**
 * 각도를 지키며 옮긴 자리. 그런 자리가 없으면 null.
 * loose는 각도를 지키지 않아도 되는 구간, keep은 기운 각도 그대로 둘 구간, free면 혼자 끝나는 끝점도 움직인다.
 */
function solve(q: MapPath, free: boolean, loose: Set<number>, keep: Set<number>, lift?: Lift): Plan | null {
  const n = q.pts.length,
    base: { e: Float64Array; b: number }[] = [],
    x0 = q.pts.flatMap((p) => [p[0], p[1]]);
  let ok = true;
  /* 꼭짓점들의 식 하나를 더한다. 앞의 식들과 맞지 않으면 풀 수 없다 */
  const need = (terms: [number, Vec][], b: number) => {
    const e = new Float64Array(2 * n);
    for (const [i, v] of terms) {
      e[2 * i] += v[0];
      e[2 * i + 1] += v[1];
    }
    for (const o of base) {
      let k = 0;
      for (let t = 0; t < 2 * n; t++) k += e[t] * o.e[t];
      for (let t = 0; t < 2 * n; t++) e[t] -= k * o.e[t];
      b -= k * o.b;
    }
    const l = Math.hypot(...e);
    if (l < 1e-4) {
      if (Math.abs(b) > 0.3) ok = false;
      return;
    }
    base.push({ e: e.map((v) => v / l), b: b / l });
  };
  const onLine = (i: number, p: Point | Vec, u: Vec) => {
      const m: Vec = [-u[1], u[0]];
      need([[i, m]], dot(m, [p[0], p[1]]));
    },
    fix = (i: number) => {
      need([[i, [1, 0]]], q.pts[i][0]);
      need([[i, [0, 1]]], q.pts[i][1]);
    },
    others = app.map.paths.filter((o) => o.k == "line" && o !== q),
    /* 함께 옮길 꼭짓점. 모서리 높이를 맞출 때 옆 노선은 두고 간다 */
    mates = q.pts.map((p, i) =>
      twins(q, p).filter(([id]) => id != q.id && (i != lift?.i || pathOf(id)?.line == q.line)),
    );
  for (let i = 0; i < n; i++) {
    const p = q.pts[i],
      end = !q.closed && (!i || i == n - 1),
      H = hostsOf(p, { paths: others }, 1.2).filter((h) => i != lift?.i || h.q.line == q.line || h.v == null);
    if (isHeld(p, q) || (end && (!free || H.length))) {
      if (i == lift?.i) return null;
      fix(i);
      continue;
    }
    for (const h of H) {
      const at = [h.i, h.j].find((k) => gap(h.q.pts[k], p) < 0.6);
      /* 다른 선 위에 얹힌 꼭짓점은 그 선 위에서만 움직인다 */
      if (at == null) onLine(i, p, unit(sub(h.q.pts[h.j], h.q.pts[h.i])));
    }
    for (const [id, k] of mates[i]) {
      const o = pathOf(id)!,
        m = o.pts.length;
      for (const t of [k - 1, k + 1]) {
        if (!o.closed && (t < 0 || t >= m)) continue;
        const v = o.pts[(t + m) % m];
        /* 함께 옮겨지는 노선이 갈라져 나가는 쪽의 각도도 지킨다 */
        if (gap(v, p) > 1 && !q.pts.some((w) => gap(w, v) < 0.6) && !crooked(v, p))
          onLine(i, v, unit(sub(p, v)));
      }
    }
  }
  const dirs = segs(q).map(([i, j]): Vec | null => {
    const d = sub(q.pts[j], q.pts[i]);
    if (Math.hypot(...d) < 1) return null;
    return keep.has(i) || (lift && crooked(q.pts[i], q.pts[j])) ? unit(d) : octo(d);
  });
  segs(q).forEach(([i, j], k) => {
    const u = dirs[k],
      a = q.pts[i],
      b = q.pts[j];
    if (!u) {
      need(
        [
          [j, [1, 0]],
          [i, [-1, 0]],
        ],
        b[0] - a[0],
      );
      need(
        [
          [j, [0, 1]],
          [i, [0, -1]],
        ],
        b[1] - a[1],
      );
      return;
    }
    if (loose.has(i)) return;
    const m: Vec = [-u[1], u[0]];
    need(
      [
        [j, m],
        [i, [-m[0], -m[1]]],
      ],
      0,
    );
    for (const p of touches(q, i, j)) onLine(i, p, u);
  });
  if (lift) need([[lift.i, lift.u]], dot(lift.u, [q.pts[lift.i][0], q.pts[lift.i][1]]) + lift.d);
  if (!ok) return null;
  const x = [...x0];
  for (const { e, b } of base) {
    let k = b;
    for (let t = 0; t < 2 * n; t++) k -= e[t] * x0[t];
    for (let t = 0; t < 2 * n; t++) x[t] += k * e[t];
  }
  const to = q.pts.map((_, i): Vec => [round1(x[2 * i]), round1(x[2 * i + 1])]),
    far = Math.max(...to.map((p, i) => gap(p, q.pts[i])));
  /* 너무 멀리 가거나 구간이 뒤집히면 쓰지 않는다 */
  if (far > MOST) return null;
  for (const [k, [i, j]] of segs(q).entries()) {
    const u = dirs[k];
    if (u && dot(sub(to[j], to[i]), u) < Math.min(10, gap(q.pts[i], q.pts[j]) / 2)) return null;
  }
  return { q, to, with: mates, far };
}

/* 구간 가운데에 맞닿아 있어서 떨어지면 안 되는 곳들 */
function touches(q: MapPath, i: number, j: number): (Point | Vec)[] {
  const a = q.pts[i],
    u = unit(sub(q.pts[j], a)),
    len = gap(a, q.pts[j]),
    on = (p: Point | Vec) => {
      const d = sub(p, a),
        t = dot(d, u);
      return t > 0.6 && t < len - 0.6 && Math.abs(cross(u, d)) < 1.2;
    };
  return [
    ...app.map.paths.flatMap((o) => (o.k == "line" && o !== q ? o.pts.filter(on) : [])),
    ...app.map.stations.flatMap((s) =>
      s.pts.filter((p) => on(p) && isHeld(p, q, (o) => between(o, a, q.pts[j]) != null)),
    ),
  ];
}

function apply({ q, to, with: mates }: Plan) {
  to.forEach((p, i) => {
    for (const [id, k] of [...mates[i], [q.id, i] as VertexRef]) {
      const v = pathOf(id)!.pts[k];
      [v[0], v[1]] = p;
    }
  });
}

/* 45°로 이을 수 없는 두 점 사이에는 꺾이는 곳을 하나 넣는다 */
function bend(q: MapPath, i: number, R: ReturnType<typeof riders>) {
  const n = q.pts.length,
    j = (i + 1) % n,
    a = q.pts[i],
    b = q.pts[j];
  if (!crooked(a, b)) return;
  const [dx, dy] = sub(b, a),
    m = Math.min(Math.abs(dx), Math.abs(dy)),
    diag: Vec = [Math.sign(dx) * m, Math.sign(dy) * m],
    flat: Vec = [dx - diag[0], dy - diag[1]],
    before = q.closed || i > 0 ? unit(sub(a, q.pts[(i - 1 + n) % n])) : null,
    after = q.closed || j < n - 1 ? unit(sub(q.pts[(j + 1) % n], b)) : null,
    /* 앞뒤 구간과 더 부드럽게 이어지는 쪽으로 */
    ease = (x: Vec, y: Vec) => (before ? dot(before, unit(x)) : 0) + (after ? dot(after, unit(y)) : 0),
    first = ease(diag, flat) > ease(flat, diag) + 0.01 ? diag : flat,
    l = Math.hypot(...first),
    at: Vec = [round1(a[0] + first[0]), round1(a[1] + first[1])],
    t = l / (l + Math.hypot(...(first === diag ? flat : diag))),
    r = Math.max(...q.pts.map((p) => p[2] || 0)),
    A: Vec = [a[0], a[1]],
    B: Vec = [b[0], b[1]];
  for (const o of app.map.paths) {
    if (o.k != "line") continue;
    const s = between(o, A, B);
    if (s == null) continue;
    addVertex(o, s, gap(o.pts[s], A) < 0.6 ? t : 1 - t, R);
    o.pts[s + 1] = r ? [...at, r] : at;
  }
}

/** 기운 구간을 45° 각도로 편다. 편 구간의 수를 돌려준다. */
export function straighten(q: MapPath): number {
  const C = crookedOf(q),
    pinned = C.filter((i) => touches(q, i, (i + 1) % q.pts.length).length),
    /* 가운데가 환승역에 묶인 구간 때문에 풀리지 않으면 그 구간은 기운 채로 두고 나머지만 편다 */
    way = search(q, C, pinned, new Set()) || (pinned.length ? search(q, C, pinned, new Set(pinned)) : null);
  if (!way || (way.plan.far < 0.05 && !way.loose.size)) return 0;
  commit();
  const R = riders();
  apply(way.plan);
  for (const i of [...way.loose].sort((a, b) => b - a)) bend(q, i, R);
  ride(R);
  return Math.max(0, C.length - crookedOf(q).length);
}

/* 역 사이가 처음부터 45°가 아니면, 그 구간에만 꺾이는 곳을 넣는다 */
function search(q: MapPath, C: number[], pinned: number[], keep: Set<number>) {
  const loose = new Set<number>(),
    find = (L: Set<number>) => solve(q, false, L, keep) || solve(q, true, L, keep);
  let plan = find(loose);
  while (!plan) {
    const rest = C.filter((i) => !loose.has(i) && !pinned.includes(i));
    if (!rest.length) return null;
    let best: { i: number; plan: Plan } | null = null;
    for (const i of rest) {
      const p = find(new Set([...loose, i]));
      if (p && (!best || p.far < best.plan.far)) best = { i, plan: p };
    }
    loose.add(best ? best.i : rest[0]);
    plan = best && best.plan;
  }
  return { plan, loose };
}

/** 각도를 그대로 둔 채 꼭짓점 하나를 밀 수 있는지. */
export const canLift = (q: MapPath, lift: Lift, free: boolean) =>
  !!solve(q, free, new Set(), new Set(), lift);

export function doLift(q: MapPath, lift: Lift, free: boolean) {
  const plan = solve(q, free, new Set(), new Set(), lift);
  if (!plan) return;
  const R = riders();
  apply(plan);
  ride(R);
}
