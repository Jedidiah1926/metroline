import type { Arrow, Hit, Line, MapPath, Point, Station, Vec } from "./types";
import { corner, hostsOf, intersect, onCurve } from "./geometry";
import { underWork } from "./icons";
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
  /** 조각마다 A가 B의 앞(1)인지 뒤(-1)인지 */
  rel: Map<Piece, number>;
}
/** 환승 캡슐의 칸 하나와 거기 들어가는 노선. */
interface Cell {
  l: Line;
  p: Vec;
  r: number;
  /** 원래 노선이 역에 닿는 곳 */
  from: Vec;
}
/** 역 하나의 칸들. */
interface Seats {
  /** 역을 나란히 지나는 통로와 그 노선들. 없으면 순서는 이 역만의 것 */
  road?: Corridor;
  main: string[];
  list: Cell[];
}
interface Layout {
  cells: Map<Station, Seats>;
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
  marks = new Map<Station, Mark[]>();

/** 한 번 그리는 동안 기억해 둘 것이 더 있으면 여기에 넣는다. 다 그리면 비운다. */
export const perDraw: Map<unknown, unknown>[] = [dots, marks];

export function once<K, T>(m: Map<K, T>, s: K, f: (s: K) => T): T {
  if (!held) return f(s);
  let v = m.get(s);
  if (v === undefined) m.set(s, (v = f(s)));
  return v;
}

/* 캡슐과 고리의 배율. 굵기 13인 선에서 1이고, 아주 얇은 선에서도 알아볼 만큼은 남긴다 */
const hubScale = (w: number) => Math.max(0.4, w / 13);
/* 칸 사이를 가장 넓게 벌릴 때. 나란한 노선이 이보다 붙어 있으면 그 간격을 따른다 */
const farthest = (z: number, w: number) => Math.max(20 * z, w + GAP);
const dotRadius = (step: number, z: number) =>
  step >= 20 * z ? 9 * z : Math.min(9 * z, step / 2 - 1.5 * Math.min(1, z));

/** 역이 옆 노선까지 함께 묶을 수 있는 거리. */
export const REACH = 45;

/* 역에 서는 노선들이 역에 닿는 곳. 옆에서 함께 서는 노선은 가장 가까운 곳 */
function touching(s: Station): Hit[] {
  const H = hostsOf(s.pts[0], app.map, 4);
  if (!s.join || !isHub(s)) return H;
  for (const id of s.join) {
    if (H.some((h) => h.q.line == id)) continue;
    const N = hostsOf(s.pts[0], { paths: app.map.paths.filter((q) => q.line == id) }, REACH);
    H.push(...N.filter((h) => h.d < N[0].d + 0.01));
  }
  return H;
}

/* 역이 둥근 모서리의 꼭짓점에 놓였는지 */
const atTurn = (h: Hit, p: Point | Vec) => h.v != null && gap(h.q.pts[h.v], p) < 1.2;

/* 역에 닿은 구간의 번호. 둥근 모서리의 꼭짓점이면 뾰족한 모서리처럼 양쪽 다 */
function legs(h: Hit, p: Point | Vec): number[] {
  const n = h.q.pts.length;
  return atTurn(h, p) ? [(h.v! - 1 + n) % n, h.v!] : [h.i];
}

/** 노선마다 색 점을 넣는 표시인지. 캡슐과 이음 고리가 그렇다. */
export const hasDots = (s: Station) => s.mk == "cap" || s.mk == "bar";

/* 점 하나로 된 환승 캡슐 */
const isHub = (s: Station) => hasDots(s) && s.pts.length == 1;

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
  for (const s of app.map.stations) {
    if (!isHub(s)) continue;
    if (!put(s) || !put(s.pts[0][0]) || !put(s.pts[0][1]) || !put(s.skip) || !put(s.ord) || !put(s.join))
      return null;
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
      for (const m of perDraw) m.clear();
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
      cells: new Map(),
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
  const hubs = app.map.stations.filter(isHub),
    side = sidesOf(pieces, own),
    groups = new Map<number, Seg[]>(),
    index = new Map(segs.map((s, i) => [s, i]));
  if (!side.size && !hubs.length) return lay;
  for (const p of side.keys()) root[find(index.get(p.B)!)] = find(index.get(p.A)!);
  segs.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) || []), s]));
  /* 나란한 노선 사이에 다른 노선의 칸을 끼운 역에서는 그만큼 통로를 벌린다 */
  const wedges = new Map<number, Wedge[]>();
  for (const s of hubs) {
    const by = new Map<number, Set<string>>(),
      here = new Set<string>(),
      H = touching(s).filter((h) => !s.skip?.includes(h.q.line!));
    for (const l of app.map.lines)
      for (const h of H) {
        if (h.q.line != l.id) continue;
        for (const x of own.get(h.q) ?? []) {
          if (!legs(h, s.pts[0]).includes(x.i)) continue;
          const g = find(index.get(x)!);
          here.add(l.id);
          if (!by.has(g)) by.set(g, new Set());
          by.get(g)!.add(l.id);
        }
      }
    const ord = s.ord?.filter((l) => here.has(l)) ?? [];
    for (const [g, on] of by) if (on.size > 1) wedges.set(g, [...(wedges.get(g) || []), { on, ord }]);
  }
  const offset = new Map<Seg, number>();
  for (const [g, S] of groups) {
    const P = [...side.keys()].filter((p) => find(index.get(p.A)!) == g);
    if (!P.length) continue;
    const c = arrange(S, P, side, wedges.get(g) || []);
    lay.corridors.push(c);
    for (const s of S) {
      offset.set(s, (c.off.get(s.q.line!) || 0) * (dot(s.u, c.u) > 0 ? 1 : -1));
      if (!lay.at.has(s.q)) lay.at.set(s.q, new Map());
      lay.at.get(s.q)!.set(s.i, c);
    }
  }
  /* 노선이 만나는 역마다 칸을 정하고, 칸에 맞게 노선을 옮긴다 */
  const ends = new Map<MapPath, Map<number, Vec>>(),
    fixed = new Set<number>(),
    /* 자리가 정해진 나란한 길 */
    still = new Set<number>(),
    run: Runs = {
      seg: (h) => own.get(h.q)?.find((s) => s.i == h.i),
      off: (s) => offset.get(s) || 0,
      len: (s) => groups.get(find(index.get(s)!))!.reduce((a, x) => a + x.len, 0),
      stuck: (s, loose) => {
        const g = find(index.get(s)!);
        return lay.at.get(s.q)?.has(s.i) ? !loose || still.has(g) : fixed.has(g);
      },
      pin: (s, o) => {
        const g = find(index.get(s)!),
          d = o - (offset.get(s) || 0),
          road = lay.at.get(s.q)?.has(s.i);
        fixed.add(g);
        if (road) still.add(g);
        /* 나란히 달리는 길이면 함께 통째로 옮긴다 */
        for (const x of groups.get(g)!)
          offset.set(x, (road ? offset.get(x) || 0 : 0) + (dot(x.u, s.u) > 0 ? 1 : -1) * (road ? d : o));
      },
      hold: (s) => void still.add(find(index.get(s)!)),
    };
  /* 다른 길에 묶인 노선을 끌어와야 하는 역부터 정해야, 그 길 위의 역들이 옮겨진 자리를 따른다 */
  const pulls = (s: Station) => {
    if (!s.ord && !s.join) return false;
    const n = new Map<Corridor, Set<string>>();
    for (const h of touching(s)) {
      for (const i of legs(h, s.pts[0])) {
        const c = lay.at.get(h.q)?.get(i);
        if (c) n.set(c, (n.get(c) || new Set()).add(h.q.line!));
      }
    }
    return [...n.values()].some((x) => x.size < 2);
  };
  const seated = new Set<number>();
  for (const s of [...hubs].sort((a, b) => Number(pulls(b)) - Number(pulls(a)))) {
    const c = seat(s, lay, run);
    if (!c) continue;
    lay.cells.set(s, c);
    for (const h of touching(s)) {
      for (const i of legs(h, s.pts[0])) {
        const x = run.seg({ ...h, i });
        if (x) seated.add(find(index.get(x)!));
      }
    }
    /* 여기서 끝나는 선은 제 칸에서 끝난다 */
    for (const { l, p, from } of c.list)
      for (const q of lay.paths)
        if (q.line == l.id && !q.closed)
          for (const i of [0, q.pts.length - 1])
            if (gap(q.pts[i], from) < 1.5) {
              if (!ends.has(q)) ends.set(q, new Map());
              ends.get(q)!.set(i, p);
            }
  }
  branch();
  for (const q of lay.paths) {
    let s = spread(q, own, offset);
    const e = ends.get(q);
    if (e && [...e].some(([i, p]) => gap(p, (s || q).pts[i]) > 0.05))
      s = { ...q, pts: (s || q).pts.map((v, i) => (e.has(i) ? [...e.get(i)!] : v)) };
    if (!s) continue;
    lay.shown.set(q, s);
    lay.orig.set(s, q);
  }
  lay.paths = lay.paths.map((q) => lay.shown.get(q) || q);
  return lay;

  /* 비켜 그린 노선에서 갈라져 나온 가지는, 방향을 지킨 채 보이는 바로 그 자리를 지나게 옮긴다 */
  function branch() {
    if (![...offset.values()].some((o) => Math.abs(o) > 0.05)) return;
    const kin = new Map<string, MapPath[]>();
    for (const q of lay.paths) kin.set(q.line!, [...(kin.get(q.line!) || []), q]);
    /* 가지에서 또 갈라진 가지도 있다 */
    for (let n = 0, more = true; more && n < 4; n++) {
      more = false;
      const seen = new Map<MapPath, MapPath>(),
        shownNow = (q: MapPath) => {
          if (!seen.has(q)) seen.set(q, spread(q, own, offset) || q);
          return seen.get(q)!;
        };
      for (const q of lay.paths) {
        if (q.closed) continue;
        for (const i of [0, q.pts.length - 1]) {
          const v = q.pts[i],
            s = own.get(q)!.find((x) => (i ? x.j : x.i) == i);
          if (!s || ends.get(q)?.has(i) || lay.at.get(q)?.has(s.i)) continue;
          const g = find(index.get(s)!);
          let t: Vec | null = null;
          for (const o of kin.get(q.line!)!) {
            if (o === q) continue;
            const h = hostsOf([v[0], v[1]], { paths: [o] }, 1.3)[0];
            if (!h || shownNow(o) === o) continue;
            /* 끝끼리 맞닿은 선은 한 길로 이어진 것이다 */
            if (!o.closed && [o.pts[0], o.pts.at(-1)!].some((e) => gap(e, v) < 1.2)) continue;
            const x = place(o, shownNow(o), v, h);
            if (gap(x, v) > 0.05) {
              t = x;
              break;
            }
          }
          /* 다른 노선에서 시작하면, 역이 없는 한 뻗어 나가는 쪽에 보이는 노선에서 나온다 */
          if (!t && !app.map.stations.some((x) => x.pts.some((p) => gap(p, v) < 4))) {
            const out: Vec = i ? [-s.u[0], -s.u[1]] : s.u;
            let most = 0.05;
            for (const h of hostsOf([v[0], v[1]], { paths: lay.paths }, 1.3)) {
              const o = h.q;
              if (o.line == q.line || shownNow(o) === o) continue;
              if (!o.closed && [o.pts[0], o.pts.at(-1)!].some((e) => gap(e, v) < 1.2)) continue;
              const x = place(o, shownNow(o), v, h),
                k = dot(sub(x, v), out);
              if (k > most) {
                most = k;
                t = x;
              }
            }
          }
          if (!t) continue;
          const d = dot(sub(t, v), right(s.u));
          if (seated.has(g) || fixed.has(g)) continue;
          /* 45°로 맞춘 가지는 통째로 옮겨 각도를 지키고, 아니면 끝만 옮긴다 */
          if (octal(s.u)) run.pin(s, d);
          if (!ends.has(q)) ends.set(q, new Map());
          ends.get(q)!.set(i, [round1(t[0]), round1(t[1])]);
          more = true;
        }
      }
    }
  }
}

const octal = ([x, y]: Vec) => Math.min(Math.abs(x), Math.abs(y), Math.abs(Math.abs(x) - Math.abs(y))) < 0.01;

/* 원래 선 q의 v가, 비켜 그린 선 s에서는 어디인지 */
function place(q: MapPath, s: MapPath, v: Point | Vec, h: Hit): Vec {
  const k = q.pts.findIndex((p) => gap(p, v) < 1.2);
  return k < 0 ? onCurve(s, [v[0], v[1]], h.i, h.j) : [s.pts[k][0], s.pts[k][1]];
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
interface Wedge {
  on: Set<string>;
  ord: string[];
}
/* 사람이 정한 순서에 나란한 노선들(mid, 길에 놓인 차례)을 맞춘다.
   순서를 정한 뒤에 생긴 노선은 함께 달리는 노선 바로 옆에 앉혀, 다른 노선이 그 틈에 끼지 않게 한다 */
function seated(ord: string[], mid: string[]): string[] {
  const known = mid.filter((l) => ord.includes(l)),
    out = ord.map((l) => (mid.includes(l) ? known.shift()! : l));
  mid.forEach((l, i) => {
    if (out.includes(l)) return;
    const first = out.findIndex((o) => mid.includes(o));
    out.splice(i ? out.indexOf(mid[i - 1]) + 1 : first < 0 ? out.length : first, 0, l);
  });
  return out;
}

function arrange(S: Seg[], pieces: Piece[], side: Map<Piece, number>, wedges: Wedge[]): Corridor {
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
  const ids: string[] = [],
    sort = () => {
      const rest = [...cover.keys()].sort((a, b) => cover.get(a)!.li - cover.get(b)!.li);
      ids.length = 0;
      while (rest.length) {
        const before = (id: string) => rest.filter((o) => rel.get(id)?.get(o)?.r == -1).length,
          next = rest.reduce((a, b) => (before(b) < before(a) ? b : a));
        ids.push(next);
        rest.splice(rest.indexOf(next), 1);
      }
    };
  sort();
  const slot = new Map<string, number>(),
    seats = () => {
      slot.clear();
      ids.forEach((id, i) => {
        const prev = ids.slice(0, i).filter((o) => rel.get(id)?.has(o));
        slot.set(id, prev.length ? Math.max(...prev.map((o) => slot.get(o)!)) + 1 : 0);
      });
      for (let i = ids.length - 1; i >= 0; i--) {
        const next = ids.slice(i + 1).filter((o) => rel.get(ids[i])?.has(o));
        if (next.length) slot.set(ids[i], Math.min(...next.map((o) => slot.get(o)!)) - 1);
      }
    };
  /* 한쪽에서 끝나는 노선과 다른 쪽에서 시작하는 노선은 한 줄을 나눠 쓸 수 있지만,
     둘 다 서는 환승역이 있으면 저마다 제 칸을 지나도록 줄을 따로 준다 */
  const split = () => {
    for (const { on, ord } of wedges) {
      const rank = (l: string) => (ord.includes(l) ? ord.indexOf(l) : 1e3 + cover.get(l)!.li),
        L = [...on].filter((l) => slot.has(l)).sort((a, b) => rank(a) - rank(b));
      for (const [i, a] of L.entries())
        for (const b of L.slice(i + 1))
          if (slot.get(a) == slot.get(b)) {
            put(a, b, 1, 0);
            put(b, a, -1, 0);
            /* 앞에 올 노선만 옮기면 다른 노선과의 앞뒤가 깨진다 */
            if (ids.indexOf(a) > ids.indexOf(b)) sort();
            return true;
          }
    }
    return false;
  };
  seats();
  for (let n = ids.length ** 2; n > 0 && split(); n--) seats();
  const wide: number[] = [];
  for (const [id, s] of slot) wide[s] = Math.max(wide[s] || 0, lineOf(id)?.w ?? 13);
  const pos: number[] = [],
    extra: number[] = [];
  for (const { on, ord } of wedges) {
    const mid = [...slot].filter(([l]) => on.has(l)).sort((a, b) => a[1] - b[1]),
      at = mid.map(([, i]) => i);
    let k = 0,
      e = 0;
    for (const l of seated(
      ord,
      mid.map(([l]) => l),
    ))
      if (on.has(l)) {
        if (k && e) extra[at[k]] = Math.max(extra[at[k]] || 0, e);
        k++;
        e = 0;
      } else if (k) e += (lineOf(l)?.w ?? 13) + GAP;
  }
  for (let i = 0; i < wide.length; i++)
    pos[i] = i ? pos[i - 1] + (wide[i - 1] || 0) / 2 + (wide[i] || 0) / 2 + GAP + (extra[i] || 0) : 0;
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
    rel: new Map(pieces.map((p) => [p, side.get(p)! * (dot(p.A.u, u) > 0 ? 1 : -1)])),
  };
}

interface Runs {
  seg(h: Hit): Seg | undefined;
  /** 구간이 오른쪽으로 비킨 만큼 */
  off(s: Seg): number;
  /** 그 구간이 속한 곧은 길 전체의 길이 */
  len(s: Seg): number;
  /** 이미 자리가 정해져 더 옮길 수 없는지 */
  stuck(s: Seg, loose: boolean): boolean;
  pin(s: Seg, o: number): void;
  /** 나란한 길을 지금 자리에 둔다 */
  hold(s: Seg): void;
}

/* 역에 칸을 놓는다. 노선이 오는 쪽 순서대로 한 줄로 놓고, 노선이 제 칸을 지나도록 옮긴다 */
function seat(s: Station, lay: Layout, run: Runs): Seats | null {
  const M: Vec = [s.pts[0][0], s.pts[0][1]],
    by = new Map<string, Hit[]>();
  for (const h of touching(s)) by.set(h.q.line!, [...(by.get(h.q.line!) || []), h]);
  const here = app.map.lines.flatMap((l) => {
      const H = by.get(l.id)?.filter((h, _, a) => h.d < a[0].d + 1);
      if (!H) return [];
      const beside = H[0].d > 4,
        /* 노선이 역에 닿는 곳 */
        foot: Vec = beside ? [H[0].x, H[0].y] : M,
        /* 둥근 모서리의 꼭짓점에 놓인 역은 뾰족한 모서리처럼 양쪽 구간을 다 맞춘다 */
        round = H.some((h) => h.v != null && !atTurn(h, M)),
        segs = [...new Set(H.flatMap((h) => legs(h, M).flatMap((i) => run.seg({ ...h, i }) ?? [])))],
        /* 여기서 뻗어 나가는 방향들 */
        rays = segs.flatMap((g): Vec[] => [
          ...(gap(g.b, foot) > 10 ? [g.u] : []),
          ...(gap(g.a, foot) > 10 ? [[-g.u[0], -g.u[1]] as Vec] : []),
        ]);
      return segs.length ? [{ l, segs, rays, round, foot, beside }] : [];
    }),
    on = here.filter((x) => !s.skip?.includes(x.l.id)),
    L = on.length ? on : here;
  if (L.length < 2) return null;

  /* 나란히 지나는 노선이 있으면 그 줄에, 없으면 노선들을 가장 바로 받는 쪽에 맞춘다 */
  const count = new Map<Corridor, number>();
  for (const x of L)
    for (const c of new Set(x.segs.flatMap((g) => lay.at.get(g.q)?.get(g.i) ?? [])))
      count.set(c, (count.get(c) || 0) + 1);
  const [road] = [...count].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])[0] || [];
  if (L.some((x) => x.round) && count.size) return null;
  const facing = (a: Vec) => L.reduce((t, x) => t + Math.abs(cross(x.segs[0].u, a)), 0),
    axis: Vec = road ? right(road.u) : facing([0, 1]) > facing([1, 0]) + 0.01 ? [0, 1] : [1, 0],
    lines = L.map((x) => {
      const slant = x.segs.filter((g) => Math.abs(cross(g.u, axis)) > 0.35);
      const main = !!road && x.segs.some((g) => lay.at.get(g.q)?.get(g.i) === road);
      return {
        ...x,
        slant,
        main,
        /* 순서를 정했거나 옆 노선을 붙인 역에서는 다른 길에 묶인 노선도 끌어온다 */
        stuck: x.round || main || slant.some((g) => run.stuck(g, !!(s.ord || s.join))),
        /* 줄의 어느 쪽에서 오는지 */
        from: x.beside
          ? Math.sign(dot(sub(x.foot, M), axis))
          : x.rays.length
            ? x.rays.reduce((t, u) => t + dot(u, axis), 0) / x.rays.length
            : 0,
        through: x.rays.length > 1,
      };
    }),
    /* 줄과 나란한 노선이 비켜나 있으면 줄도 그 위로 */
    flat = lines.find((x) => !x.slant.length && Math.abs(run.off(x.segs[0])) > 0.1),
    base = flat ? along(M, right(flat.segs[0].u), run.off(flat.segs[0])) : M;
  type Seat = (typeof lines)[number];
  /* 지금 이 노선이 줄을 가로지르는 자리 */
  const where = (x: Seat) => {
      /* 꺾이는 노선은 나란히 달리는 쪽 구간으로 잰다 */
      const g = x.slant.find((g) => road && lay.at.get(g.q)?.get(g.i) === road) ?? x.slant[0];
      if (!g) return 0;
      const p = x.round ? x.foot : along(x.foot, right(g.u), run.off(g)),
        c = intersect(base, axis, p, g.u);
      return c ? dot(sub(c, base), axis) : 0;
    },
    at = new Map<Seat, number>();
  const wide = Math.max(...L.map((x) => x.l.w)),
    z = hubScale(wide);
  /* 사람이 정한 순서가 있으면 그대로. 나중에 생긴 노선은 오는 쪽 끝에 */
  const chosen = (L: Seat[]) => {
    const rank = (x: Seat) => s.ord?.indexOf(x.l.id) ?? -1,
      late = L.filter((x) => rank(x) < 0);
    if (late.length == L.length) return L;
    return [
      ...late.filter((x) => x.from < -0.2),
      ...L.filter((x) => rank(x) >= 0).sort((a, b) => rank(a) - rank(b)),
      ...late.filter((x) => x.from >= -0.2),
    ];
  };
  let order: Seat[],
    step = 20 * z;
  if (road) {
    const mid = lines.filter((x) => x.main).sort((a, b) => where(a) - where(b)),
      rest = lines.filter((x) => !x.main).sort((a, b) => a.from - b.from);
    for (const x of mid) at.set(x, where(x));
    /* 나란한 노선끼리의 순서는 통로를 따르고, 사이에 낀 칸은 고르게 놓는다 */
    const own = s.ord?.filter((id) => lines.some((x) => x.l.id == id)) ?? [],
      ids = seated(
        own,
        mid.map((x) => x.l.id),
      ),
      late = rest.filter((x) => !own.includes(x.l.id));
    order = [
      ...late.filter((x) => x.from < -0.2),
      ...ids.map((id) => lines.find((x) => x.l.id == id)!),
      ...late.filter((x) => x.from >= -0.2),
    ];
    const fix = order.flatMap((x, i) => (x.main ? [i] : []));
    fix.slice(1).forEach((j, n) => {
      const i = fix[n],
        a = at.get(order[i])!,
        b = at.get(order[j])!;
      for (let t = i + 1; t < j; t++) at.set(order[t], a + ((b - a) * (t - i)) / (j - i));
      step = Math.min(n ? step : farthest(z, wide), (b - a) / (j - i));
    });
    if (step < 2) return null;
  } else {
    /* 줄의 같은 편에서 들어오는 방향끼리 견주어, 선이 덜 엇갈리는 쪽으로 */
    const up = right(axis),
      half = (u: Vec) => (Math.abs(dot(u, up)) < 0.1 ? 0 : Math.sign(dot(u, up))),
      after = (a: Seat, b: Seat) =>
        a.rays.reduce(
          (t, u) =>
            t +
            (half(u)
              ? b.rays.reduce((k, v) => {
                  const d = half(u) == half(v) ? dot(u, axis) - dot(v, axis) : 0;
                  return k + (Math.abs(d) > 0.05 ? Math.sign(d) : 0);
                }, 0)
              : Math.sign(dot(u, axis)) / 2),
          0,
        ),
      score = new Map(
        lines.map((x) => [
          x,
          /* 옆에 있던 노선은 있던 쪽 끝에 */
          (x.beside ? x.from * 100 : 0) +
            lines.reduce((t, y) => t + (x === y ? 0 : after(x, y) - after(y, x)), 0),
        ]),
      );
    /* 가로질러 지나가는 노선은 끝에 */
    order = chosen(
      [...lines].sort(
        (a, b) => score.get(a)! - score.get(b)! || Number(!a.slant.length) - Number(!b.slant.length),
      ),
    );
    /* 옮길 수 없는 노선, 지나가는 노선, 긴 노선 순으로 제자리에 둔다 */
    const keep = [...lines].sort(
      (a, b) =>
        Number(b.stuck) - Number(a.stuck) ||
        Number(a.beside) - Number(b.beside) ||
        Number(!!b.slant.length) - Number(!!a.slant.length) ||
        Number(b.through) - Number(a.through) ||
        run.len(b.segs[0]) - run.len(a.segs[0]),
    )[0];
    at.set(keep, where(keep));
  }
  const place = (x: Seat, near: number, dir: 1 | -1) => {
      const want = near + dir * step,
        now = where(x);
      /* 못 옮기는 노선은 겹치지만 않으면 지금 지나는 자리에 칸을 둔다 */
      at.set(
        x,
        x.stuck && x.slant.length && (now - near) * dir > step * 0.8 && Math.abs(now - near) < 60
          ? now
          : want,
      );
    },
    first = order.findIndex((x) => at.has(x)),
    last = first + at.size - 1;
  for (let i = first - 1; i >= 0; i--) place(order[i], at.get(order[i + 1])!, -1);
  for (let i = last + 1; i < order.length; i++) place(order[i], at.get(order[i - 1])!, 1);

  for (const x of lines) if (x.main) x.segs.forEach(run.hold);
  const list = order.map((x): Cell => {
    const t = at.get(x)!,
      p = along(base, axis, t);
    if (x.slant.length && !x.stuck) for (const g of x.slant) run.pin(g, dot(sub(p, x.foot), right(g.u)));
    else if (x.stuck && !x.round && !x.beside)
      /* 나란히 오다가 이 역에서 꺾여 나가는 노선은, 나가는 쪽도 제 칸에서 나가게 한다 */
      for (const g of x.segs) {
        const o = dot(sub(p, x.foot), right(g.u));
        if (!run.stuck(g, !!(s.ord || s.join)) && Math.abs(o - run.off(g)) > 0.05) run.pin(g, o);
      }
    /* 줄과 나란한 옆 노선은 줄까지 당겨 온다 */
    if (x.beside && !x.slant.length && !x.stuck && !x.segs.some((g) => run.stuck(g, true)))
      for (const g of x.segs) run.pin(g, dot(sub(base, x.foot), right(g.u)));
    /* 줄과 조금 어긋난 노선은 줄 대신 그 노선 위에 */
    const u = x.slant.length ? null : x.segs[0].u,
      k = u && dot(u, axis);
    const c = u && k ? along(base, u, t / k) : p;
    return { l: x.l, p: [round1(c[0]), round1(c[1])], r: dotRadius(step, z), from: x.foot };
  });
  return { road, main: lines.flatMap((x) => (x.main ? [x.l.id] : [])), list };
}

/* 구간마다 정해진 만큼 비킨 선. 비킬 것이 없으면 null */
function spread(q: MapPath, own: Map<MapPath, Seg[]>, offset: Map<Seg, number>): MapPath | null {
  const S = own.get(q)!,
    off = (s: Seg) => offset.get(s) || 0;
  let moved = false;
  /* 선의 끝이 같은 노선의 다른 선에 닿아 있으면 거기까지 이어 준다 */
  const join = (v: Point, s: Seg) => {
    const found: Seg[] = [];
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
            found.push(t);
        }
    /* 꺾인 모서리에 닿았으면, 비켜난 자리에서 정말로 만나는 쪽을 고른다 */
    const lane = (t: Seg) => along(v, right(t.u), off(t)),
      [a, b] = found,
      m = a && b && a.q === b.q && intersect(lane(a), a.u, lane(b), b.u);
    if (!m) return a;
    return (
      [a, b].find((t) => {
        const x = intersect(lane(t), t.u, lane(s), s.u),
          far = gap(t.a, v) > gap(t.b, v) ? t.a : t.b;
        return x && dot(sub(x, m), sub(far, v)) > -0.1;
      }) ?? a
    );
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

/** 화면에서 찾은 자리. d는 저장할 자리, o는 거기서 보이는 자리까지. */
export interface Seen {
  d: Vec;
  o: Vec;
  /** 보이는 자리까지의 거리 */
  far: number;
  /** 원래 선과, 그 위의 자리 */
  h: Hit;
  /** 화면에 보이는 선 */
  s: MapPath;
}

/** 화면의 점 가까이에 보이는 꼭짓점. sharp이면 둥근 모서리는 뺀다. */
export function seenVertex(p: Vec, tol: number, skip?: (q: MapPath, i: number) => boolean, sharp?: boolean) {
  const L = layout();
  let best: { far: number; d: Vec; o: Vec } | null = null;
  for (const s of L.paths) {
    const q = L.orig.get(s) || s;
    s.pts.forEach((v, i) => {
      const far = gap(v, p);
      if (far >= (best?.far ?? tol) || skip?.(q, i) || (sharp && v[2] && corner(q.pts, i, q.closed))) return;
      const d: Vec = [q.pts[i][0], q.pts[i][1]];
      best = { far, d, o: sub(v, d) };
    });
  }
  return best as { far: number; d: Vec; o: Vec } | null;
}

/** 화면의 점 가까이에 보이는 노선들, 가까운 것부터. */
export function seenLines(p: Vec, tol: number): Seen[] {
  const L = layout();
  return hostsOf(p, L, tol).map((h) => {
    const q = L.orig.get(h.q) || h.q,
      d = onCurve(q, [h.x, h.y], h.i, h.j);
    return { d, o: sub([h.x, h.y], d), far: h.d, h: { ...h, q }, s: h.q };
  });
}

/** 저장된 자리 d가 화면의 점 near 쪽에서는 얼마나 비켜 보이는지. */
export function driftAt(d: Vec, near: Vec): Vec {
  const L = layout(),
    P = hostsOf(d, app.map, 1).map((h) => place(h.q, L.shown.get(h.q) || h.q, d, h));
  return P.length
    ? sub(
        P.reduce((a, b) => (gap(b, near) < gap(a, near) ? b : a)),
        d,
      )
    : [0, 0];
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

/** 혼자 달리는 선의 끝인지. 이런 끝은 다른 선에 붙어 있을 때만 비켜 보인다. */
export function rooted(q: MapPath, i: number) {
  const n = q.pts.length - 1;
  return (
    !q.closed &&
    (!i || i == n) &&
    !layout()
      .at.get(q)
      ?.has(i ? n - 1 : 0)
  );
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
  /** 짓고 있는 구간에만 놓였는지 */
  wip: boolean;
  q: MapPath;
}
const parallel = (a: number, b: number) => Math.abs(Math.sin(a - b)) < 0.2;

function spotsAt(p: Point | Vec, skip: string[] = []): Spot[] {
  const by = new Map<string, Hit[]>();
  for (const h of hostsOf(p, app.map, 4)) by.set(h.q.line!, [...(by.get(h.q.line!) || []), h]);
  if (!by.size) return [];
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
          wip: H.every((h) => underWork(h.q)),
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
  /** 노선 하나만 나타내는 점이면 그 노선 */
  l?: Line;
  p: Vec;
  c: string[];
  r: number;
  /** 역의 몇째 점에서 나왔는지 */
  i: number;
}

/** 캡슐 안의 점과 그 색. 점 하나가 여러 노선 위에 있으면 노선마다 하나씩 나란히 놓는다. */
export const capDots = (s: Station) => once(dots, s, findDots);

/* 점들이 거의 한 줄이면 곧게 편다. 조금만 어긋나도 캡슐이 찌그러져 보인다. 일부러 꺾은 캡슐은 그대로 둔다 */
function straighten(D: Dot[]): Dot[] {
  const n = D.length;
  if (n < 2) return D;
  const r = Math.max(...D.map((d) => d.r)),
    a = D[0].p,
    b = D[n - 1].p,
    len = gap(a, b);
  if (len < r) return D;
  /* 가로·세로·대각선에서 조금 기운 것도 바로 세운다 */
  const t = Math.atan2(b[1] - a[1], b[0] - a[0]),
    q = (Math.round(t / (Math.PI / 4)) * Math.PI) / 4,
    place = (u: Vec) => {
      const c: Vec = [0, 1].map((k) => D.reduce((v, d) => v + d.p[k], 0) / n) as Vec,
        at = D.map((d) => (d.p[0] - c[0]) * u[0] + (d.p[1] - c[1]) * u[1]),
        step = (at[n - 1] - at[0]) / (n - 1),
        /* 간격도 거의 같으면 똑같이 맞춘다 */
        even = at.every((v, i) => Math.abs(v - at[0] - i * step) < r * 0.35);
      if (at.some((v, i) => i && v <= at[i - 1])) return null;
      const P = at.map((v, i) => along(c, u, even ? at[0] + i * step : v));
      return P.every((p, i) => gap(p, D[i].p) <= r * 0.45) ? P : null;
    },
    P =
      (Math.abs(t - q) < 0.14 && place([Math.cos(q), Math.sin(q)])) ||
      (n > 2 && place([(b[0] - a[0]) / len, (b[1] - a[1]) / len]));
  return P ? D.map((d, i) => ({ ...d, p: [round1(P[i][0]), round1(P[i][1])] })) : D;
}

function findDots(s: Station): Dot[] {
  const D = s.pts.length > 1 && s.mk == "cap" && !s.fk ? straighten(dotsOn(s)) : dotsOn(s);
  if (!isHub(s) || layout().cells.has(s)) return D;
  if (!s.join) return sitBy(D, s.ord);
  /* 칸을 맞출 수 없는 둥근 모서리에서는 옆 노선이 있는 데까지 캡슐을 늘인다 */
  for (const h of touching(s))
    if (h.d > 4 && !s.skip?.includes(h.q.line!) && D.every((d) => d.c[0] != lineOf(h.q.line)!.color)) {
      const n = hostsOf([h.x, h.y], { paths: [shownPath(h.q)] }, 1e4)[0];
      D.push({
        p: [round1(n.x), round1(n.y)],
        c: [lineOf(h.q.line)!.color],
        l: lineOf(h.q.line),
        r: D[0].r,
        i: 0,
      });
    }
  return sitBy(
    D.sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]),
    s.ord,
  );
}

/* 자리는 그대로 두고, 사람이 정한 순서대로 노선을 앉힌다. 나중에 생긴 노선은 제자리에 둔다 */
function sitBy(D: Dot[], ord?: string[]): Dot[] {
  const rank = (d: Dot) => (d.l && ord ? ord.indexOf(d.l.id) : -1),
    next = D.filter((d) => rank(d) >= 0).sort((a, b) => rank(a) - rank(b));
  return D.map((d) => {
    const x = rank(d) < 0 ? d : next.shift()!;
    return { ...d, c: x.c, l: x.l };
  });
}

/* 한 노선이 역의 여러 점을 지나면 한 점에만 남긴다. 다른 노선이 적은 점이 먼저다 */
function onceEach(on: Spot[][]): Spot[][] {
  if (on.length < 2) return on;
  const r = on.map((S) => [...S]);
  for (const l of new Set(on.flat().map((x) => x.l))) {
    const at = [...r.keys()].filter((i) => r[i].some((x) => x.l == l)),
      keep = at.reduce((a, b) => (r[b].length < r[a].length ? b : a), at[0]);
    /* 그 노선뿐인 점은 비우지 않는다 */
    for (const i of at) if (i != keep && r[i].length > 1) r[i] = r[i].filter((x) => x.l != l);
  }
  return r;
}

function dotsOn(s: Station): Dot[] {
  const on = onceEach(s.pts.map((p) => spotsAt(p, s.skip))),
    W = on.flat().map((x) => x.l.w),
    wide = W.length ? Math.max(...W) : 13,
    z = hubScale(wide);
  return s.pts.flatMap((v, i): Dot[] => {
    const p: Vec = [v[0], v[1]],
      S = on[i],
      one = (x: Spot, at = x.p, r = 9 * z): Dot => ({ p: at, c: [x.l.color], l: x.l, r, i });
    const seats = s.pts.length == 1 && layout().cells.get(s);
    if (seats) return seats.list.map(({ l, p, r }) => ({ p, c: [l.color], l, r, i }));
    if (S.length < 2) return S.length ? [one(S[0])] : [{ p, c: [], r: 9 * z, i }];
    const main = sideBySide(S);
    if (main) {
      const { on, n } = main,
        d = Math.min(...on.slice(1).map((x, k) => gap(x.p, on[k].p)), farthest(z, wide)),
        r = dotRadius(d, z),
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
    if (s.pts.length > 1) {
      /* 점이 여럿인 역: 고리는 대롱과 엇갈리게 옆으로, 캡슐은 자리가 있으면 이웃한 점 쪽으로 늘어놓는다 */
      const o = s.pts[i ? i - 1 : 1],
        far = gap(o, c),
        u: Vec = far > 1 ? [(o[0] - c[0]) / far, (o[1] - c[1]) / far] : [1, 0],
        n = Math.abs(u[1]) < 0.01 || u[1] > 0 ? right(u).map((v) => -v) : right(u),
        step = 20 * z;
      if (s.mk == "bar")
        return S.map((x, k) => {
          const [a, b] = along(c, n as Vec, (k - (S.length - 1) / 2) * step);
          return one(x, [round1(a), round1(b)]);
        });
      if (far / 2 >= step * (S.length - 0.5)) {
        const L = S.map((x, k) => {
          const [a, b] = along(c, u, k * step);
          return one(x, [round1(a), round1(b)]);
        });
        return i ? L.reverse() : L;
      }
      return [{ p: c, c: S.map((x) => x.l.color), r: 9 * z, i }];
    }
    return S.map((x, k) => one(x, [c[0] + (k - (S.length - 1) / 2) * 20 * z, c[1]]));
  });
}

interface Mark {
  p: Vec;
  /** 그 점이 놓인 노선. 여럿이 만나면 가장 굵은 것, 빈 곳이면 없음 */
  l?: Line;
  /** 짓고 있는 구간에만 놓였는지 */
  wip?: boolean;
}

/** 작은 점이나 고리를 이루는 점들과, 저마다 놓인 노선. */
export const marksOf = (s: Station) => once(marks, s, findMarks);

function findMarks(s: Station): Mark[] {
  return s.pts.flatMap((v): Mark[] => {
    const S = spotsAt(v, s.skip),
      top = [...S].sort((a, b) => Number(a.wip) - Number(b.wip) || b.l.w - a.l.w)[0];
    return (
      sideBySide(S)?.on.map((x) => ({ p: x.p, l: x.l, wip: x.wip })) ?? [
        {
          p: layout().shown.size ? meeting(S, [v[0], v[1]]) : [v[0], v[1]],
          l: top?.l,
          wip: top?.wip,
        },
      ]
    );
  });
}

/** 역 표시를 이루는 점들. */
export const markerPts = (s: Station): Vec[] => (hasDots(s) ? capDots(s) : marksOf(s)).map((m) => m.p);

/** 서지 않는데 역 표시의 두 점 사이로 지나가는 노선들. u는 지나가는 방향. */
export function passing(s: Station): { l: Line; wip: boolean; p: Vec; u: Vec }[] {
  const skip = s.skip;
  if (!skip?.length || s.mk == "dot") return [];
  const P: { p: Vec; i?: number }[] = hasDots(s) ? capDots(s) : marksOf(s);
  if (P.length < 2) return [];
  return s.pts.flatMap(spotsBy).filter((x, i, A) => A.findIndex((y) => y.l == x.l && gap(y.p, x.p) < 1) == i);
  function spotsBy(v: Point) {
    return spotsAt(v).flatMap((x) => {
      if (!skip!.includes(x.l.id)) return [];
      for (let k = 1; k < P.length; k++) {
        const a = P[k - 1],
          b = P[k],
          d = gap(a.p, b.p);
        /* 떨어진 두 고리를 잇는 대롱은 그대로 둔다 */
        if (d < 1 || (s.mk == "bar" && a.i != b.i)) continue;
        const n = sub(b.p, a.p),
          t = dot(sub(x.p, a.p), n) / d / d,
          u: Vec = [-n[1] / d, n[0] / d];
        if (t * d < 4 || (1 - t) * d < 4) continue;
        if (Math.abs(cross(sub(x.p, a.p), n)) / d > 6) continue;
        if (!x.ang.some((g) => Math.abs(Math.cos(g) * u[0] + Math.sin(g) * u[1]) > 0.8)) continue;
        return [{ l: x.l, wip: x.wip, p: along(a.p, n, t), u }];
      }
      return [];
    });
  }
}

/** 갈래로 잇는 캡슐에서, 가까운 점끼리 이어 모두를 묶는 짝들. */
export function armsOf(P: Vec[]): [number, number][] {
  const r: [number, number][] = [],
    left = new Set(P.keys());
  left.delete(0);
  while (left.size) {
    let best: { a: number; b: number; d: number } | null = null;
    for (const b of left)
      for (let a = 0; a < P.length; a++) {
        const d = left.has(a) ? Infinity : gap(P[a], P[b]);
        if (!best || d < best.d - 0.01) best = { a, b, d };
      }
    r.push([best!.a, best!.b]);
    left.delete(best!.b);
  }
  return r;
}

/** 작은 점의 배율. 굵기 13인 선에서 1이고, 선이 얇으면 점도 작아진다. */
export const dotScale = (l?: Line) => (l ? l.w / 13 : 1);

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
    H = [...touching(s), ...s.pts.slice(1).flatMap((p) => hostsOf(p, app.map, 4))],
    C = new Set(H.flatMap((h) => at.get(h.q)?.get(h.i) ?? [])),
    ids = new Set(H.map((h) => h.q.line!));
  return ordersIn(C, () => ids);
}

/** 환승 캡슐에서 순서를 정할 수 있는 노선들. 왼쪽·위부터. */
export function cellsOf(s: Station): Line[] {
  if (!hasDots(s)) return [];
  /* 역에 보이는 점과 늘 같아야 한다 */
  if (isHub(s)) return capDots(s).flatMap((d) => d.l ?? []);
  /* 점을 하나씩 놓은 캡슐은 나란한 노선이 전부일 때만 순서를 바꿀 수 있다. 다른 점은 직접 끈다 */
  const L = ordersAt(s)[0]?.lines ?? [];
  return linesOf(s).every((l) => L.includes(l)) ? L : [];
}

/** 비스듬한 캡슐이라 cellsOf의 순서가 화면에서는 오른쪽부터인지. 옆으로 늘어놓은 칩은 이때 뒤집어야 점과 맞는다. */
export function mirrored(s: Station): boolean {
  const L = cellsOf(s),
    D = capDots(s),
    x = (l?: Line) => D.find((d) => d.l && d.l === l)?.p[0] ?? 0;
  return L.length > 1 && x(L[0]) > x(L.at(-1)) + 1;
}

/** 역의 칸을 ids 순서로 놓는다. 나란히 달리는 노선은 함께 달리는 길에서도 자리를 바꾼다. */
export function setOrder(s: Station, ids: string[]) {
  const was = cellsOf(s).map((l) => l.id),
    /* 칸을 맞출 수 없는 역에서는 이번에 자리가 바뀐 노선끼리만 길에서도 바꾼다 */
    loose = isHub(s) && !layout().cells.has(s),
    turned = (a: string, b: string) => !loose || was.indexOf(a) < was.indexOf(b);
  if (isHub(s)) s.ord = [...ids];
  /* 길이 바뀌면 역이 따르는 길도 달라질 수 있어 자리가 잡힐 때까지 되풀이한다 */
  for (let n = 0; n < 4; n++) {
    const c = layout().cells.get(s),
      o = c ? null : ordersAt(s)[0],
      road = c ? c.road : o && layout().corridors[o.c],
      on = c ? c.main : (o?.lines.map((l) => l.id) ?? []);
    if (!road) return;
    const all = road.lines.map((l) => l.id),
      L = all.filter((l) => on.includes(l) && ids.includes(l)),
      next = [...L];
    for (let k = 0; k + 1 < next.length;) {
      const [a, b] = [next[k], next[k + 1]];
      if (ids.indexOf(a) > ids.indexOf(b) && turned(a, b)) {
        next[k] = b;
        next[k + 1] = a;
        k = Math.max(0, k - 1);
      } else k++;
    }
    if (next.join() == L.join()) return;
    settle(
      road,
      all.map((l) => (L.includes(l) ? next[L.indexOf(l)] : l)),
    );
    if (loose) return;
  }
}

/* 통로의 노선들을 order 순서로 놓는다. 둘씩만 바꾸면 앞뒤 관계가 돌고 돌아 제자리로 오므로, 모든 짝을 함께 정한다 */
function settle(k: Corridor, order: string[]) {
  for (const p of k.pieces) {
    const want = order.indexOf(p.A.q.line!) < order.indexOf(p.B.q.line!) ? 1 : -1;
    if (k.rel.get(p) == want) continue;
    p.A.q.side = { ...p.A.q.side, [p.B.q.id]: want * (dot(p.A.u, k.u) > 0 ? 1 : -1) };
    if (p.B.q.side)
      p.B.q.side = Object.fromEntries(Object.entries(p.B.q.side).filter(([k]) => k != p.A.q.id));
  }
}

/** 역에 닿는 모든 노선. */
export function linesOf(s: Station): Line[] {
  const H = [...touching(s), ...s.pts.slice(1).flatMap((p) => hostsOf(p, app.map, 4))],
    on = new Set(H.map((h) => h.q.line));
  return app.map.lines.filter((l) => on.has(l.id));
}

/** 역 옆을 지나가서 함께 묶을 수 있는 노선. */
export function nearLines(s: Station): Line[] {
  if (!isHub(s)) return [];
  const on = linesOf(s),
    near = new Set(hostsOf(s.pts[0], app.map, REACH).map((h) => h.q.line));
  return app.map.lines.filter((l) => near.has(l.id) && !on.includes(l));
}

/** 통로에서 이웃한 두 노선의 자리를 바꾼다. */
export function swapLines(c: number, a: string, b: string) {
  const k = layout().corridors[c];
  if (!k) return;
  settle(
    k,
    k.lines.map(({ id }) => (id == a ? b : id == b ? a : id)),
  );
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

/** 역 표시 전체의 배율. 놓인 노선 가운데 가장 굵은 것을 따른다. */
export const scaleOf = (s: Station) => {
  const W = marksOf(s).flatMap((m) => m.l?.w ?? []);
  return W.length ? hubScale(Math.max(...W)) : 1;
};
