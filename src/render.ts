import type { Box, ItemKind, Label, Layer, Line, MapPath, Station, TextRun, Vec } from "./types";
import { unevenOf } from "./align";
import { crookedOf } from "./straight";
import { $ } from "./dom";
import {
  arrowSpot,
  capDots,
  cellsOf,
  dotScale,
  markerPts,
  marksOf,
  scaleOf,
  shownPath,
  shownPaths,
  steady,
} from "./bundle";
import { hostsOf, pathData, segsOf } from "./geometry";
import {
  iconNote,
  iconRatio,
  iconSvg,
  lineSvg,
  signKind,
  signLine,
  signText,
  usedIcons,
  wipSvg,
} from "./icons";
import { lineSvgs } from "./pattern";
import { app, getItem, lineOf, locked, options, visible } from "./state";
import { boxOf, iconBox, labelText, markerBox, stationBox, stationIcons, stationText } from "./text";
import { FONT, esc, round1, round2 } from "./util";

export const textSvg = (T: TextRun[]) =>
  T.map(
    (t) =>
      `<text x="${round1(t.x)}" y="${round1(t.y)}" font-size="${round1(t.s)}" font-weight="${t.w}" fill="${t.c}" text-anchor="${t.a || "start"}"${t.rot ? ` transform="rotate(${t.rot.a} ${round1(t.rot.x)} ${round1(t.rot.y)})"` : ""}${t.i ? ' font-style="italic"' : ""} letter-spacing="${round1(-t.s * 0.02 * 10) / 10}">${esc(t.t)}</text>`,
  ).join("");

/* 기울인 글자는 누를 자리도 함께 기울인다 */
const turn = (l: Label) => (l.rot ? ` transform="rotate(${l.rot} ${l.x} ${l.y})"` : "");

/** 범례의 그림과 글자, 실제로 놓인 자리. 숨겼거나 넣을 것이 없으면 null. */
export function legend(): ({ o: string; T: TextRun[] } & Box) | null {
  const g = app.map.legend,
    L = app.map.lines.filter((l) => l.leg),
    K = usedIcons().filter((i) => iconNote(i.k).on);
  if (!g.on || !(L.length + K.length) || visible.leg === false) return null;
  const s = g.s,
    n = L.length + K.length,
    cols = Math.max(1, Math.min(g.cols || 1, n)),
    rows = Math.ceil(n / cols),
    names = [...L, ...K.map((i) => iconNote(i.k))],
    /* 한 줄의 높이. 번호와 가로 선으로 보일 때는 촘촘하게 */
    dy = !g.row ? 88 : names.some((x) => x.ko && x.en) ? 70 : 52,
    h = (rows * dy + (g.row ? 32 : 22)) * s,
    /* 아이콘 줄이 늘어 지도 아래로 넘치면 위로 자란다 */
    y0 = K.length || cols > 1 || g.row ? Math.min(g.y, Math.max(8, app.map.h - 8 - h)) : g.y,
    T: TextRun[] = [],
    line = (d: string, l: Line, w: number) =>
      l.wip ? wipSvg(d, l.color, w) : lineSvg(d, l.color, w, l.sty).replaceAll(' stroke-linecap="round"', "");
  let o = "",
    x0 = g.x,
    w = 0;
  const name = (ko: string, en: string, x: number, y: number) => {
    const r: TextRun[] = [],
      b = { c: "#000000", x };
    if (g.row) {
      if (ko) r.push({ ...b, t: ko, s: 28 * s, w: 600, y: y + (en ? 27 : dy / 2 + 10) * s });
      if (en) r.push({ ...b, t: en, s: 20 * s, w: 500, y: y + (ko ? 52 : dy / 2 + 7) * s });
    } else {
      if (ko) r.push({ ...b, t: ko, s: 38 * s, w: 800, y: y + (en ? 37 : 49) * s });
      if (en) r.push({ ...b, t: en, s: 26 * s, w: 500, y: y + (ko ? 64 : 45) * s });
    }
    T.push(...r);
    return boxOf(r)?.w ?? 0;
  };
  const cell = (i: number, y: number) => {
    const l = L[i];
    if (l && g.row) {
      const m = y + (dy / 2) * s,
        x = x0 + 40 * s,
        t = Math.max(5, Math.min(20, l.w * 1.3)) * s;
      o += line(`M${x} ${m}h${110 * s}`, l, t) + iconSvg(signKind(l), x, m, 42 * s);
      T.push(...signText(l, x, m, 42 * s));
      return x - g.x + 126 * s + name(l.ko, l.en, x + 126 * s, y);
    }
    if (l) {
      o +=
        (!l.sty || l.sty == "solid") && !l.wip
          ? `<rect x="${x0 + 31 * s}" y="${y}" width="${18 * s}" height="${72 * s}" fill="${l.color}"/>`
          : line(`M${x0 + 40 * s} ${y}v${72 * s}`, l, 18 * s);
      return x0 - g.x + 68 * s + name(l.ko, l.en, x0 + 68 * s, y);
    }
    /* 가로로 긴 로고는 조금 줄이고, 그 줄의 글자만 옆으로 민다 */
    const { k, c } = K[i - L.length],
      e = iconNote(k);
    if (g.row) {
      const r = iconRatio(k),
        z = k == "wip" ? 110 : Math.min(40, 130 / r);
      o += iconSvg(k, x0 + (k == "wip" ? 95 : 84) * s, y + (dy / 2) * s, z * s, c);
      return x0 - g.x + 166 * s + name(e.ko, e.en, x0 + 166 * s, y);
    }
    const z = Math.min(44, 132 / iconRatio(k)),
      wide = Math.max(0, z * iconRatio(k) - 44),
      x = x0 + (68 + (wide && wide + 6)) * s;
    o += iconSvg(k, x0 + (40 + wide / 2) * s, y + 36 * s, z * s, c);
    return x - g.x + name(e.ko, e.en, x, y);
  };
  for (let c = 0; c < cols; c++) {
    let right = 0;
    for (let i = c * rows; i < Math.min(n, (c + 1) * rows); i++) {
      const y = g.row ? y0 + (16 + (i % rows) * dy) * s : y0 + (23 + (i % rows) * dy) * s,
        r = cell(i, y);
      if (i >= L.length || cols > 1 || g.row) right = Math.max(right, r + 24 * s);
    }
    w = Math.max(w, right);
    /* 다음 단은 이 단의 가장 긴 이름 뒤에서 시작한다 */
    x0 = g.x + Math.max(right, (g.w / cols) * (c + 1));
  }
  w = Math.max(w, g.w);
  o =
    `<rect x="${g.x + 4 * s}" y="${y0 + 4 * s}" width="${w - 8 * s}" height="${h - 8 * s}" fill="#fff" stroke="#000" stroke-width="${8 * s}"/>` +
    o;
  return { o, T, x: g.x, y: y0, w, h };
}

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

const markerPath = (s: Station) => {
  const P = markerPts(s);
  return P.length > 1 ? pathData(P) : `M${P[0][0]} ${P[0][1]}h.01`;
};

/* 작은 점은 선 굵기에 맞춘다. 실선 위에서는 흰 점만, 점선·철도 무늬나 빈 곳에서는 테두리를 둘러 보이게 한다 */
const smallDots = (s: Station) =>
  marksOf(s)
    .map(({ p, l, wip }) => {
      if (l && (wip || l.ring || l.sty == "twin")) {
        /* 노선 색 고리. 가는 선 위에서도 선보다 조금 크게 */
        const R = wip ? Math.max(3.4, l.w * 0.42) : Math.max(l.w * 0.68, l.w * 0.5 + 2.4),
          b = Math.max(1.4, l.w * (wip ? 0.14 : 0.19));
        return `<circle cx="${p[0]}" cy="${p[1]}" r="${round2(R - b / 2)}" fill="#fff" stroke="${l.color}" stroke-width="${round2(b)}"/>`;
      }
      const z = dotScale(l),
        edge =
          l && (!l.sty || l.sty == "solid")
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
      if (p.k == "area") o += `<path d="${pathData(p.pts, true)}" fill="${p.color}"/>`;
      if (p.k == "river")
        o += `<path d="${pathData(p.pts, p.closed)}" fill="none" stroke="${p.color}" stroke-width="${p.w}" stroke-linejoin="round"/>`;
    }
  if (on("border"))
    for (const p of app.map.paths)
      if (p.k == "border")
        o += `<path d="${pathData(p.pts, p.closed)}" fill="none" stroke="${p.color}" stroke-width="${p.w}" stroke-dasharray="${p.w! * 4.4} ${p.w! * 2.4}"/>`;
  all.push(o);
  o = "";
  if (on("line"))
    all.push(
      ...pieces(app.map.lines, 1, (l) =>
        lineSvgs(
          l,
          app.map.paths.filter((p) => p.k == "line" && p.line == l.id),
        ),
      ),
    );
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
  if (on("st")) all.push(...pieces(app.map.stations, 12, stationSvg));
  if (on("ico")) all.push(...pieces(app.map.icons, 12, (i) => iconSvg(i.kind, i.x, i.y, i.size, i.color)));
  return all;
}

export const mapSvg = () => mapPieces().join("");

function stationSvg(s: Station): string {
  let o = "";
  const z = scaleOf(s);
  if (s.mk == "cap") {
    const q = `fill="none" stroke-linecap="round" stroke-linejoin="round" d="${markerPath(s)}"`;
    o +=
      `<path ${q} stroke="#000" stroke-width="${round2(35 * z)}"/><path ${q} stroke="#fff" stroke-width="${round2(26 * z)}"/>` +
      capDots(s)
        .map((d) => dotSvg(d.p, d.c, round2(d.r)))
        .join("");
  } else {
    const P = markerPts(s),
      q = `fill="none" stroke-linecap="round" d="${markerPath(s)}"`;
    if (s.mk == "dot") o += smallDots(s);
    else if (P.length > 1)
      o += `<path ${q} stroke="#000" stroke-width="${round2(26.5 * z)}"/><path ${q} stroke="#fff" stroke-width="${round2(17.5 * z)}"/>`;
    else
      o += `<circle cx="${P[0][0]}" cy="${P[0][1]}" r="${round2(11 * z)}" fill="#fff" stroke="#000" stroke-width="${round2(4.5 * z)}"/>`;
  }
  o += stationIcons(s)
    .map((i) => iconSvg(i.k, i.x, i.y, i.z))
    .join("");
  return o;
}

export const allTexts = () => [
  ...(visible.lab === false ? [] : app.map.labels.flatMap(labelText)),
  ...(visible.st === false ? [] : app.map.stations.flatMap(stationText)),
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
  const R = (t: ItemKind, id: string, b: Box | null, x?: string) => {
    if (b)
      o += `<rect data-t="${t}" data-id="${esc(id)}"${x || ""} x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="transparent"/>`;
  };
  if (ok("lab")) for (const l of app.map.labels) R("lab", l.id, boxOf(labelText(l)), turn(l));
  if (ok("st")) for (const s of app.map.stations) R("st", s.id, stationBox(s), ' data-txt="1"');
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
  return { ids: L.map((l) => l.id), x0: (k.l + k.r) / 2 - ((L.length - 1) / 2) * CHIP * z, y };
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

export function drawOverlay() {
  const z = 1 / app.view.k,
    C = "var(--sel)";
  let o = "";
  for (const s of app.sel) {
    const bx = (b: Box | null, x = "") => {
      if (b)
        o += `<rect${x} x="${b.x - 5 * z}" y="${b.y - 5 * z}" width="${b.w + 10 * z}" height="${b.h + 10 * z}" fill="none" stroke="${C}" stroke-width="${1.5 * z}"/>`;
    };
    if (s.t == "leg") {
      bx(legend());
    }
    if (s.t == "lab") {
      const v = getItem(s);
      if (v) bx(boxOf(labelText(v)), turn(v));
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
      bx(stationBox(v));
      const k = markerBox(v);
      o += `<rect x="${k.l - 3}" y="${k.t - 3}" width="${k.r - k.l + 6}" height="${k.b - k.t + 6}" rx="${(k.b - k.t + 6) / 2}" fill="none" stroke="${C}" stroke-width="${2 * z}"/>`;
      if (v.pts.length > 1 && app.sel.length == 1)
        v.pts.forEach(
          (_, i, a, [x, y] = capDots(v).find((d) => d.i == i)?.p ?? a[i]) =>
            (o += `<circle data-dot="${i}" cx="${x}" cy="${y}" r="${Math.max(9 * scaleOf(v), 8 * z)}" fill="transparent" stroke="${C}" stroke-width="${2 * z}" style="cursor:move"/>`),
        );
    }
    if (s.t == "st" && app.sel.length == 1 && !app.gather && (!app.drag?.moved || app.drag.t == "order"))
      o += chipsSvg(getItem(s)!, z);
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
    const p = [...app.draft.pts, ...(app.ghost ? [...(app.ghost.via || []), app.ghost] : [])],
      c =
        app.draft.k == "line" ? lineOf(app.draft.line)?.color : app.draft.k == "river" ? app.draft.color : C;
    o += `<path d="${pathData(p, app.draft.rect)}" fill="${app.draft.k == "area" ? "#0b5cff22" : "none"}" stroke="${c}" stroke-width="${app.draft.k == "line" ? lineOf(app.draft.line)?.w : app.draft.k == "river" ? 15 : 2.5 * z}" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/><path d="${pathData(p, app.draft.rect)}" fill="none" stroke="${C}" stroke-width="${1.5 * z}"/>`;
    app.draft.pts.forEach(
      (q) =>
        (o += `<circle cx="${q[0]}" cy="${q[1]}" r="${5 * z}" fill="#fff" stroke="${C}" stroke-width="${2 * z}"/>`),
    );
  }
  if (app.ghost && app.tool != "sel")
    o += `<circle cx="${app.ghost[0]}" cy="${app.ghost[1]}" r="${(app.ghost.hit ? 9 : 5) * z}" fill="${app.ghost.hit ? "none" : C}" stroke="${C}" stroke-width="${2 * z}"/>`;
  if (app.drag?.t == "box" && app.drag.b)
    o += `<rect x="${app.drag.b.x}" y="${app.drag.b.y}" width="${app.drag.b.w}" height="${app.drag.b.h}" fill="#0b5cff22" stroke="${C}" stroke-width="${z}"/>`;
  $("#over").innerHTML = o;
  $("#over").style.pointerEvents = app.tool == "sel" ? "" : "none";
}
