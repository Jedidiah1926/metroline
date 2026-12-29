import type {
  Box,
  ItemKind,
  Layer,
  Line,
  MapPath,
  Point,
  Slab,
  SnapPoint,
  Station,
  TextRun,
  Vec,
} from "./types";
import { seenAt } from "./snap";
import { unevenOf } from "./align";
import { crookedOf } from "./straight";
import { $ } from "./dom";
import {
  armsOf,
  arrowSpot,
  capDots,
  cellsOf,
  mirrored,
  passing,
  dotScale,
  linesOf,
  markerPts,
  marksOf,
  scaleOf,
  shownPath,
  shownPaths,
  steady,
} from "./bundle";
import { expressSvg, stopSize, trackData, trackOf } from "./express";
import { linesAt } from "./stations";
import { BAR, jointData, jointGrip, jointOf, linkOver, linkUnder } from "./links";
import { haloSvg } from "./thru";
import { slashSvg, slashesOf } from "./transfer";
import { itemOf, legend } from "./legend";
import { hostsOf, pathData, segsOf } from "./geometry";
import { iconSvg, lineSvg, signKind, signLine, signText, wipColor, wipSvg } from "./icons";
import { lineSvgs } from "./pattern";
import { app, getItem, lineOf, locked, options, visible } from "./state";
import {
  iconBox,
  labelSign,
  labelSignText,
  labelSlab,
  labelText,
  markerBox,
  nameSlab,
  stationBox,
  stationIcons,
  stationText,
  turnOf,
} from "./text";
import { FONT, esc, mix, round1, round2 } from "./util";

export const textSvg = (T: TextRun[]) =>
  T.map(
    (t) =>
      `<text x="${round1(t.x)}" y="${round1(t.y)}" font-size="${round1(t.s)}" font-weight="${t.w}" fill="${t.c}"${t.o ? ` stroke="${t.o}" stroke-width="${round1(t.s * 0.22)}" stroke-linejoin="round" paint-order="stroke"` : ""} text-anchor="${t.a || "start"}"${turnOf(t.rot)}${t.i ? ' font-style="italic"' : ""} letter-spacing="${round1(-t.s * 0.02 * 10) / 10}">${esc(t.t)}</text>`,
  ).join("");

/* 색이 둘 이상이면 부채꼴로 나눈다 */
function dotSvg([x, y]: Vec, c: string[], r: number) {
  if (c.length < 2) return `<circle cx="${x}" cy="${y}" r="${r}" fill="${c[0] || "#000"}"/>`;
  const at = (i: number) => {
    const a = (i / c.length) * 2 * Math.PI - Math.PI / 2;
    return `${round1(x + r * Math.cos(a))} ${round1(y + r * Math.sin(a))}`;
  };
  return c
    .map((k, i) => `<path d="M${x} ${y}L${at(i)}A${r} ${r} 0 0 1 ${at(i + 1)}Z" fill="${k}"/>`)
    .join("");
}

/** 테두리 색을 정하지 않은 땅과 물의 테두리. 바탕보다 조금 진하게 */
export const shoreOf = (c = "#FFFFFF") => mix(c, "#1F5F86", 0.35);

const markerPath = (s: Station) => {
  const P = markerPts(s);
  if (s.fk && s.mk == "cap" && P.length > 2)
    return armsOf(P)
      .map((k) => pathData(k.map((i) => P[i])))
      .join("");
  return P.length > 1 ? pathData(P) : `M${P[0][0]} ${P[0][1]}h.01`;
};

/* 갈래 사이의 오목한 곳을 둥글게 메운다. h는 갈래 굵기의 절반, more는 바깥 테두리에서 안으로 들어온 만큼 */
function webs(P: Vec[], h: number, more: number, z: number, fill: string) {
  const A = armsOf(P);
  return P.map((p, i) => {
    const U = A.flatMap(([a, b]) => (a == i ? [b] : b == i ? [a] : []))
      .map((j) => {
        const len = Math.hypot(P[j][0] - p[0], P[j][1] - p[1]) || 1;
        return { len, t: Math.atan2(P[j][1] - p[1], P[j][0] - p[0]) };
      })
      .sort((a, b) => a.t - b.t);
    if (U.length < 2) return "";
    return U.map((a, k) => {
      const b = U[(k + 1) % U.length],
        open = (b.t - a.t + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI,
        half = open / 2;
      if (open > 2.8 || open < 0.4) return "";
      const reach = Math.min(a.len, b.len) * Math.tan(half) - h,
        r = Math.min(7 * z, reach);
      if (r < 0.5) return "";
      const at = (t: number, side: number): string => {
          const d = (h + r) / Math.tan(half);
          return `${round2(p[0] + Math.cos(t) * d - Math.sin(t) * side * (h - more))} ${round2(p[1] + Math.sin(t) * d + Math.cos(t) * side * (h - more))}`;
        },
        /* 모서리보다 조금 안쪽에서 시작해 틈이 남지 않게 */
        m = a.t + half,
        c = ((h - more) / Math.sin(half)) * 0.8;
      return `<path d="M${round2(p[0] + Math.cos(m) * c)} ${round2(p[1] + Math.sin(m) * c)}L${at(a.t, 1)}A${round2(r + more)} ${round2(r + more)} 0 0 0 ${at(b.t, -1)}Z" fill="${fill}"/>`;
    }).join("");
  }).join("");
}

/* 작은 점은 선 굵기에 맞춘다. 실선 위에서는 흰 점만, 점선·철도 무늬나 빈 곳에서는 테두리를 둘러 보이게 한다 */
const smallDots = (s: Station) =>
  marksOf(s)
    .map(({ p, l, wip }) => {
      if (l && (wip || l.ring || l.sty == "twin")) {
        /* 노선 색 고리. 가는 선 위에서도 선보다 조금 크게 */
        const R = wip ? Math.max(3.4, l.w * 0.42) : Math.max(l.w * 0.68, l.w * 0.5 + 2.4),
          b = Math.max(1.4, l.w * (wip ? 0.14 : 0.19));
        return `<circle cx="${p[0]}" cy="${p[1]}" r="${round2(R - b / 2)}" fill="#fff" stroke="${wip ? wipColor(l.color) : l.color}" stroke-width="${round2(b)}"/>`;
      }
      const z = dotScale(l),
        edge =
          l && (!l.sty || l.sty == "solid" || l.sty == "pale")
            ? ""
            : ` stroke="${l?.color || "#000"}" stroke-width="${round2(2.5 * z)}"`;
      return `<circle cx="${p[0]}" cy="${p[1]}" r="${round2(5.2 * z)}" fill="#fff"${edge}/>`;
    })
    .join("");

/* 여럿을 조금씩 묶은 조각. 바뀐 조각만 다시 그리면 큰 지도에서도 끊기지 않는다 */
const pieces = <T>(L: T[], n: number, f: (x: T) => string): string[] => {
  const r: string[] = [];
  for (let i = 0; i < L.length; i += n)
    r.push(
      L.slice(i, i + n)
        .map(f)
        .join(""),
    );
  return r;
};

/** 지도 그림. 아래에 깔리는 조각부터. */
function mapPieces(): string[] {
  const all: string[] = [];
  let o = `<rect width="${app.map.w}" height="${app.map.h}" fill="${app.map.bg}"/>`;
  const on = (k: Layer) => visible[k] !== false;
  if (on("geo"))
    for (const p of app.map.paths) {
      if (p.k == "area")
        o += `<path d="${pathData(p.pts, true)}" fill="${p.color}"${p.bw ? ` stroke="${p.bd ?? shoreOf(p.color)}" stroke-width="${p.bw}" stroke-linejoin="round"` : ""}/>`;
      if (p.k == "river")
        o += `<path d="${pathData(p.pts, p.closed)}" fill="none" stroke="${p.color}" stroke-width="${p.w}" stroke-linejoin="round"/>`;
    }
  if (on("border"))
    for (const p of app.map.paths)
      if (p.k == "border")
        o += `<path d="${pathData(p.pts, p.closed)}" fill="none" stroke="${p.color}" stroke-width="${p.w}" stroke-dasharray="${p.w! * 4.4} ${p.w! * 2.4}"/>`;
  all.push(o);
  o = "";
  const own = (l: Line) => app.map.paths.filter((p) => p.k == "line" && p.line == l.id);
  if (on("line")) all.push(...pieces(app.map.lines, 1, (l) => haloSvg(l, own(l))));
  if (on("st")) all.push(app.map.stations.map(slashSvg).join(""));
  if (on("line")) all.push(...pieces(app.map.lines, 1, (l) => lineSvgs(l, own(l))));
  if (on("line")) all.push(app.map.express.map(expressSvg).join(""));
  if (on("arr"))
    for (const a of app.map.arrows) {
      const h = arrowSpot(a);
      let g = 0,
        w = 13,
        c = `fill="#fff"`;
      if (h) {
        g = (h.ang * 180) / Math.PI;
        w = h.l.w;
        if (h.l.sty && h.l.sty != "solid")
          c = `fill="${h.l.color}" stroke="#fff" stroke-width="3" paint-order="stroke"`;
      }
      if (a.rev) g += 180;
      const z = w / 13;
      o += `<path d="M${-4.5 * z} ${-4.6 * z}L${5.5 * z} 0L${-4.5 * z} ${4.6 * z}Z" ${c} transform="translate(${round1(h?.x ?? a.x)} ${round1(h?.y ?? a.y)}) rotate(${round1(g)})"/>`;
    }
  all.push(o);
  if (on("st"))
    all.push(
      app.map.links.map(linkUnder).join(""),
      ...pieces(app.map.stations, 12, stationSvg),
      app.map.links.map(linkOver).join(""),
    );
  if (on("ico")) all.push(...pieces(app.map.icons, 12, (i) => iconSvg(i.kind, i.x, i.y, i.size, i.color)));
  if (on("lab"))
    all.push(
      ...pieces(app.map.labels, 24, (l) => {
        const s = labelSign(l),
          g = s ? iconSvg(signKind(s.l), s.x, s.y, s.z) : "";
        return g && l.rot ? `<g${turnOf({ a: l.rot, x: l.x, y: l.y })}>${g}</g>` : g;
      }),
    );
  return all;
}

export const mapSvg = () => mapPieces().join("");

/* 이음 고리: 점마다 색 점이 든 고리를 그리고, 점이 여럿이면 가는 대롱으로 잇는다 */
function barSvg(s: Station, z: number) {
  const D = capDots(s),
    k = (app.map.dz ?? 100) / 100,
    G = s.pts.map((_, i) => D.filter((d) => d.i == i)).filter((g) => g.length),
    path = (P: Vec[], c: string, w: number) =>
      `<path d="${P.length > 1 ? pathData(P) : `M${P[0][0]} ${P[0][1]}h.01`}" fill="none" stroke="${c}" stroke-width="${round2(w * z)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    far = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    /* p에서 고리의 두 끝 점 사이로 가장 가까운 자리 */
    onto = (p: Vec, g: typeof D): Vec => {
      const a = g[0].p,
        b = g.at(-1)!.p,
        l = far(a, b) ** 2,
        t = l
          ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l))
          : 0;
      return [round1(a[0] + (b[0] - a[0]) * t), round1(a[1] + (b[1] - a[1]) * t)];
    },
    bars = G.slice(1).map((g, i) => {
      const L = [
        ...G[i].map((a): Vec[] => [a.p, onto(a.p, g)]),
        ...g.map((b): Vec[] => [onto(b.p, G[i]), b.p]),
      ];
      return L.reduce((a, b) => (far(b[0], b[1]) < far(a[0], a[1]) - 0.01 ? b : a));
    }),
    layer = (c: string, r: number, w: number) =>
      G.map((g) =>
        path(
          g.map((d) => d.p),
          c,
          r * 2,
        ),
      ).join("") + bars.map((b) => path(b, c, w)).join("");
  return (
    layer("#000", BAR.out, BAR.w) +
    layer("#fff", BAR.in, BAR.w - 2 * BAR.edge) +
    throughs(s, BAR.in * 2 * z) +
    G.flatMap((g) =>
      g.map((d) =>
        dotSvg(d.p, d.c, round2((g.length > 1 ? Math.min(d.r * 0.8, BAR.dot * z) : BAR.dot * z) * k)),
      ),
    ).join("")
  );
}

/* 서지 않는 노선은 역 표시 속으로 지나가는 모습을 보인다. h는 흰 속의 높이 */
const throughs = (s: Station, h: number) =>
  passing(s)
    .map(({ l, wip, p, u }) => {
      const at = (k: number) => `${round2(p[0] + u[0] * k)} ${round2(p[1] + u[1] * k)}`,
        d = `M${at(-h / 2)}L${at(h / 2)}`;
      return wip
        ? wipSvg(d, wipColor(l.color), l.w)
        : lineSvg(d, l.sty == "dash" ? { ...l, sty: "solid" } : l, l.w).replaceAll(
            ' stroke-linecap="round"',
            "",
          );
    })
    .join("");

function stationSvg(s: Station): string {
  let o = "";
  const z = scaleOf(s);
  if (s.mk == "cap") {
    const q = `fill="none" stroke-linecap="round" stroke-linejoin="round" d="${markerPath(s)}"`;
    const P = s.fk ? markerPts(s) : [],
      web = (more: number, c: string) => (P.length > 2 ? webs(P, 17.5 * z, more, z, c) : "");
    o +=
      `<path ${q} stroke="#000" stroke-width="${round2(35 * z)}"/>${web(0, "#000")}<path ${q} stroke="#fff" stroke-width="${round2(26 * z)}"/>${web(4.5 * z, "#fff")}${throughs(s, 26 * z)}` +
      capDots(s)
        .map((d) => dotSvg(d.p, d.c, round2((d.r * (app.map.dz ?? 100)) / 100)))
        .join("");
  } else if (s.mk == "bar") o += barSvg(s, z);
  else {
    const P = markerPts(s),
      q = `fill="none" stroke-linecap="round" d="${markerPath(s)}"`;
    if (s.mk == "dot") o += smallDots(s);
    else if (P.length > 1)
      o += `<path ${q} stroke="#000" stroke-width="${round2(26.5 * z)}"/><path ${q} stroke="#fff" stroke-width="${round2(17.5 * z)}"/>${throughs(s, 17.5 * z)}`;
    else
      o += `<circle cx="${P[0][0]}" cy="${P[0][1]}" r="${round2(11 * z)}" fill="#fff" stroke="#000" stroke-width="${round2(4.5 * z)}"/>`;
  }
  const I = stationIcons(s);
  if (I.length) {
    const rot = nameSlab(s)?.rot,
      from = app.logoSink?.length ?? 0,
      g = I.map((i) => iconSvg(i.k, i.x, i.y, i.z)).join("");
    /* 따로 그릴 로고도 이름과 함께 기울인다 */
    if (rot) for (const l of app.logoSink?.slice(from) ?? []) l.rot = rot;
    o += rot ? `<g${turnOf(rot)}>${g}</g>` : g;
  }
  return o;
}

export const allTexts = () => [
  ...(visible.lab === false ? [] : app.map.labels.flatMap((l) => [...labelText(l), ...labelSignText(l)])),
  ...(visible.st === false ? [] : app.map.stations.flatMap((s) => [...stationText(s), ...slashesOf(s).T])),
  ...(visible.ico === false
    ? []
    : app.map.icons.flatMap((i) => {
        const l = signLine(i.kind);
        return l ? signText(l, i.x, i.y, i.size) : [];
      })),
];

const shown = new WeakMap<Element, string[]>();

/* 조각마다 <g>를 하나씩 두고, 지난번과 달라진 조각만 바꾼다 */
function patch(el: Element, head: string, tail: string, P: string[]) {
  const was = shown.get(el),
    box = el.firstElementChild;
  shown.set(el, P);
  if (was?.length != P.length || box?.childElementCount != P.length) {
    el.innerHTML = head + P.map((p) => `<g>${p}</g>`).join("") + tail;
    return;
  }
  P.forEach((p, i) => {
    if (p !== was[i]) box.children[i].innerHTML = p;
  });
}

export const draw = () => steady(drawAll);

function drawAll() {
  const L = legend();
  patch($("#scene"), `<g font-family="${esc(FONT)}">`, "</g>", [
    ...mapPieces(),
    app.underlay
      ? `<image href="${app.underlay.src}" width="${app.map.w}" height="${app.map.h}" opacity="${app.underlay.o}" preserveAspectRatio="xMidYMid meet"/>`
      : "",
    ...pieces(allTexts(), 24, (t) => textSvg([t])),
    L ? L.o + textSvg(L.T) : "",
  ]);
  /* 끄는 동안에는 새로 누를 일이 없으니 놓을 때 한 번만 맞춘다 */
  if (!app.drag?.moved) drawHits(L);
  drawOverlay();
}

export function drawHits(L: ReturnType<typeof legend>) {
  const ok = (k: Layer) => visible[k] !== false && !locked[k];
  let o = "";
  const w = Math.max(16, 16 / app.view.k);
  const P = (k: Layer, f: (p: MapPath) => boolean) => {
    if (ok(k))
      for (const p of app.map.paths)
        if (f(p))
          o += `<path data-t="path" data-id="${esc(p.id)}" d="${pathData(shownPath(p).pts, p.closed)}" fill="${p.k == "area" ? "transparent" : "none"}" stroke="transparent" stroke-width="${Math.max(w, p.k == "river" ? p.w! : 0)}" pointer-events="${p.k == "area" ? "all" : "stroke"}"/>`;
  };
  P("geo", (p) => p.k == "area");
  P("geo", (p) => p.k == "river");
  P("border", (p) => p.k == "border");
  P("line", (p) => p.k == "line");
  if (ok("line"))
    for (const e of app.map.express) {
      const t = trackOf(e);
      if (t)
        o += `<path data-t="ex" data-id="${esc(e.id)}" d="${trackData(t.P)}" fill="none" stroke="transparent" stroke-width="${Math.max(stopSize(e) * 2 + 2, 12 / app.view.k)}" pointer-events="stroke"/>`;
    }
  const R = (t: ItemKind, id: string, b: Slab | null, x = "") => {
    if (b)
      o += `<rect data-t="${t}" data-id="${esc(id)}"${x}${turnOf(b.rot)} x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="transparent"/>`;
  };
  if (ok("st"))
    for (const l of app.map.links) {
      const j = jointOf(l);
      if (j)
        o += `<path data-t="lk" data-id="${esc(l.id)}" d="${jointData(j, l)}" stroke="transparent" stroke-width="${Math.max(jointGrip(j, l), 14 / app.view.k)}" pointer-events="stroke"/>`;
    }
  if (ok("lab")) for (const l of app.map.labels) R("lab", l.id, labelSlab(l));
  if (ok("st"))
    for (const s of app.map.stations) {
      R("st", s.id, nameSlab(s), ' data-txt="1"');
      R("st", s.id, slashesOf(s).box, ' data-tr="1"');
    }
  if (ok("ico")) for (const i of app.map.icons) R("ico", i.id, iconBox(i));
  if (ok("arr"))
    for (const a of app.map.arrows) {
      const h = arrowSpot(a) || a;
      o += `<circle data-t="arr" data-id="${esc(a.id)}" cx="${h.x}" cy="${h.y}" r="${Math.max(11, 11 / app.view.k)}" fill="transparent"/>`;
    }
  if (ok("st"))
    for (const s of app.map.stations)
      o += `<path data-t="st" data-id="${esc(s.id)}" d="${markerPath(s)}" fill="none" stroke="transparent" stroke-linecap="round" stroke-width="${Math.max((s.mk == "dot" ? 20 : 35) * scaleOf(s), 20, 22 / app.view.k)}" pointer-events="stroke"/>`;
  if (L && ok("leg")) R("leg", "leg", L);
  $("#hits").innerHTML = o;
  $("#hits").style.pointerEvents = app.tool == "sel" ? "" : "none";
}

/* 옆 노선과 어긋난 모서리마다, 갈라지는 사이에 맞추기 단추를 놓는다 */
const alignSvg = (q: MapPath, z: number) =>
  unevenOf(q)
    .map(({ i, a, b, u }) => {
      const x = (a[0] + b[0]) / 2 - u[0] * 44 * z,
        y = (a[1] + b[1]) / 2 - u[1] * 32 * z,
        /* 옆 모서리의 높이에서 이 노선까지 */
        t = (b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1];
      return `<path d="M${b[0]} ${b[1]}L${a[0] + u[0] * t} ${a[1] + u[1] * t}" stroke="var(--sel)" stroke-width="${2 * z}" stroke-dasharray="${4 * z}" pointer-events="none"/><g data-align="${i}" transform="translate(${x} ${y}) scale(${z})" style="cursor:pointer"><title>옆 노선과 꺾이는 높이 맞추기</title><rect x="-32" y="-16" width="64" height="32" rx="16" fill="var(--panel)" stroke="var(--sel)" stroke-width="2"/><text y="5" font-size="14" font-weight="700" text-anchor="middle" fill="var(--ink)">맞추기</text></g>`;
    })
    .join("");

/* 45°에서 조금 기운 구간 옆에 펴기 단추를 놓는다 */
function straightSvg(q: MapPath, v: MapPath, z: number) {
  if (!options.octo) return "";
  const n = v.pts.length,
    len = (i: number) => Math.hypot(v.pts[i][0] - v.pts[(i + 1) % n][0], v.pts[i][1] - v.pts[(i + 1) % n][1]),
    [i] = crookedOf(q).sort((a, b) => len(b) - len(a));
  if (i == null) return "";
  const a = v.pts[i],
    b = v.pts[(i + 1) % n],
    l = len(i) || 1,
    N = [(a[1] - b[1]) / l, (b[0] - a[0]) / l],
    r = (Math.abs(N[0]) * 68 + Math.abs(N[1]) * 36) * z,
    /* 다른 노선이 덜 가리는 쪽 */
    [p] = [1, -1]
      .map((s): Vec => [(a[0] + b[0]) / 2 + N[0] * r * s, (a[1] + b[1]) / 2 + N[1] * r * s])
      .sort((x, y) => hostsOf(x, shownPaths(), 40 * z).length - hostsOf(y, shownPaths(), 40 * z).length);
  return `<g data-align="-1" transform="translate(${p[0]} ${p[1]}) scale(${z})" style="cursor:pointer"><title>기운 구간을 45° 각도로 펴기</title><rect x="-48" y="-16" width="96" height="32" rx="16" fill="var(--panel)" stroke="var(--sel)" stroke-width="2"/><text y="5" font-size="14" font-weight="700" text-anchor="middle" fill="var(--ink)">45°로 펴기</text></g>`;
}

/** 순서 칩 사이의 간격. 화면 픽셀 */
export const CHIP = 34;

/** 고른 환승역의 순서 칩을 놓을 자리. 이름이 없는 쪽이다. 정할 순서가 없으면 null. */
export function chipsAt(s: Station) {
  const L = cellsOf(s),
    z = 1 / app.view.k;
  if (L.length < 2) return null;
  const k = markerBox(s),
    b = stationBox(s),
    up = k.t - 33 * z,
    name = b ? b.y + b.h / 2 : Infinity,
    y = name >= (k.t + k.b) / 2 - 1 && up - 20 * z > app.view.y ? up : k.b + 33 * z;
  const flip = mirrored(s),
    ids = L.map((l) => l.id);
  return { ids: flip ? ids.reverse() : ids, flip, x0: (k.l + k.r) / 2 - ((L.length - 1) / 2) * CHIP * z, y };
}

/* 역을 지나는 노선까지 함께 옮기는 손잡이. 이름과 순서 칩을 가리지 않는 쪽에 둔다 */
function haulSvg(s: Station, z: number) {
  const on = linesOf(s);
  if (app.tool != "sel" || !on.length || locked.line || app.drag?.t == "order") return "";
  const k = markerBox(s),
    x = (k.l + k.r) / 2,
    y = (k.t + k.b) / 2,
    b = stationBox(s),
    c = chipsAt(s),
    n = c ? c.ids.length - 1 : 0,
    busy: Box[] = [
      ...(b ? [b] : []),
      ...(c ? [{ x: c.x0 - 32 * z, y: c.y - 19 * z, w: (n * CHIP + 64) * z, h: 38 * z }] : []),
    ],
    r = 17 * z,
    spots: Vec[] = [
      [k.r + 28 * z, y],
      [k.l - 28 * z, y],
      [x, k.b + 28 * z],
      [x, k.t - 28 * z],
      [k.r + 24 * z, k.b + 24 * z],
      [k.l - 24 * z, k.b + 24 * z],
    ],
    [p] = [
      ...spots.filter(([x, y]) =>
        busy.every((b) => x + r < b.x || x - r > b.x + b.w || y + r < b.y || y - r > b.y + b.h),
      ),
      spots[2],
    ];
  return `<g data-haul="1" transform="translate(${p[0]} ${p[1]}) scale(${z})" style="cursor:move"><title>끌어서 지나는 노선과 함께 옮기기</title><circle r="22" fill="transparent"/><circle r="15" fill="var(--panel)" stroke="var(--sel)" stroke-width="2"/><path d="M0-9V9M-9 0H9M-3-6l3-3 3 3M-3 6l3 3 3-3M-6-3l-3 3 3 3M6-3l3 3-3 3" fill="none" stroke="var(--sel)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

/* 끌어서 순서를 바꾸는 색 칩들 */
function chipsSvg(s: Station, z: number) {
  const d = app.drag?.t == "order" ? app.drag : null,
    at = d || chipsAt(s);
  if (!at) return "";
  const ids = d ? d.now : at.ids,
    held = d?.moved ? d.ids[d.i] : null,
    end = (ids.length - 1) * CHIP,
    chip = (id: string, x: number) => {
      const l = lineOf(id);
      return `<circle data-chip="${ids.indexOf(id)}" cx="${x}" r="${id == held ? 14 : 12}" fill="${l?.color}" stroke="var(--panel)" stroke-width="2" style="cursor:grab"><title>${esc(l?.ko || "")} · 끌어서 순서 바꾸기</title></circle>`;
    };
  return `<g transform="translate(${at.x0} ${at.y}) scale(${z})"><rect x="-32" y="-19" width="${end + 64}" height="38" rx="19" fill="var(--panel)" stroke="var(--sel)" stroke-width="2"/><path d="M-20-4l-4 4 4 4M${end + 20}-4l4 4-4 4" fill="none" stroke="var(--ink2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>${ids
    .map((_, i) => {
      /* 칩 사이를 눌러도 가까운 색이 잡힌다 */
      const l = i ? -CHIP / 2 : -32,
        r = i < ids.length - 1 ? CHIP / 2 : 32;
      return `<rect data-near="${i}" x="${i * CHIP + l}" y="-19" width="${r - l}" height="38" fill="transparent" style="cursor:grab"/>`;
    })
    .join("")}${ids
    .map((id, i) => (id == held ? "" : chip(id, i * CHIP)))
    .join("")}${held ? chip(held, (d!.x - at.x0) / z) : ""}</g>`;
}

/* 범례의 크기를 바꾸는 손잡이 */
const gripsSvg = (b: Box, z: number) =>
  ["nw", "n", "ne", "w", "e", "sw", "s", "se"]
    .map((d) => {
      const x = d.includes("w") ? b.x - 5 * z : d.includes("e") ? b.x + b.w + 5 * z : b.x + b.w / 2,
        y = d[0] == "n" ? b.y - 5 * z : d[0] == "s" ? b.y + b.h + 5 * z : b.y + b.h / 2,
        r = (h: number, c: string) =>
          `<rect data-grip="${d}" x="${x - h * z}" y="${y - h * z}" width="${2 * h * z}" height="${2 * h * z}" ${c} style="cursor:${d}-resize"/>`;
      return (
        r(5, `rx="${2 * z}" fill="#fff" stroke="var(--sel)" stroke-width="${2 * z}"`) +
        r(10, `fill="transparent"`)
      );
    })
    .join("");

export function drawOverlay() {
  const z = 1 / app.view.k,
    C = "var(--sel)";
  let o = "";
  for (const s of app.sel) {
    const bx = (b: Slab | null, x = "") => {
      if (b)
        o += `<rect${x}${turnOf(b.rot)} x="${b.x - 5 * z}" y="${b.y - 5 * z}" width="${b.w + 10 * z}" height="${b.h + 10 * z}" fill="none" stroke="${C}" stroke-width="${1.5 * z}"/>`;
    };
    if (s.t == "leg") {
      const L = legend(),
        on = app.sel.length == 1 ? itemOf() : null,
        it = L?.cells.find((x) => x.k == on);
      bx(L);
      if (it)
        o += `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="${4 * z}" fill="#0b5cff14" stroke="${C}" stroke-width="${2 * z}" pointer-events="none"/>`;
      else if (L && app.sel.length == 1 && !locked.leg && app.drag?.t != "item") o += gripsSvg(L, z);
    }
    if (s.t == "lk") {
      const l = getItem(s),
        j = l && jointOf(l);
      if (j)
        o += `<path d="${jointData(j, l!)}" stroke="${C}" stroke-width="${2 * z}" pointer-events="none"/>${[j.p, j.q].map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="${5 * z}" fill="${C}" pointer-events="none"/>`).join("")}`;
    }
    if (s.t == "ex") {
      const e = getItem(s),
        t = e && trackOf(e);
      if (!e || !t) continue;
      o += `<path d="${trackData(t.P)}" fill="none" stroke="${C}" stroke-width="${2 * z}" pointer-events="none"/>`;
      if (app.sel.length > 1) continue;
      const r = Math.max(stopSize(e), 6 * z);
      for (const x of t.all) {
        const on = t.stops.has(x.s.id),
          end = x === t.a ? "a" : x === t.b ? "b" : null,
          at = `cx="${x.p[0]}" cy="${x.p[1]}"`;
        o +=
          `<circle ${at} r="${r}" fill="${on ? (end ? C : "#fff") : "var(--panel)"}" stroke="${on ? C : "var(--ink2)"}" stroke-width="${2 * z}"${on ? "" : ` stroke-dasharray="${2.5 * z}" opacity=".8"`}/>` +
          `<circle ${end ? `data-end="${end}"` : `data-stop="${esc(x.s.id)}"`} ${at} r="${Math.max(r + 2 * z, 11 * z)}" fill="transparent" style="cursor:${end ? "grab" : "pointer"}"><title>${esc(x.s.ko)} · ${end ? "끌어서 다니는 구간 바꾸기" : on ? "누르면 지나가요" : "누르면 서요"}</title></circle>`;
      }
    }
    if (s.t == "lab") {
      const v = getItem(s);
      if (v) bx(labelSlab(v));
    }
    if (s.t == "arr") {
      const v = getItem(s);
      const h = v && (arrowSpot(v) || v);
      if (h)
        o += `<circle cx="${h.x}" cy="${h.y}" r="${13}" fill="none" stroke="${C}" stroke-width="${2 * z}"/>`;
    }
    if (s.t == "ico") {
      const v = getItem(s);
      if (v) bx(iconBox(v));
    }
    if (s.t == "st") {
      const v = getItem(s);
      if (!v) continue;
      bx(nameSlab(v));
      const k = markerBox(v);
      o += `<rect x="${k.l - 3}" y="${k.t - 3}" width="${k.r - k.l + 6}" height="${k.b - k.t + 6}" rx="${(k.b - k.t + 6) / 2}" fill="none" stroke="${C}" stroke-width="${2 * z}"/>`;
      if (v.pts.length > 1 && app.sel.length == 1)
        v.pts.forEach(
          (_, i, a, [x, y] = capDots(v).find((d) => d.i == i)?.p ?? a[i]) =>
            (o += `<circle data-dot="${i}" cx="${x}" cy="${y}" r="${Math.max(9 * scaleOf(v), 8 * z)}" fill="transparent" stroke="${C}" stroke-width="${2 * z}" style="cursor:move"/>`),
        );
    }
    if (
      s.t == "st" &&
      app.sel.length == 1 &&
      !app.gather &&
      !app.linking &&
      (!app.drag?.moved || app.drag.t == "order")
    )
      o += chipsSvg(getItem(s)!, z) + haulSvg(getItem(s)!, z);
    if (s.t == "path") {
      const w = getItem(s);
      if (!w) continue;
      const v = shownPath(w);
      o += `<path d="${pathData(v.pts, v.closed)}" fill="none" stroke="${C}" stroke-width="${2 * z}" pointer-events="none"/>`;
      if (app.sel.length == 1) {
        if (!app.drag?.moved) o += alignSvg(w, z) + straightSvg(w, v, z);
        for (const [i, j] of segsOf(v)) {
          const a = v.pts[i],
            b = v.pts[j];
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) * app.view.k > 46)
            o += `<circle data-mid="${i}" cx="${(a[0] + b[0]) / 2}" cy="${(a[1] + b[1]) / 2}" r="${5 * z}" fill="${C}" stroke="#fff" stroke-width="${1.5 * z}" style="cursor:copy"><title>끌면 꼭짓점이 생겨요</title></circle>`;
        }
        v.pts.forEach((p, i) => {
          const h = (i === app.vertex ? 7.5 : 6) * z;
          o +=
            `<rect data-v="${i}" x="${p[0] - h}" y="${p[1] - h}" width="${2 * h}" height="${2 * h}" rx="${2 * z}" fill="${i === app.vertex ? C : "#fff"}" stroke="${i === app.vertex ? "#fff" : C}" stroke-width="${2 * z}" style="cursor:move"/>` +
            `<circle data-v="${i}" cx="${p[0]}" cy="${p[1]}" r="${13 * z}" fill="transparent" style="cursor:move"/>`;
        });
      }
    }
  }
  for (const g of app.guides)
    o += `<line x1="${g[0] - g[2] * 4000}" y1="${g[1] - g[3] * 4000}" x2="${g[0] + g[2] * 4000}" y2="${g[1] + g[3] * 4000}" stroke="${C}" stroke-width="${z}" stroke-dasharray="${5 * z}" pointer-events="none"/>`;
  if (app.draft) {
    const shown = (q: SnapPoint): Point => (q.o ? [...seenAt(q), q[2] ?? 0] : q),
      pts = app.draft.pts.map(shown),
      p = [...pts, ...(app.ghost ? [...(app.ghost.via || []), shown(app.ghost)] : [])],
      c =
        app.draft.k == "line" ? lineOf(app.draft.line)?.color : app.draft.k == "river" ? app.draft.color : C;
    o += `<path d="${pathData(p, app.draft.rect)}" fill="${app.draft.k == "area" ? "#0b5cff22" : "none"}" stroke="${c}" stroke-width="${app.draft.k == "line" ? lineOf(app.draft.line)?.w : app.draft.k == "river" ? 15 : 2.5 * z}" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/><path d="${pathData(p, app.draft.rect)}" fill="none" stroke="${C}" stroke-width="${1.5 * z}"/>`;
    pts.forEach(
      (q) =>
        (o += `<circle cx="${q[0]}" cy="${q[1]}" r="${5 * z}" fill="#fff" stroke="${C}" stroke-width="${2 * z}"/>`),
    );
  }
  if (app.ghost && app.tool == "st") {
    /* 누르면 놓일 역을 그 자리에 미리 보여 준다. 노선 위가 아니면 점선 고리로 */
    const n = linesAt([app.ghost[0], app.ghost[1]]),
      s = {
        pts: [[app.ghost[0], app.ghost[1]]],
        mk: n > 1 ? "cap" : "dot",
        size: 23,
        dx: 0,
        dy: 0,
      } as unknown as Station,
      b = markerBox(s),
      r = Math.max(b.r - b.l, b.b - b.t) / 2 + 3 * z;
    o +=
      `<g opacity="${n ? 1 : 0.55}">${stationSvg(s)}</g>` +
      `<circle cx="${round1((b.l + b.r) / 2)}" cy="${round1((b.t + b.b) / 2)}" r="${round1(Math.max(r, 9 * z))}" fill="none" stroke="${n ? C : "var(--ink2)"}" stroke-width="${2 * z}"${n ? "" : ` stroke-dasharray="${3 * z}"`}/>`;
  } else if (app.ghost && app.tool != "sel")
    o += `<circle cx="${seenAt(app.ghost)[0]}" cy="${seenAt(app.ghost)[1]}" r="${(app.ghost.hit ? 9 : 5) * z}" fill="${app.ghost.hit ? "none" : C}" stroke="${C}" stroke-width="${2 * z}"/>`;
  if (app.drag?.t == "box" && app.drag.b)
    o += `<rect x="${app.drag.b.x}" y="${app.drag.b.y}" width="${app.drag.b.w}" height="${app.drag.b.h}" fill="#0b5cff22" stroke="${C}" stroke-width="${z}"/>`;
  $("#over").innerHTML = o;
  $("#over").style.pointerEvents = app.tool == "sel" ? "" : "none";
}
