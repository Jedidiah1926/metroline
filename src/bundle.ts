import type { Arrow, Hit, Line, MapPath, Point, Station, Vec } from "./types";
import { corner, hostsOf, intersect, onCurve } from "./geometry";
import { app, lineOf } from "./state";
import { round1 } from "./util";

/*
 * 같은 길을 지나는 노선들은 지도 데이터에서는 한자리에 겹쳐 있고, 그릴 때만 옆으로 벌린다.
 * 한 직선 위에서 이어지는 구간들을 통로로 묶어 노선마다 자리를 정하고,
 * 벌어진 선(shown)은 원래 선과 꼭짓점 수가 같아서 번호를 그대로 쓸 수 있다.
 */

/** 나란한 노선 사이의 빈틈. */
const GAP = 5;
/** 이보다 짧게 겹치면 함께 달리는 것으로 보지 않는다. */
const SHORT = 30;

interface Seg {
  q: MapPath;
  i: number;
  j: number;
  a: Point;
  b: Point;
  len: number;
  u: Vec;
  /** 노선 목록에서의 순서 */
  li: number;
}
/** 두 선이 겹치는 곧은 조각. 방향은 A를 따라간다. */
interface Piece {
  A: Seg;
  B: Seg;
  p0: Vec;
  p1: Vec;
  len: number;
  same: boolean;
}
export interface Corridor {
  /** 오른쪽(가로면 아래쪽)을 +로 하는 방향 */
  u: Vec;
  /** 자리 순서대로 */
  lines: Line[];
  off: Map<string, number>;
  pieces: Piece[];
}
interface Layout {
  key: unknown[];
  shown: Map<MapPath, MapPath>;
  orig: Map<MapPath, MapPath>;
  paths: MapPath[];
  at: Map<MapPath, Map<number, Corridor>>;
  corridors: Corridor[];
}

const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const sub = (a: Point | Vec, b: Point | Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const gap = (a: Point | Vec, b: Point | Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/* 나아가는 방향의 오른쪽 */
const right = (u: Vec): Vec => [-u[1], u[0]];
const along = (a: Point | Vec, u: Vec, t: number): Vec => [a[0] + u[0] * t, a[1] + u[1] * t];
/* 그 방향의 오른쪽이 화면의 오른쪽·아래쪽이면 1 */
const visual = (u: Vec) => {
  const n = right(u),
    s = n[0] + n[1];
  return (Math.abs(s) > 0.1 ? s : n[1]) > 0 ? 1 : -1;
};

/* ---- 계산해 둔 배치 ---- */

let cache: Layout | null = null,
  held = 0;
/* 한 번 그리는 동안만 기억하는 역 표시 */
const dots = new Map<Station, Dot[]>(),
  marks = new Map<Station, Vec[]>();

function once<T>(m: Map<Station, T>, s: Station, f: (s: Station) => T): T {
  if (!held) return f(s);
  let v = m.get(s);
  if (!v) m.set(s, (v = f(s)));
  return v;
}

function keyOf(old?: unknown[]): unknown[] | null {
  const k: unknown[] = [];
  let n = 0,
    same = !!old;
  const put = (v: unknown) => {
    if (same && old![n] !== v) same = false;
    if (!old) k.push(v);
    n++;
    return same || !old;
  };
  for (const l of app.map.lines) if (!put(l) || !put(l.id) || !put(l.w)) return null;
  for (const q of app.map.paths) {
    if (q.k != "line") continue;
    if (!put(q) || !put(q.line) || !put(q.closed) || !put(q.side) || !put(q.pts.length)) return null;
    for (const p of q.pts) if (!put(p[0]) || !put(p[1]) || !put(p[2] || 0)) return null;
  }
  return old ? (same && n == old.length ? old : null) : k;
}

/** 지도가 그대로면 지난 결과를 다시 쓴다. */
function layout(): Layout {
  if (cache && (held || keyOf(cache.key))) return cache;
  return (cache = compute());
}

/** f가 도는 동안 노선이 바뀌지 않는다고 알려서 매번 확인하지 않게 한다. */
export function steady<T>(f: () => T): T {
  layout();
  held++;
  try {
    return f();
  } finally {
    if (!--held) {
      dots.clear();
      marks.clear();
    }
  }
}

/** 화면에 그려지는 모습의 선. 벌어지지 않았으면 원래 것. */
export const shownPath = (q: MapPath) => layout().shown.get(q) || q;
export const shownPaths = () => ({ paths: layout().paths });

function compute(): Layout {
  const lay: Layout = {
      key: keyOf()!,
      shown: new Map(),
      orig: new Map(),
      paths: [],
      at: new Map(),
      corridors: [],
    },
    segs: Seg[] = [],
    own = new Map<MapPath, Seg[]>(),
    order = new Map(app.map.lines.map((l, i) => [l.id, i]));
  lay.paths = app.map.paths.filter((q) => q.k == "line");
  for (const q of lay.paths) {
    const S: Seg[] = [],
      n = q.pts.length;
    for (let i = 0; i < (q.closed ? n : n - 1); i++) {
      const j = (i + 1) % n,
        a = q.pts[i],
        b = q.pts[j],
        len = gap(a, b);
      if (len > 0.5)
        S.push({
          q,
          i,
          j,
          a,
          b,
          len,
          u: [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
          li: order.get(q.line!) ?? 0,
        });
    }
    own.set(q, S);
    segs.push(...S);
  }

  /* 한 직선 위에서 겹치는 구간끼리 묶는다 */
  const root = segs.map((_, i) => i),
    find = (i: number): number => (root[i] == i ? i : (root[i] = find(root[i]))),
    pieces: Piece[] = [];
  segs.forEach((A, x) => {
    for (let y = x + 1; y < segs.length; y++) {
      const B = segs[y];
      if (Math.abs(cross(A.u, B.u)) > 0.03) continue;
      const ba = sub(B.a, A.a),
        bb = sub(B.b, A.a),
        t0 = dot(ba, A.u),
        t1 = dot(bb, A.u),
        lo = Math.max(0, Math.min(t0, t1)),
        hi = Math.min(A.len, Math.max(t0, t1)),
        line = A.q.line == B.q.line;
      if (hi - lo < (line ? -0.6 : 3)) continue;
      const d0 = cross(A.u, ba),
        d1 = cross(A.u, bb),
        off = (t: number) => d0 + ((d1 - d0) * (t - t0)) / (t1 - t0);
      if (Math.abs(off(lo)) > 1.2 || Math.abs(off(hi)) > 1.2) continue;
      if (A.q === B.q && !((A.j == B.i || B.j == A.i) && dot(A.u, B.u) > 0)) continue;
      if (line) root[find(y)] = find(x);
      else
        pieces.push({
          A,
          B,
          p0: along(A.a, A.u, lo),
          p1: along(A.a, A.u, hi),
          len: hi - lo,
          same: dot(A.u, B.u) > 0,
        });
    }
  });
  const side = sidesOf(pieces, own),
    groups = new Map<number, Seg[]>(),
    index = new Map(segs.map((s, i) => [s, i]));
  if (!side.size) return lay;
  for (const p of side.keys()) root[find(index.get(p.B)!)] = find(index.get(p.A)!);
  segs.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) || []), s]));
  const offset = new Map<Seg, number>();
  for (const [g, S] of groups) {
    const P = [...side.keys()].filter((p) => find(index.get(p.A)!) == g);
    if (!P.length) continue;
    const c = arrange(S, P, side);
    lay.corridors.push(c);
    for (const s of S) {
      offset.set(s, (c.off.get(s.q.line!) || 0) * (dot(s.u, c.u) > 0 ? 1 : -1));
      if (!lay.at.has(s.q)) lay.at.set(s.q, new Map());
      lay.at.get(s.q)!.set(s.i, c);
    }
  }
  for (const q of lay.paths) {
    const s = spread(q, own, offset);
    if (!s) continue;
    lay.shown.set(q, s);
    lay.orig.set(s, q);
  }
  lay.paths = lay.paths.map((q) => lay.shown.get(q) || q);
  return lay;
}

/* 함께 달리는 조각마다 B가 A의 오른쪽(1)인지 왼쪽(-1)인지 */
function sidesOf(pieces: Piece[], own: Map<MapPath, Seg[]>) {
  const res = new Map<Piece, number>(),
    pairs = new Map<string, Piece[]>();
  for (const p of pieces) {
    const k = JSON.stringify([p.A.q.id, p.B.q.id]);
    pairs.set(k, [...(pairs.get(k) || []), p]);
  }
  /* p에서 갈라져 나가는 방향. 거기서 끝나면 null */
  const leave = (s: Seg, p: Vec, fwd: boolean): Vec | null => {
    const sign = fwd ? 1 : -1,
      at = fwd ? s.b : s.a,
      n = gap(p, at) > 1 ? s : own.get(s.q)!.find((o) => (fwd ? o.i == s.j : o.j == s.i));
    return n ? [n.u[0] * sign, n.u[1] * sign] : null;
  };
  const turn = (u: Vec, a: Vec | null, b: Vec | null) => {
    if (!a || !b) return 0;
    const d = Math.atan2(cross(u, b), dot(u, b)) - Math.atan2(cross(u, a), dot(u, a));
    return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
  };
  for (const list of pairs.values()) {
    const { q: a } = list[0].A,
      { q: b } = list[0].B;
    list.sort((x, y) => x.A.i - y.A.i || gap(x.A.a, x.p0) - gap(y.A.a, y.p0));
    /* 모서리를 돌아 이어지는 조각들은 한 번에 정해야 안팎이 뒤집히지 않는다 */
    const runs: Piece[][] = [];
    for (const p of list) {
      const last = runs.at(-1)?.at(-1);
      if (last && last.same == p.same && gap(last.p1, p.p0) < 1.5) runs.at(-1)!.push(p);
      else runs.push([p]);
    }
    if (runs.length > 1 && a.closed) {
      const z = runs.at(-1)!;
      if (gap(z.at(-1)!.p1, runs[0][0].p0) < 1.5 && z[0].same == runs[0][0].same)
        runs[0].unshift(...runs.pop()!);
    }
    for (const run of runs) {
      if (run.reduce((a, p) => a + p.len, 0) < SHORT) continue;
      const f = run[0],
        l = run[run.length - 1],
        back: Vec = [-f.A.u[0], -f.A.u[1]],
        chosen = a.side?.[b.id] ?? (b.side?.[a.id] ?? 0) * (f.same ? -1 : 1);
      const v =
        chosen ||
        turn(l.A.u, leave(l.A, l.p1, true), leave(l.B, l.p1, l.same)) ||
        -turn(back, leave(f.A, f.p0, false), leave(f.B, f.p0, !f.same)) ||
        /* 갈라지는 데가 없으면 목록에서 앞선 노선을 위·왼쪽에 */
        visual(f.A.u) * (f.A.li < f.B.li ? 1 : -1);
      for (const p of run) res.set(p, v);
    }
  }
  return res;
}

/* 통로 안에서 노선마다 자리를 정한다. 만나지 않는 노선끼리는 같은 자리를 쓴다 */
function arrange(S: Seg[], pieces: Piece[], side: Map<Piece, number>): Corridor {
  const long = S.reduce((a, b) => (b.len > a.len ? b : a)),
    v = visual(long.u),
    u: Vec = [long.u[0] * v, long.u[1] * v],
    rel = new Map<string, Map<string, { r: number; len: number }>>(),
    put = (a: string, b: string, r: number, len: number) => {
      if (!rel.has(a)) rel.set(a, new Map());
      const o = rel.get(a)!.get(b);
      if (!o || o.len < len) rel.get(a)!.set(b, { r, len });
    };
  for (const p of pieces) {
    const r = side.get(p)! * (dot(p.A.u, u) > 0 ? 1 : -1);
    put(p.A.q.line!, p.B.q.line!, r, p.len);
    put(p.B.q.line!, p.A.q.line!, -r, p.len);
  }
  const cover = new Map<string, { len: number; li: number }>();
  for (const s of S) {
    const c = cover.get(s.q.line!) || { len: 0, li: s.li };
    c.len += s.len;
    cover.set(s.q.line!, c);
  }
  /* 앞(왼쪽)에 와야 할 노선이 남지 않은 것부터 고른다 */
  const rest = [...cover.keys()].sort((a, b) => cover.get(a)!.li - cover.get(b)!.li),
    ids: string[] = [];
  while (rest.length) {
    const before = (id: string) => rest.filter((o) => rel.get(id)?.get(o)?.r == -1).length,
      next = rest.reduce((a, b) => (before(b) < before(a) ? b : a));
    ids.push(next);
    rest.splice(rest.indexOf(next), 1);
  }
  const slot = new Map<string, number>();
  ids.forEach((id, i) => {
    const prev = ids.slice(0, i).filter((o) => rel.get(id)?.has(o));
    slot.set(id, prev.length ? Math.max(...prev.map((o) => slot.get(o)!)) + 1 : 0);
  });
  for (let i = ids.length - 1; i >= 0; i--) {
    const next = ids.slice(i + 1).filter((o) => rel.get(ids[i])?.has(o));
    if (next.length) slot.set(ids[i], Math.min(...next.map((o) => slot.get(o)!)) - 1);
  }
  const wide: number[] = [];
  for (const [id, s] of slot) wide[s] = Math.max(wide[s] || 0, lineOf(id)?.w ?? 13);
  const pos: number[] = [];
  for (let i = 0; i < wide.length; i++)
    pos[i] = i ? pos[i - 1] + (wide[i - 1] || 0) / 2 + (wide[i] || 0) / 2 + GAP : 0;
  /* 가장 길게 지나는 노선은 제자리에 두고 나머지를 비킨다 */
  const main = ids.reduce((a, b) => {
      const x = cover.get(a)!,
        y = cover.get(b)!;
      return y.len > x.len + 1 || (Math.abs(y.len - x.len) <= 1 && y.li < x.li) ? b : a;
    }),
    zero = pos[slot.get(main)!];
  return {
    u,
    lines: ids.sort((a, b) => slot.get(a)! - slot.get(b)!).map((id) => lineOf(id)!),
    off: new Map([...slot].map(([id, s]) => [id, pos[s] - zero])),
    pieces,
  };
}

/* 구간마다 정해진 만큼 비킨 선. 비킬 것이 없으면 null */
function spread(q: MapPath, own: Map<MapPath, Seg[]>, offset: Map<Seg, number>): MapPath | null {
  const S = own.get(q)!,
    off = (s: Seg) => offset.get(s) || 0;
  let moved = false;
  /* 선의 끝이 같은 노선의 다른 선에 닿아 있으면 거기까지 이어 준다 */
  const join = (v: Point, s: Seg) => {
    for (const [o, T] of own)
      if (o !== q && o.line == q.line)
        for (const t of T) {
          const d = sub(v, t.a),
            x = dot(d, t.u);
          if (
            Math.abs(cross(t.u, d)) < 1.2 &&
            x > -1.2 &&
            x < t.len + 1.2 &&
            Math.abs(cross(t.u, s.u)) > 0.1 &&
            (off(t) || off(s))
          )
            return t;
        }
  };
  const pts = q.pts.map((v, i): Point => {
    let A = S.find((s) => s.j == i),
      B = S.find((s) => s.i == i);
    const only = A || B;
    if (!only) return v;
    if (!A) A = join(v, only);
    else if (!B) B = join(v, only);
    const a = A && off(A),
      b = B && off(B);
    if (!a && !b) return v;
    moved = true;
    const put = (s: Seg, o: number) => along(v, right(s.u), o);
    let p: Vec;
    if (A && B) {
      const x = Math.abs(cross(A.u, B.u)) > 0.03 ? intersect(put(A, a!), A.u, put(B, b!), B.u) : null;
      p = x && gap(x, v) < 4 * (Math.abs(a!) + Math.abs(b!)) ? x : put(a ? A : B, a || b!);
    } else p = put(only, a || b!);
    if (!v[2] || !A || !B) return [round1(p[0]), round1(p[1])];
    /* 안쪽 노선은 덜, 바깥쪽 노선은 더 둥글게 */
    const R = corner(q.pts, i, q.closed)?.R ?? v[2],
      r = R - (Math.sign(cross(A.u, B.u)) * (a! + b!)) / 2;
    return [round1(p[0]), round1(p[1]), Math.max(4, round1(r))];
  });
  return moved ? { ...q, pts } : null;
}

/* ---- 화면과 데이터 사이 ---- */

/** 화면의 점을, 거기 보이는 노선의 원래 자리로 옮긴다. sharp이면 꼭짓점을 먼저 찾는다. */
export function pull(p: Vec, tol: number, sharp?: boolean): Vec {
  const L = layout();
  if (!L.shown.size) return p;
  if (sharp) {
    let best: { d: number; p: Vec } | null = null;
    for (const [q, s] of L.shown)
      s.pts.forEach((v, i) => {
        const d = gap(v, p);
        if (d < tol && (!best || d < best.d) && !corner(q.pts, i, q.closed))
          best = { d, p: [q.pts[i][0], q.pts[i][1]] };
      });
    if (best) return (best as { p: Vec }).p;
  }
  const h = hostsOf(p, L, tol)[0],
    q = h && L.orig.get(h.q);
  return q ? onCurve(q, [h.x, h.y], h.i, h.j) : p;
}

/** 화면의 점에 가장 가까이 보이는 노선. */
export const lineAt = (p: Vec, tol: number) => hostsOf(p, shownPaths(), tol)[0]?.q.line;

/** 끌기 시작할 때, 꼭짓점이나 구간이 원래 자리에서 비켜나 보이는 만큼. */
export function shiftOf(q: MapPath, i: number, j = i): Vec {
  const s = shownPath(q).pts;
  return [
    (s[i][0] + s[j][0] - q.pts[i][0] - q.pts[j][0]) / 2,
    (s[i][1] + s[j][1] - q.pts[i][1] - q.pts[j][1]) / 2,
  ];
}

/** 그 꼭짓점에서 두 선이 함께 달리는지. */
export function together(q: MapPath, i: number, o: MapPath, j: number) {
  const L = layout(),
    n = (p: MapPath, k: number) => [k, (k - 1 + p.pts.length) % p.pts.length].map((x) => L.at.get(p)?.get(x));
  return n(q, i).some((c) => c && n(o, j).includes(c));
}

/* ---- 역과 화살표가 보이는 자리 ---- */

interface Spot {
  l: Line;
  p: Vec;
  /** 그 자리에서 노선의 방향들 */
  ang: number[];
  q: MapPath;
}
const parallel = (a: number, b: number) => Math.abs(Math.sin(a - b)) < 0.2;

function spotsAt(p: Point | Vec, skip: string[] = []): Spot[] {
  const by = new Map<string, Hit[]>();
  for (const h of hostsOf(p, app.map, 4)) by.set(h.q.line!, [...(by.get(h.q.line!) || []), h]);
  const all = app.map.lines.flatMap((l): Spot[] => {
      const H = by.get(l.id);
      if (!H) return [];
      const q = H[0].q,
        s = shownPath(q),
        n = s === q ? null : hostsOf(p, { paths: [s] }, 1e4)[0];
      return [
        {
          l,
          q,
          p: n ? [round1(n.x), round1(n.y)] : [p[0], p[1]],
          ang: H.filter((h) => h.d < H[0].d + 1).map((h) => h.ang),
        },
      ];
    }),
    on = all.filter((s) => !skip.includes(s.l.id));
  return on.length ? on : all;
}

/* 나란히 달리는 노선들. 자리 순서대로 */
function sideBySide(S: Spot[]) {
  let best: { on: Spot[]; n: Vec } | null = null;
  for (const a of S)
    for (const ang of a.ang) {
      const on = S.filter((s) => s.ang.some((x) => parallel(x, ang)));
      if (on.length < 2 || (best && best.on.length >= on.length)) continue;
      const u: Vec = [Math.cos(ang), Math.sin(ang)],
        v = visual(u),
        n: Vec = [right(u)[0] * v, right(u)[1] * v];
      on.sort((x, y) => dot(x.p, n) - dot(y.p, n));
      if (on.every((s, i) => !i || gap(s.p, on[i - 1].p) > 2)) best = { on, n };
    }
  return best;
}

/* 엇갈리는 노선들이 화면에서 만나는 곳 */
function meeting(S: Spot[], p: Vec): Vec {
  if (!S.length) return p;
  const a = S[0],
    b = S.find((s) => !parallel(s.ang[0], a.ang[0]));
  if (!b) return a.p;
  const dir = (s: Spot): Vec => [Math.cos(s.ang[0]), Math.sin(s.ang[0])],
    x = gap(a.p, p) + gap(b.p, p) ? intersect(a.p, dir(a), b.p, dir(b)) : null;
  return x && gap(x, p) < 80 ? [round1(x[0]), round1(x[1])] : a.p;
}

export interface Dot {
  p: Vec;
  c: string[];
  r: number;
  /** 역의 몇째 점에서 나왔는지 */
  i: number;
}

/** 캡슐 안의 점과 그 색. 점 하나가 여러 노선 위에 있으면 노선마다 하나씩 나란히 놓는다. */
export const capDots = (s: Station) => once(dots, s, findDots);

function findDots(s: Station): Dot[] {
  const on = s.pts.map((p) => spotsAt(p, s.skip));
  return s.pts.flatMap((v, i): Dot[] => {
    const p: Vec = [v[0], v[1]],
      /* 옆 점이 이미 보여 주는 노선은 뺀다 */
      rest = on[i].filter((x) => !on.some((o, j) => j != i && o.length == 1 && o[0].l == x.l)),
      S = rest.length ? rest : on[i],
      one = (x: Spot, at = x.p, r = 9): Dot => ({ p: at, c: [x.l.color], r, i });
    if (S.length < 2) return S.length ? [one(S[0])] : [{ p, c: [], r: 9, i }];
    const main = sideBySide(S);
    if (main) {
      const { on, n } = main,
        d = Math.min(...on.slice(1).map((x, k) => gap(x.p, on[k].p)), 20),
        r = Math.min(9, d / 2 - 1.5),
        head: Dot[] = [],
        tail: Dot[] = [];
      /* 가로질러 오는 노선은 오는 쪽 끝에 붙인다 */
      for (const x of S) {
        if (on.includes(x)) continue;
        const reach = hostsOf(p, { paths: [x.q] }, 4).flatMap((h) => {
            const k = [Math.cos(h.ang), Math.sin(h.ang)] as Vec,
              len = gap(x.q.pts[h.i], x.q.pts[h.j]);
            return [h.t * len > 10 ? -dot(k, n) : 0, (1 - h.t) * len > 10 ? dot(k, n) : 0];
          }),
          up = Math.min(...reach) < -0.2,
          down = Math.max(...reach) > 0.2;
        if (up && !down) head.unshift(one(x, along(on[0].p, n, -d * (head.length + 1)), r));
        else tail.push(one(x, along(on[on.length - 1].p, n, d * (tail.length + 1)), r));
      }
      return [...head, ...on.map((x) => one(x, x.p, r)), ...tail].map((o) => ({
        ...o,
        p: [round1(o.p[0]), round1(o.p[1])],
      }));
    }
    const c = meeting(S, p);
    if (s.pts.length > 1) return [{ p: c, c: S.map((x) => x.l.color), r: 9, i }];
    return S.map((x, k) => one(x, [c[0] + (k - (S.length - 1) / 2) * 20, c[1]]));
  });
}

/** 역 표시를 이루는 점들. */
export const markerPts = (s: Station) => once(marks, s, findPts);

function findPts(s: Station): Vec[] {
  if (s.mk != "cap" && !layout().shown.size) return s.pts.map((p) => [p[0], p[1]]);
  if (s.mk == "cap") return capDots(s).map((d) => d.p);
  return s.pts.flatMap((v) => {
    const S = spotsAt(v, s.skip);
    return sideBySide(S)?.on.map((x) => x.p) ?? [meeting(S, [v[0], v[1]])];
  });
}

/** 화살표가 보이는 자리와 방향. 노선 위가 아니면 null. */
export function arrowSpot(a: Arrow): { x: number; y: number; ang: number; l: Line } | null {
  const H = hostsOf([a.x, a.y], app.map, 8),
    h = H.find((h) => h.q.line == a.line) || H[0];
  if (!h) return null;
  const s = shownPath(h.q),
    n = s === h.q ? null : hostsOf([a.x, a.y], { paths: [s] }, 1e4)[0];
  return { x: n ? n.x : a.x, y: n ? n.y : a.y, ang: n ? n.ang : h.ang, l: lineOf(h.q.line)! };
}

/* ---- 순서 바꾸기 ---- */

export interface Order {
  /** 몇째 통로인지 */
  c: number;
  lines: Line[];
}

function ordersIn(C: Set<Corridor>, keep: (c: Corridor) => Set<string>): Order[] {
  const seen = new Set<string>();
  return [...C].flatMap((c) => {
    const on = keep(c),
      lines = c.lines.filter((l) => on.has(l.id)),
      k = lines
        .map((l) => l.id)
        .sort()
        .join("\n");
    if (lines.length < 2 || seen.has(k)) return [];
    seen.add(k);
    return [{ c: layout().corridors.indexOf(c), lines }];
  });
}

/** 이 선이 함께 달리는 노선들. 위·왼쪽부터. 여러 군데면 여러 개. */
export function ordersOf(q: MapPath): Order[] {
  return ordersIn(new Set(layout().at.get(q)?.values()), (c) => {
    const on = new Set<string>();
    for (const p of c.pieces) if (p.A.q === q || p.B.q === q) on.add(p.A.q.line!).add(p.B.q.line!);
    return on;
  });
}

/** 역을 나란히 지나는 노선들. */
export function ordersAt(s: Station): Order[] {
  const at = layout().at,
    H = s.pts.flatMap((p) => hostsOf(p, app.map, 4)),
    C = new Set(H.flatMap((h) => at.get(h.q)?.get(h.i) ?? [])),
    ids = new Set(H.map((h) => h.q.line!));
  return ordersIn(C, () => ids);
}

/** 역을 지나는 모든 노선. */
export const linesOf = (s: Station) =>
  app.map.lines.filter((l) => s.pts.some((p) => hostsOf(p, app.map, 4).some((h) => h.q.line == l.id)));

/** 통로에서 이웃한 두 노선의 자리를 바꾼다. */
export function swapLines(c: number, a: string, b: string) {
  const k = layout().corridors[c];
  if (!k) return;
  const first = k.lines.findIndex((l) => l.id == a) < k.lines.findIndex((l) => l.id == b);
  for (const p of k.pieces) {
    const A = p.A.q.line,
      B = p.B.q.line;
    if (!((A == a && B == b) || (A == b && B == a))) continue;
    /* 지금 A가 앞이면 B를 A의 앞으로 보낸다 */
    const after = (A == a) == first;
    p.A.q.side = { ...p.A.q.side, [p.B.q.id]: (after ? -1 : 1) * (dot(p.A.u, k.u) > 0 ? 1 : -1) };
    if (p.B.q.side)
      p.B.q.side = Object.fromEntries(Object.entries(p.B.q.side).filter(([k]) => k != p.A.q.id));
  }
}

/* ---- 따라 그리기 ---- */

/** a에서 p까지 다른 노선을 따라갈 때 지나는 꼭짓점과 닿는 점. 따라갈 모서리가 없으면 null. */
export function follow(a: Point, p: Vec, tol: number, own?: string): { via: Point[]; to: Vec } | null {
  const L = layout();
  for (const h of hostsOf(p, L, tol)) {
    const q = L.orig.get(h.q) || h.q;
    if (q.line == own) continue;
    const from = hostsOf(a, { paths: [q] }, 0.6).find((x) => x.v == null);
    if (!from) continue;
    const n = q.pts.length,
      tip = [0, n - 1].find((i) => !q.closed && gap(h.q.pts[i], p) < tol);
    let to: Vec,
      i = h.i;
    if (tip != null) {
      to = [q.pts[tip][0], q.pts[tip][1]];
      i = tip ? n - 2 : 0;
    } else if (h.v != null) {
      /* 둥근 모서리 위에서는 곧은 데까지만 */
      const k = corner(q.pts, h.v, q.closed);
      if (!k) continue;
      to = h.u! < 0.5 ? k.s : k.e;
    } else to = onCurve(q, [h.x, h.y], h.i, h.j);
    const go = (step: 1 | -1) => {
        const r: Point[] = [];
        for (let k = from.i; k != i; k = (k + step + n) % n) {
          if (r.length > n) return null;
          const v = q.pts[step > 0 ? (k + 1) % n : k];
          r.push([...v]);
        }
        return r;
      },
      ways = (q.closed ? [go(1), go(-1)] : [go(i > from.i ? 1 : -1)]).filter((w) => w != null),
      via = ways.sort((x, y) => x.length - y.length)[0]?.filter((v) => gap(v, a) > 0.6 && gap(v, to) > 0.6);
    if (via?.length) return { via, to: [round1(to[0]), round1(to[1])] };
  }
  return null;
}
