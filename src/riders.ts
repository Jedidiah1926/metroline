import type { MapPath, MetroMap, Point, Rider, Vec, VertexRef } from "./types";
import { hostsOf, onPath } from "./geometry";
import { sameKind } from "./snap";
import { app, options, pathOf } from "./state";
import { round1, roundVec } from "./util";

/* 노선을 고치면 그 위의 역과 화살표가 따라온다 */
export function riders(): Rider[] {
  const r: Rider[] = [],
    add = (p: Point | Vec, set: Rider["set"]) => {
      const h = hostsOf(p, app.map, 2.5).filter((x, i, a) => a.findIndex((y) => y.q === x.q) == i);
      if (h.length)
        r.push({
          p: [p[0], p[1]],
          h: h.map((x) => ({ id: x.q.id, i: x.i, j: x.j, t: x.t, v: x.v, u: x.u, o: onPath(x.q, x)! })),
          set,
        });
    };
  for (const s of app.map.stations)
    s.pts.forEach((p, i) =>
      add(p, (m: MetroMap, q: Vec) => {
        const o = m.stations.find((x) => x.id == s.id);
        if (o) o.pts[i] = q;
      }),
    );
  for (const a of app.map.arrows)
    add([a.x, a.y], (m: MetroMap, q: Vec) => {
      const o = m.arrows.find((x) => x.id == a.id);
      if (o) [o.x, o.y] = q;
    });
  return r;
}

export function ride(R: Rider[]) {
  for (const r of R) {
    let mv: Vec | null = null,
      stay = false;
    for (const h of r.h) {
      const q = pathOf(h.id),
        n = q && onPath(q, h);
      if (!n) continue;
      if (Math.hypot(n[0] - h.o[0], n[1] - h.o[1]) > 0.05) mv ??= roundVec(n);
      else stay = true;
    }
    r.set(app.map, mv && !stay ? mv : [...r.p]);
  }
}

/* 꼭짓점을 넣거나 빼도 역이 따라오도록, 기억해 둔 자리의 번호를 새 꼭짓점에 맞춘다 */
export function addVertex(q: MapPath, i: number, t: number, R: Rider[]) {
  const n = q.pts.length,
    a = q.pts[i],
    b = q.pts[(i + 1) % n],
    up = (k: number) => (k > i ? k + 1 : k);
  q.pts.splice(i + 1, 0, [round1(a[0] + (b[0] - a[0]) * t), round1(a[1] + (b[1] - a[1]) * t)]);
  for (const r of R)
    for (const h of r.h)
      if (h.id == q.id) {
        if (h.i == i) {
          if (h.t <= t) {
            h.t = t ? h.t / t : 0;
            h.j = i + 1;
          } else {
            h.t = (h.t - t) / (1 - t);
            h.i = i + 1;
            h.j = up(h.j);
          }
        } else {
          h.i = up(h.i);
          h.j = up(h.j);
        }
        if (h.v != null) h.v = up(h.v);
      }
}

export function removeVertex(q: MapPath, v: number, R: Rider[]) {
  const n = q.pts.length,
    a = (v - 1 + n) % n,
    b = (v + 1) % n,
    L = (i: number, j: number) => Math.hypot(q.pts[i][0] - q.pts[j][0], q.pts[i][1] - q.pts[j][1]),
    A = L(a, v),
    B = L(v, b),
    end = !q.closed && (!v || v == n - 1),
    dn = (k: number) => (k > v ? k - 1 : k);
  q.pts.splice(v, 1);
  for (const r of R)
    r.h = r.h.filter((h) => {
      if (h.id != q.id) return true;
      const on = h.i == v || h.j == v;
      if (on && end) return false;
      if (on) {
        h.t = (h.i == v ? A + h.t * B : h.t * A) / (A + B || 1);
        h.i = a;
        h.j = b;
        if (h.v == v) h.v = null;
      }
      h.i = dn(h.i);
      h.j = dn(h.j);
      if (h.v != null) h.v = dn(h.v);
      return true;
    });
}

/* 같은 자리에 맞닿은 꼭짓점들 */
export function twins(q: MapPath, pt: Point): VertexRef[] {
  const r: VertexRef[] = [];
  if (options.glue)
    for (const o of app.map.paths)
      if (sameKind(q.k)(o))
        o.pts.forEach((v, i) => {
          if (Math.hypot(v[0] - pt[0], v[1] - pt[1]) < 0.6) r.push([o.id, i]);
        });
  return r;
}

/* 꼭짓점을 지웠을 때 떨어진 역을 가까운 노선에 다시 붙인다 */
export function reattach() {
  for (const s of app.map.stations)
    if (s.pts.length == 1 && !hostsOf(s.pts[0], app.map, 3).length) {
      const h = hostsOf(s.pts[0], app.map, 60)[0];
      if (h) s.pts[0] = [round1(h.x), round1(h.y)];
    }
  for (const a of app.map.arrows)
    if (!hostsOf([a.x, a.y], app.map, 3).length) {
      const h = hostsOf([a.x, a.y], app.map, 60)[0];
      if (h) {
        a.x = round1(h.x);
        a.y = round1(h.y);
      }
    }
}
