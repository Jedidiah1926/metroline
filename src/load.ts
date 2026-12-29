import type {
  Align,
  IconNote,
  LegendMark,
  LineStyle,
  LinkStyle,
  MapPath,
  Marker,
  MetroMap,
  PathKind,
  Point,
  Station,
  Vec,
} from "./types";
import { hostsOf, onCurve, project, segsOf } from "./geometry";
import { SYMBOLS } from "./legend";
import { ICONS, LINE_STYLES, LOGO_SRC, SIGN_FORMS, isAuto, isBuiltin, signKind } from "./icons";
import { blank } from "./samples";
import { placeName } from "./text";
import { hexOr, numOr, point, round1, roundVec, uid } from "./util";

interface V1Station {
  id: string | number;
  name?: string;
  x: number;
  y: number;
  /** 이름 방향 */
  lp?: string;
  /** 역이 아니라 꺾이는 점 */
  wp?: boolean;
}
export interface V1Map {
  name?: string;
  stations: V1Station[];
  lines: {
    name?: string;
    color?: string;
    stops?: (string | number)[];
    loop?: boolean;
    flips?: Record<string, boolean>;
  }[];
  settings?: { octo?: boolean };
}
/** 두 역 사이의 곧은 조각. n은 법선, t는 그 방향의 구간, o는 나란히 벌린 만큼. */
interface V1Segment {
  p: Vec;
  q: Vec;
  li: number;
  o: Vec;
  n: Vec;
  t: Vec;
}

/* 이전 편집기(v1) 지도 변환: 45° 꺾임과 나란히 벌림을 실제 꼭짓점으로 굳힌다 */
export function fromV1(o: V1Map): MetroMap {
  const K = 2.6,
    st = new Map(o.stations.map((s) => [String(s.id), s])),
    octo = o.settings?.octo !== false,
    segs: V1Segment[] = [],
    per: V1Segment[][] = [],
    cnt: Record<string, number> = {};
  o.lines.forEach((l, li) => {
    const stops = (l.stops || []).map(String).filter((i) => st.has(i)),
      pr: [string, string][] = [],
      list: V1Segment[] = [];
    new Set(stops).forEach((i) => (cnt[i] = (cnt[i] || 0) + 1));
    for (let i = 1; i < stops.length; i++) pr.push([stops[i - 1], stops[i]]);
    if (l.loop && stops.length > 2) pr.push([stops[stops.length - 1], stops[0]]);
    for (const [a, b] of pr) {
      const sw = a > b,
        p = st.get(sw ? b : a)!,
        q = st.get(sw ? a : b)!,
        dx = q.x - p.x,
        dy = q.y - p.y,
        m = Math.min(Math.abs(dx), Math.abs(dy)),
        sx = Math.sign(dx) * m,
        sy = Math.sign(dy) * m;
      const pts: Vec[] = [
        [+p.x, +p.y],
        [+q.x, +q.y],
      ];
      if (octo && m > 0.5 && Math.abs(Math.abs(dx) - Math.abs(dy)) > 0.5)
        pts.splice(
          1,
          0,
          l.flips?.[sw ? b + "|" + a : a + "|" + b] ? [q.x - sx, q.y - sy] : [p.x + sx, p.y + sy],
        );
      if (sw) pts.reverse();
      for (let i = 1; i < pts.length; i++) {
        const s: V1Segment = { p: pts[i - 1], q: pts[i], li, o: [0, 0], n: [0, 0], t: [0, 0] };
        if (Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]) > 0.5) {
          list.push(s);
          segs.push(s);
        }
      }
    }
    per.push(list);
  });
  const gr: Record<string, V1Segment[]> = {};
  for (const s of segs) {
    let a = Math.round((Math.atan2(s.q[1] - s.p[1], s.q[0] - s.p[0]) * 180) / Math.PI);
    a = (a + 180) % 180;
    const r = (a * Math.PI) / 180,
      u = [Math.cos(r), Math.sin(r)];
    s.n = [-u[1], u[0]];
    const t = [s.p, s.q].map((p) => u[0] * p[0] + u[1] * p[1]);
    s.t = [Math.min(...t), Math.max(...t)];
    (gr[a + ":" + Math.round(s.n[0] * s.p[0] + s.n[1] * s.p[1])] ??= []).push(s);
  }
  for (const g of Object.values(gr))
    for (const s of g) {
      const set = new Set([s]);
      for (const x of set)
        for (const y of g) if (Math.min(x.t[1], y.t[1]) - Math.max(x.t[0], y.t[0]) > 1) set.add(y);
      const ls = [...new Set([...set].map((x) => x.li))].sort((a, b) => a - b);
      if (ls.length > 1) {
        const d = (ls.indexOf(s.li) - (ls.length - 1) / 2) * 6.5;
        s.o = [s.n[0] * d, s.n[1] * d];
      }
    }
  const M = blank();
  M.name = o.name || "이전 노선도";
  M.lines = o.lines.map((l) => ({
    id: uid(),
    ko: l.name || "노선",
    en: "",
    color: hexOr(l.color, "#6B747D"),
    w: 13,
    leg: true,
  }));
  const all: { x: number; y: number }[] = o.stations.length ? o.stations : [{ x: 0, y: 0 }],
    X = all.map((s) => +s.x),
    Y = all.map((s) => +s.y),
    ox = Math.min(...X) * K - 230,
    oy = Math.min(...Y) * K - 160,
    f = (p: Vec): Vec => [Math.round(p[0] * K - ox), Math.round(p[1] * K - oy)];
  M.w = Math.round(Math.max(...X) * K - ox + 230);
  M.h = Math.round(Math.max(...Y) * K - oy + 160);
  per.forEach((list, li) => {
    if (!list.length) return;
    const add = (p: Vec, o: Vec): Vec => [p[0] + o[0], p[1] + o[1]],
      r = [add(list[0].p, list[0].o)];
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i],
        A = add(a.p, a.o),
        B = add(b.p, b.o),
        d = [a.q[0] - a.p[0], a.q[1] - a.p[1]],
        e = [b.q[0] - b.p[0], b.q[1] - b.p[1]],
        c = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(c) < 1e-6) {
        const z = add(a.q, a.o);
        if (Math.hypot(z[0] - B[0], z[1] - B[1]) > 0.1 || d[0] * e[0] + d[1] * e[1] < 0) r.push(z, B);
      } else {
        const t = ((B[0] - A[0]) * e[1] - (B[1] - A[1]) * e[0]) / c;
        r.push([A[0] + d[0] * t, A[1] + d[1] * t]);
      }
    }
    const z = list[list.length - 1];
    r.push(add(z.q, z.o));
    M.paths.push({ id: uid(), k: "line", line: M.lines[li].id, pts: r.map(f), closed: false });
  });
  M.stations = o.stations
    .filter((s) => !s.wp)
    .map((s): Station => {
      return {
        id: uid(),
        pts: [f([+s.x, +s.y])],
        mk: cnt[s.id] > 1 ? "ring" : "dot",
        ko: s.name || "",
        en: "",
        koSub: "",
        enSub: "",
        note: "",
        size: cnt[s.id] > 1 ? 28 : 24,
        al: "middle",
        dx: 0,
        dy: 0,
      };
    });
  M.stations.forEach((s, i) => {
    const src = o.stations.filter((s) => !s.wp)[i];
    if (s.mk == "dot") {
      const h = hostsOf(s.pts[0], M, 12)[0];
      if (h) s.pts[0] = [Math.round(h.x), Math.round(h.y)];
    }
    placeName(s, src.lp || "s");
  });
  M.legend = { on: true, x: 30, y: 30, w: 230, s: 0.62 };
  return M;
}

/** 파일이나 저장소에서 온, 아직 믿을 수 없는 값. */
type Raw = Record<string, any>;

/** 저장된 지도를 검사해 빠지거나 잘못된 값을 채운다. 노선도가 아니면 던진다. */
export function parseMap(raw: unknown): MetroMap {
  const o = raw as Raw | null;
  if (o && o.v !== 2 && Array.isArray(o.stations) && Array.isArray(o.lines)) return fromV1(o as V1Map);
  if (!o || !Array.isArray(o.paths) || !Array.isArray(o.lines) || !Array.isArray(o.stations))
    throw new Error("not a metro map");
  const pt = (p: any): Point => point(numOr(p?.[0], 0), numOr(p?.[1], 0), numOr(p?.[2], 0)),
    oneOf = <T extends string>(v: unknown, all: readonly T[], or: T) =>
      all.includes(v as T) ? (v as T) : or,
    al = (a: unknown) => oneOf<Align>(a, ["start", "middle", "end"], "start"),
    s = (v: unknown) => (v == null ? "" : String(v));
  const sides = (v: unknown): Pick<MapPath, "side"> => {
    const L = Object.entries((v as Record<string, unknown>) || {}).filter(([, x]) => x === 1 || x === -1);
    return L.length ? { side: Object.fromEntries(L) as Record<string, number> } : {};
  };
  const M: MetroMap = {
    ...blank(),
    name: s(o.name) || "노선도",
    w: Math.min(8000, Math.max(200, numOr(o.w, 1600))),
    h: Math.min(8000, Math.max(200, numOr(o.h, 1200))),
    bg: hexOr(o.bg, "#FFFFFF"),
    ...(o.halo ? { halo: true } : {}),
    ...(o.wipc ? { wipc: true } : {}),
    ...(numOr(o.nw, 0) > 0 ? { nw: Math.min(900, Math.max(100, numOr(o.nw, 700))) } : {}),
    ...(numOr(o.dz, 0) > 0 ? { dz: Math.min(120, Math.max(20, numOr(o.dz, 100))) } : {}),
  };
  M.logos = (Array.isArray(o.logos) ? o.logos : [])
    .filter(
      (l: Raw) =>
        /^u-\w+$/.test(l?.id) && typeof l.src == "string" && l.src.length < 400000 && LOGO_SRC.test(l.src),
    )
    .map((l: Raw) => ({
      id: l.id,
      name: s(l.name),
      src: l.src,
      ar: Math.min(8, Math.max(0.125, numOr(l.ar, 1))),
    }));
  const kind = (k: unknown): k is string =>
    typeof k == "string" && (isBuiltin(k) || M.logos.some((l) => l.id === k));
  M.lines = o.lines.map((l: Raw) => ({
    id: s(l.id) || uid(),
    ko: s(l.ko),
    en: s(l.en),
    color: hexOr(l.color, "#6B747D"),
    w: numOr(l.w, 13),
    sty: oneOf<LineStyle>(
      l.sty,
      LINE_STYLES.map((x) => x[0]),
      "solid",
    ),
    leg: l.leg !== false,
    ...(l.ring ? { ring: true } : {}),
    ...(l.wip ? { wip: true } : {}),
    ...(l.sign ? { sign: s(l.sign).slice(0, 12) } : {}),
    ...(SIGN_FORMS.some(([k]) => k === l.sf) && l.sf != "disc" ? { sf: l.sf } : {}),
    ...(l.sc ? { sc: true } : {}),
    ...(numOr(l.iw, 0) > 0 ? { iw: Math.min(90, Math.max(10, numOr(l.iw, 62))) } : {}),
    ...(numOr(l.io, 0) > 0 ? { io: Math.min(100, Math.max(10, numOr(l.io, 50))) } : {}),
  }));
  const thru = (v: unknown, own: string): Pick<MapPath, "thru"> => {
    const L = (Array.isArray(v) ? v : []).filter(
      (k): k is string =>
        typeof k == "string" && k != own && (/^#[0-9a-f]{6}$/i.test(k) || M.lines.some((l) => l.id === k)),
    );
    return L.length ? { thru: [...new Set(L)].slice(0, 6) } : {};
  };
  M.paths = o.paths
    .filter(
      (p: Raw) =>
        ["line", "area", "river", "border"].includes(p.k) &&
        Array.isArray(p.pts) &&
        p.pts.length > 1 &&
        (p.k != "line" || M.lines.some((l) => l.id === p.line)),
    )
    .map((p: Raw): MapPath => ({
      id: s(p.id) || uid(),
      k: p.k as PathKind,
      line: p.line,
      name: s(p.name),
      color: hexOr(p.color, "#FFFFFF"),
      w: numOr(p.w, 15),
      pts: p.pts.map(pt),
      closed: !!p.closed,
      ...(p.wip ? { wip: true } : {}),
      ...sides(p.side),
      ...(p.k == "line" ? thru(p.thru, p.line) : {}),
      ...(p.k == "area" && numOr(p.bw, 0) > 0
        ? { bw: Math.min(40, numOr(p.bw, 2)), ...(p.bd ? { bd: hexOr(p.bd, "#7DB4DC") } : {}) }
        : {}),
    }));
  const lineIds = (k: "skip" | "ord" | "join", v: unknown) => {
    const L = Array.isArray(v) ? v.filter((l) => M.lines.some((x) => x.id === l)) : [];
    return L.length ? { [k]: [...new Set(L)] as string[] } : {};
  };
  const transfers = (x: Raw): Pick<Station, "tr" | "td" | "tl"> => {
    const tr = (Array.isArray(x.tr) ? x.tr : [])
      .filter((t: Raw) => t && typeof t == "object")
      .slice(0, 12)
      .map((t: Raw) => ({
        t: s(t.t).slice(0, 20),
        c: hexOr(t.c, "#0052A4"),
        ...(t.h ? { h: true } : {}),
      }));
    const n = numOr(x.tl, 0);
    return tr.length
      ? {
          tr,
          td: oneOf(x.td, ["sw", "nw", "ne", "se", "w", "e", "s", "n"], "sw"),
          ...(n > 0 ? { tl: Math.min(200, Math.max(10, n)) } : {}),
        }
      : {};
  };
  M.stations = o.stations
    .filter((x: Raw) => x.pts?.length)
    .map((x: Raw) => ({
      id: s(x.id) || uid(),
      pts: x.pts.map(pt),
      mk: oneOf<Marker>(x.mk, ["dot", "ring", "cap", "bar"], "dot"),
      ko: s(x.ko),
      en: s(x.en),
      koSub: s(x.koSub),
      enSub: s(x.enSub),
      note: s(x.note),
      size: numOr(x.size, 23),
      al: al(x.al),
      dx: numOr(x.dx, 0),
      dy: numOr(x.dy, 0),
      bold: !!x.bold,
      ...(numOr(x.rot, 0) ? { rot: Math.min(90, Math.max(-90, numOr(x.rot, 0))) } : {}),
      ic: Array.isArray(x.ic) ? [...new Set(x.ic)].filter(kind) : [],
      ...(x.fk ? { fk: true } : {}),
      ...lineIds("skip", x.skip),
      ...lineIds("ord", x.ord),
      ...lineIds("join", x.join),
      ...transfers(x),
    }));
  M.arrows = (o.arrows || []).map((a: Raw) => ({
    id: s(a.id) || uid(),
    x: numOr(a.x, 0),
    y: numOr(a.y, 0),
    rev: !!a.rev,
  }));
  M.icons = (o.icons || [])
    .filter((i: Raw) => kind(i?.kind) || M.lines.some((l) => signKind(l) === i?.kind))
    .map((i: Raw) => ({
      id: s(i.id) || uid(),
      kind: i.kind,
      x: numOr(i.x, 0),
      y: numOr(i.y, 0),
      size: numOr(i.size, 44),
      color: hexOr(i.color, isBuiltin(i.kind) ? ICONS[i.kind][1] : "#FFFFFF"),
    }));
  M.labels = (o.labels || []).map((t: Raw) => ({
    id: s(t.id) || uid(),
    ko: s(t.ko),
    en: s(t.en),
    x: numOr(t.x, 0),
    y: numOr(t.y, 0),
    size: numOr(t.size, 23),
    color: hexOr(t.color, "#8C8C8C"),
    al: al(t.al),
    it: !!t.it,
    wt: numOr(t.wt, 400),
    ...(numOr(t.rot, 0) ? { rot: numOr(t.rot, 0) } : {}),
    ...(M.lines.some((l) => l.id === t.n) ? { n: t.n } : {}),
    ...(numOr(t.es, 0) > 0 ? { es: Math.min(150, Math.max(20, numOr(t.es, 100))) } : {}),
  }));
  const g = o.legend || {};
  M.legend = {
    on: g.on !== false,
    x: numOr(g.x, 40),
    y: numOr(g.y, 40),
    w: numOr(g.w, 400),
    s: numOr(g.s, 1),
    ...(numOr(g.cols, 1) > 1 ? { cols: Math.min(8, Math.round(numOr(g.cols, 1))) } : {}),
    ...(g.row ? { row: true } : {}),
    ...(numOr(g.h, 0) > 0 ? { h: numOr(g.h, 0) } : {}),
    ...(g.bg ? { bg: g.bg == "none" ? "none" : hexOr(g.bg, "#FFFFFF") } : {}),
    ...(g.bd ? { bd: hexOr(g.bd, "#000000") } : {}),
    ...(numOr(g.r, 0) > 0 ? { r: Math.min(200, numOr(g.r, 0)) } : {}),
    ...(g.bw != null ? { bw: Math.min(40, Math.max(0, numOr(g.bw, 8))) } : {}),
  };
  const st = (id: unknown) => (M.stations.some((x) => x.id === id) ? (id as string) : undefined);
  M.express = (Array.isArray(o.express) ? o.express : [])
    .filter((e: Raw) => M.paths.some((p) => p.k == "line" && p.id === e?.path))
    .map((e: Raw) => ({
      id: s(e.id) || uid(),
      path: e.path,
      ko: s(e.ko),
      en: s(e.en),
      color: hexOr(e.color, "#E60012"),
      w: Math.min(20, Math.max(0.5, numOr(e.w, 3))),
      off: Math.min(200, Math.max(-200, numOr(e.off, 26) || 26)),
      ...(st(e.a) ? { a: st(e.a) } : {}),
      ...(st(e.b) ? { b: st(e.b) } : {}),
      stops: [...new Set<string>((Array.isArray(e.stops) ? e.stops : []).filter(st))],
    }));
  const joined = new Set<string>();
  M.links = (Array.isArray(o.links) ? o.links : [])
    .filter((l: Raw) => {
      if (!st(l?.a) || !st(l?.b) || l.a === l.b) return false;
      const k = [l.a, l.b].sort().join();
      return !joined.has(k) && joined.add(k);
    })
    .map((l: Raw) => ({
      id: s(l.id) || uid(),
      a: l.a,
      b: l.b,
      k: oneOf<LinkStyle>(l.k, ["bar", "open", "solid", "dot", "dash", "tick"], "dot"),
      color: hexOr(l.color, "#3A3F45"),
      ...(numOr(l.w, 0) > 0 ? { w: Math.min(60, Math.max(1, numOr(l.w, 5))) } : {}),
      ...((l.k == "bar" || l.k == "open") && numOr(l.e, 0) > 0
        ? { e: Math.min(20, Math.max(0.5, numOr(l.e, 2.6))) }
        : {}),
    }));
  const add = (Array.isArray(g.add) ? g.add : [])
    .filter((x: Raw) => /^x-\w+$/.test(x?.id))
    .map((x: Raw) => ({
      id: x.id,
      sym: SYMBOLS.some(([k]) => k === x.sym) || kind(x.sym) ? x.sym : "",
      color: hexOr(x.color, "#6B747D"),
    }));
  if (add.length) M.legend.add = add;
  /* 범례 항목을 가리키는 이름 */
  const item = (k: unknown) =>
    kind(k) ||
    isAuto(String(k)) ||
    add.some((x: LegendMark) => x.id === k) ||
    M.express.some((e) => "e-" + e.id === k) ||
    M.lines.some((l) => "l-" + l.id === k);
  if (Array.isArray(g.ord)) M.legend.ord = [...new Set<string>(g.ord.filter(item))];
  if (g.at && typeof g.at == "object")
    M.legend.at = Object.fromEntries(
      Object.entries(g.at as Record<string, any>)
        .filter(([k, v]) => item(k) && Array.isArray(v))
        .map(([k, v]): [string, Vec] => [k, [numOr(v[0], 0), numOr(v[1], 0)]]),
    );
  const notes = Object.entries((g.ic as Record<string, Raw>) || {}).filter(([k, n]) => item(k) && n);
  if (notes.length)
    M.legend.ic = Object.fromEntries(
      notes.map(([k, n]): [string, IconNote] => [
        k,
        {
          ...(n.ko != null ? { ko: s(n.ko) } : {}),
          ...(n.en != null ? { en: s(n.en) } : {}),
          ...(n.off ? { off: true } : {}),
          ...(numOr(n.z, 1) != 1 ? { z: Math.min(4, Math.max(0.3, numOr(n.z, 1))) } : {}),
          ...(n.c ? { c: hexOr(n.c, "#000000") } : {}),
        },
      ]),
    );
  return heal(M);
}

/* 예전에 꺾은선에 붙여 저장한 역과 화살표를 곡선 위로 옮긴다 */
function heal(m: MetroMap) {
  const fix = (p: Vec): Vec | null => {
    const h = hostsOf(p, m, 2.5)[0];
    if (h) return h.v != null && h.d > 0.3 ? [round1(h.x), round1(h.y)] : null;
    for (const q of m.paths)
      if (q.k == "line")
        for (const [i, j] of segsOf(q))
          if (project(p, q.pts[i], q.pts[j]).d <= 2.5) return roundVec(onCurve(q, p, i, j));
    return null;
  };
  for (const s of m.stations) s.pts = s.pts.map((p) => fix([p[0], p[1]]) || p);
  for (const a of m.arrows) {
    const h = fix([a.x, a.y]);
    if (h) [a.x, a.y] = h;
  }
  return m;
}
