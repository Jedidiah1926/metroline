import type { Align, Express, Line, Link, MapPath, Point, Rider, Station } from "./types";
import {
  type Order,
  cellsOf,
  hasDots,
  linesOf,
  mirrored,
  nearLines,
  ordersAt,
  ordersOf,
  together,
} from "./bundle";
import { unevenOf } from "./align";
import { crookedOf } from "./straight";
import { $ } from "./dom";
import {
  LINE_STYLES,
  SIGN_FORMS,
  chipStyle,
  iconKinds,
  iconLabel,
  iconNote,
  iconSvg,
  isBuiltin,
  signLine,
  signOf,
  underWork,
} from "./icons";
import { LINK_STYLES, isTube, jointOf, linksAt } from "./links";
import { expressAt, expressOn, stopsAlong, trackOf } from "./express";
import { segsOf } from "./geometry";
import { type Item, SYMBOLS, itemOf, items, setNote } from "./legend";
import { draw, shoreOf } from "./render";
import { METRO } from "./metro";
import { ride, riders, twins } from "./riders";
import {
  LAYERS,
  app,
  commit,
  getItem,
  isSel,
  lineOf,
  locked,
  onlySelected,
  options,
  pathOf,
  updateUndoButtons,
  visible,
} from "./state";
import { crossingOf, transferPlan } from "./stations";
import { scheduleSave } from "./storage";
import { addTransfer, transferChoices } from "./transfer";
import { tilt } from "./text";
import { addThru, thruChoices, thruOf, tintThru } from "./thru";
import { HINT, addAlong } from "./tools";
import { PALETTE, esc, round1 } from "./util";

const field = (k: string, l: string, v: unknown, ty = "text", x = "") =>
  `<label class="f">${l}<input id="f-${esc(k)}" data-f="${esc(k)}" type="${ty}" value="${esc(v)}" ${x}></label>`;

/* 엔터로 줄을 바꿀 수 있는 칸 */
const linesField = (k: string, l: string, v: string) =>
  `<label class="f">${l}<textarea id="f-${k}" data-f="${k}" rows="${Math.min(4, v.split("\n").length)}">${esc(v)}</textarea></label>`;

const rangeField = (k: string, l: string, v: number, a: number, b: number, s = 1) =>
  field(k, `${l} <span data-out="${esc(k)}">${v}</span>`, v, "range", `min="${a}" max="${b}" step="${s}"`);

const checkField = (k: string, l: string, v?: boolean, fixed?: boolean) =>
  `<label class="c"><input id="f-${esc(k)}" data-f="${esc(k)}" type="checkbox" ${v ? "checked" : ""} ${fixed ? "disabled" : ""}>${l}</label>`;

const button = (a: string, l: string, c = "", x = "") =>
  `<button class="b ${c}" data-a="${a}" ${x}>${l}</button>`;

/* n을 주면 한 줄에 n개씩 놓는다 */
const segmented = <T extends string>(k: string, v: T, o: [T, string][], n = 0) =>
  `<div class="seg${n ? " grid" : ""}"${n ? ` style="display:grid;grid-template-columns:repeat(${n},1fr)"` : ""}>${o.map(([a, l]) => `<button data-set="${k}" data-val="${a}" aria-pressed="${a === v}">${l}</button>`).join("")}</div>`;

const swatches = `<div class="sw">${PALETTE.map((c) => `<button data-set="color" data-val="${c}" style="background:${c}" aria-label="${c}"></button>`).join("")}</div>`;

const alignField = (v: Align) =>
  `<div class="f" style="font-size:13px;color:var(--ink2)">글자 정렬</div>` +
  segmented<Align>("al", v, [
    ["start", "왼쪽"],
    ["middle", "가운데"],
    ["end", "오른쪽"],
  ]);

/* 고른 역들의 이름을 한 번에 기울이는 단추 */
const tilts = (S: Station[]) =>
  `<div class="seg">${(
    [
      [0, "반듯하게"],
      [-45, "↗ 45°"],
      [45, "↘ 45°"],
    ] as const
  )
    .map(
      ([a, l]) =>
        `<button data-tilt="${a}" aria-pressed="${S.every((s) => (s.rot ?? 0) == a)}">${l}</button>`,
    )
    .join("")}</div>`;

const pathsOf = (l: Line) => app.map.paths.filter((p) => p.k == "line" && p.line == l.id);

/* 고른 구간이나 노선으로 직통하는 노선들 */
function thruHtml(P: MapPath[]) {
  if (!P.length) return "";
  const { mine, metro } = thruChoices(P),
    T = [...new Map(P.flatMap(thruOf).map((t) => [t.k, t])).values()],
    whole = P.length > 1 || onlySelected("line");
  return `<h3>직통 운전</h3><p class="n">다른 노선의 열차가 들어와 달리는 ${whole ? "노선" : "구간"}이면 그 노선의 색을 둘레에 옅게 둘러요.${whole ? " 일부 구간만 두르려면 지도에서 그 구간을 고르세요." : " 일부에만 두르려면 꼭짓점을 골라 구간을 나누세요."}</p>${T.map(
    (t) =>
      `<div class="tr">${t.l ? `<i class="chip" style="background:${chipStyle(t.l)};margin:auto"></i><span>${esc(t.l.ko)}</span>` : `<input data-f="thc-${t.c}" id="f-thc-${t.c.slice(1)}" type="color" value="${t.c}" aria-label="띠 색"><span>${esc(METRO.find((m) => m.color == t.c)?.ko ?? "직접 정한 색")}</span>`}<button class="b d" data-rmthru="${esc(t.k)}">빼기</button></div>`,
  ).join(
    "",
  )}<label class="f"><select id="f-addthru" aria-label="직통하는 노선 넣기"><option value="">+ 직통하는 노선 넣기</option>${mine.length ? `<optgroup label="이 지도의 노선">${mine.map((l) => `<option value="${esc(l.id)}">${esc(l.ko)}</option>`).join("")}</optgroup>` : ""}<option value="+">색 직접 정하기</option><optgroup label="수도권 노선">${metro.map((l) => `<option value="${l.color}">${esc(l.ko)}</option>`).join("")}</optgroup></select></label>${T.length > 1 ? `<div class="bs">${button("flipthru", "띠의 양쪽 바꾸기")}</div>` : ""}`;
}

function propsHtml() {
  if (app.sel.length > 1) {
    const S = app.sel.flatMap((s) => (s.t == "st" ? (getItem(s) ?? []) : [])),
      n = S.length,
      c = S.filter(crossingOf).length;
    return `<h2>${app.sel.length}개 선택</h2><p class="n">함께 끌거나 방향키로 옮길 수 있어요.</p>${n > 1 ? `<div class="bs">${button("merge", `역 ${n}개를 하나로 합치기`, "k")}</div><p class="n">이름은 처음 고른 역의 것이 남아요.</p>${n == 2 && app.sel.length == 2 ? `<h3>따로 두고 잇기</h3><div class="bs">${button("joinbar", "대롱으로 잇기")}${button("joinsolid", "실선 통로로 잇기")}${button("joindot", "점선 통로로 잇기")}</div>` : ""}` : ""}${c ? `<div class="bs">${button("link", `노선이 만나는 역 ${c}개를 각각 환승역으로`)}</div>` : ""}${n ? `<div class="bs">${button("tidy", "겹친 이름 정리")}</div><h3>이름 기울기</h3>${tilts(S)}` : ""}<div class="bs">${button("dup", "복제")}${button("del", "삭제", "d")}</div>`;
  }
  const s = app.sel[0];
  if (!s || !getItem(s))
    return `<h2>지도</h2>${field("name", "지도 이름", app.map.name)}<div class="g">${field("w", "너비", app.map.w, "number", 'min="200" max="8000"')}${field("h", "높이", app.map.h, "number", 'min="200" max="8000"')}</div>${field("bg", "바탕색", app.map.bg, "color")}${checkField("halo", "역 이름 둘레에 바탕색 테두리", app.map.halo)}<p class="n">이름이 노선 위에 걸쳐도 잘 읽혀요.</p>${app.map.stations.length ? rangeField("nw", "역 이름 굵기", app.map.nw ?? 700, 300, 800, 100) : ""}${app.map.stations.some(hasDots) ? rangeField("dz", "환승역 안의 점 크기(%)", app.map.dz ?? 100, 30, 110, 5) : ""}${app.map.paths.some((p) => p.k == "line" && underWork(p)) ? wipField() : ""}
 <h3>그리기</h3>${checkField("o-octo", "45° 각도에 맞추기", options.octo)}${checkField("o-grid", "10px 격자에 맞추기", options.grid)}${checkField("o-glue", "맞닿은 꼭짓점 함께 옮기기", options.glue)}
 <h3>내 로고</h3><p class="n">고속열차나 회사 로고를 올려 아이콘처럼 쓸 수 있어요. 배경이 투명한 PNG나 SVG가 가장 깔끔해요.</p>${app.map.logos.map((l) => `<div class="row"><button class="m" data-uselogo="${l.id}" title="지도에 놓기">${iconLabel(l.id)}</button><button class="b d" data-rmlogo="${l.id}" aria-label="${esc(l.name)} 로고 삭제">삭제</button></div>`).join("")}<div class="bs">${button("logo", "로고 이미지 올리기")}</div>
 <h3>밑그림</h3><p class="n">사진이나 스케치를 깔고 따라 그릴 수 있어요. 저장하거나 내보낼 때는 빠져요.</p>${app.underlay ? rangeField("o-under", "진하기", app.underlay.o, 0.05, 1, 0.05) : ""}<div class="bs">${button("img", app.underlay ? "이미지 바꾸기" : "이미지 깔기")}${app.underlay ? button("noimg", "빼기") : ""}</div>
 <h3>손에 익히기</h3><dl><dt>끌기</dt><dd>빈 곳은 범위 선택, 고른 노선은 구간이 평행 이동</dd><dt>Space</dt><dd>누른 채 끌면 화면 이동. 터치는 두 손가락</dd><dt>파란 점</dt><dd>끌면 꼭짓점 추가</dd><dt>Shift</dt><dd>누르는 동안 이미 고른 것에 더하기</dd><dt>Alt</dt><dd>누르는 동안 맞춤 끄기. 노선을 그릴 때는 지나는 역에 서지 않기</dd><dt>Ctrl+D</dt><dd>복제</dd><dt>Delete</dt><dd>고른 것 지우기</dd></dl>`;
  if (s.t == "st") {
    const o = getItem(s)!;
    return `<h2>역</h2>${transferPlan(o) ? `<div class="bs">${button("transfer", "환승역으로 만들기", "k")}</div>` : ""}${app.map.stations.length > 1 ? `<div class="bs">${button("gather", "다른 역과 합치기")}</div>` : ""}${stationOrder(o)}${linesField("ko", "역 이름 (엔터로 줄 바꿈)", o.ko)}${linesField("en", "영문 이름", o.en)}<div class="g">${field("koSub", "부역명", o.koSub)}${field("enSub", "영문 부역명", o.enSub)}</div>${field("note", "빨간 안내문", o.note, "text", 'placeholder="(외선순환 정차)"')}
 <h3>이름 옆 아이콘</h3><div class="ics">${iconKinds()
   .map(
     (k) =>
       `<button class="b" data-ic="${k}" aria-pressed="${(o.ic || []).includes(k)}">${iconLabel(k)}</button>`,
   )
   .join("")}</div><div class="bs">${button("logo", "로고 이미지 올리기")}</div>
 <h3>역 모양</h3>${segmented("mk", o.mk, [
   ["dot", "작은 점"],
   ["ring", "고리"],
   ["cap", "환승 캡슐"],
   ["bar", "이음 고리"],
 ])}${hasDots(o) ? `<div class="bs">${button("adddot", "점 추가")}${o.pts.length > 1 ? button("rmdot", "점 빼기") + button("split", "역으로 나누기") : ""}</div><p class="n">${o.mk == "bar" ? "점을 추가해 다른 노선 위로 끌면 두 고리가 대롱으로 이어져요. 건너편 역의 이름이 다르면 아래에서 그 역과 이으세요." : "노선이 만나는 곳에 두면 노선마다 색 점이 하나씩 나와요. 점이 여러 개면 끌어서 각 노선 위에 놓으세요."}</p>${o.mk == "cap" && o.pts.length > 2 ? checkField("fk", "가까운 점끼리 갈래로 잇기 (Y자 모양)", o.fk) : ""}` : ""}${stopsHtml(o)}${linksHtml(o)}${expressHere(o)}${transferHtml(o)} <h3>이름 위치</h3><div class="dir">${DIRS.map((d) => (d ? `<button data-place="${d.slice(0, -1)}" aria-label="이름을 ${d.at(-1)} 쪽에">${d.at(-1)}</button>` : `<button data-place="auto" aria-label="이름을 겹치지 않는 쪽에" title="겹치지 않는 쪽에">자동</button>`)).join("")}</div><p class="n">지도에서 이름을 끌어 옮겨도 돼요.</p><div class="f" style="font-size:13px;color:var(--ink2)">이름 기울기</div>${tilts([o])}${rangeField("rot", "각도", o.rot || 0, -90, 90, 5)}${alignField(o.al)}${rangeField("size", "글자 크기", o.size, 12, 60)}${checkField("bold", "영문 이름 굵게", o.bold)}<div class="bs">${button("dup", "복제")}${button("del", "역 삭제", "d")}</div>`;
  }
  if (s.t == "lab") {
    const o = getItem(s)!;
    return `<h2>지역 글자</h2>${linesField("ko", "이름 (엔터로 줄 바꿈)", o.ko)}${linesField("en", "영문 이름이나 둘째 줄", o.en)}${o.en ? rangeField("es", "둘째 줄 크기(%)", o.es ?? 100, 40, 120, 2) : ""}${app.map.lines.length ? `<label class="f">앞에 붙일 노선 번호<select id="f-n" data-f="n"><option value="">없음</option>${app.map.lines.map((l) => `<option value="${esc(l.id)}" ${l.id == o.n ? "selected" : ""}>${esc(l.ko)}</option>`).join("")}</select></label>` : ""}${field("color", "색", o.color, "color")}${rangeField("size", "글자 크기", o.size, 10, 120)}${rangeField("wt", "굵기", o.wt, 300, 800, 100)}${rangeField("rot", "기울기", o.rot || 0, -90, 90, 5)}${alignField(o.al)}${checkField("it", "영문 기울임", o.it)}<div class="bs">${button("dup", "복제")}${button("del", "삭제", "d")}</div>`;
  }
  if (s.t == "ico") {
    const o = getItem(s)!,
      l = signLine(o.kind);
    if (l)
      return `<h2>노선 번호</h2><p class="n">${esc(l.ko)}의 번호예요. 고치면 이 노선의 번호가 모두 바뀌어요.</p>${signField(l)}${rangeField("size", "크기", o.size, 16, 160)}<div class="bs">${button("dup", "복제")}${button("del", "삭제", "d")}</div>`;
    return `<h2>아이콘</h2><div class="ics">${iconKinds()
      .map(
        (k) =>
          `<button class="b" data-set="kind" data-val="${k}" aria-pressed="${k == o.kind}">${iconLabel(k)}</button>`,
      )
      .join(
        "",
      )}</div><div class="bs">${button("logo", "로고 이미지 올리기")}</div>${isBuiltin(o.kind) ? field("color", "색", o.color, "color") : ""}${rangeField("size", "크기", o.size, 16, 160)}${noteFields(o.kind)}<div class="bs">${button("dup", "복제")}${button("del", "삭제", "d")}</div>`;
  }
  if (s.t == "arr")
    return `<h2>방향 화살표</h2><p class="n">노선을 따라 끌어 옮기면 각도가 저절로 맞아요.</p><div class="bs">${button("rev", "반대로 돌리기", "k")}${button("dup", "복제")}${button("del", "삭제", "d")}</div>`;
  if (s.t == "leg") return legendHtml();
  if (s.t == "ex") return expressHtml(getItem(s)!);
  if (s.t == "lk") return linkHtml(getItem(s)!);
  if (s.t == "line") return lineHtml(getItem(s)!);
  const o = getItem(s)!;
  if (o.k == "line") {
    const l = lineOf(o.line)!;
    const uneven = unevenOf(o).length,
      tilted = crookedOf(o).length;
    return `<h2>${esc(l.ko)} 구간</h2>${uneven ? `<div class="bs">${button("align", `옆 노선과 모서리 맞추기 (${uneven}곳)`, "k")}</div>` : ""}${tilted ? `<div class="bs">${button("straighten", `기운 구간 45°로 펴기 (${tilted}곳)`, "k")}</div>` : ""}${vertexFields(o)}${ordersHtml(ordersOf(o))}<label class="f">속한 노선<select id="f-line" data-f="line">${app.map.lines.map((x) => `<option value="${esc(x.id)}" ${x.id == o.line ? "selected" : ""}>${esc(x.ko)}</option>`).join("")}</select></label><label class="f">이 길을 함께 달릴 노선<select id="f-along"><option value="">고르면 나란히 그려요</option>${app.map.lines
      .filter((x) => x.id != o.line)
      .map((x) => `<option value="${esc(x.id)}">${esc(x.ko)}</option>`)
      .join(
        "",
      )}<option value="+">+ 새 노선</option></select></label>${checkField("closed", "순환선으로 닫기", o.closed)}${l.wip ? "" : checkField("wip", "건설 중인 구간", o.wip)}${underWork(o) ? wipField() : ""}${pathTools(o)}${thruHtml([o])}${expressList([o])}<div class="bs">${button("flip", "방향 뒤집기")}${button("del", app.vertex != null ? "꼭짓점 삭제" : "구간 삭제", "d")}</div><div class="bs">${button("goline", "노선 전체 설정")}</div>`;
  }
  return `<h2>${{ area: "땅과 물", river: "강", border: "경계선" }[o.k]}</h2>${vertexFields(o)}${field("name", "이름(목록용)", o.name)}${field("color", "색", o.color, "color")}${o.k == "area" ? `<div class="bs">${button("land", "땅 색")}${button("water", "물 색")}</div>${rangeField("bw", "테두리 굵기", o.bw ?? 0, 0, 12, 0.5)}${o.bw ? field("bd", "테두리 색", o.bd ?? shoreOf(o.color), "color") : ""}` : rangeField("w", "굵기", o.w ?? 13, 1, o.k == "river" ? 80 : 12, 0.5)}${o.k != "border" ? `<div class="bs">${button("front", "앞으로")}${button("back", "뒤로")}</div>` : ""}<div class="bs">${button("dup", "복제")}${button("del", app.vertex != null ? "꼭짓점 삭제" : "삭제", "d")}</div>`;
}

/* ---- 범례 ---- */

const itemLabel = ({ k, l, x, ex }: Item) => {
  const n = iconNote(k),
    name = esc(n.ko || n.en || "글자 없음");
  if (ex)
    return `<i class="chip" style="background:${ex.color};width:4px"></i><span class="el">${name}</span>`;
  if (l) return `<i class="chip" style="background:${chipStyle(l)}"></i><span class="el">${name}</span>`;
  const sym = x ? SYMBOLS.find(([a]) => a == x.sym)?.[1] : null;
  if (x && sym) return `<span class="el">${name}<small>${sym}</small></span>`;
  return `<svg width="24" height="24" viewBox="0 0 24 24" style="flex:none">${iconSvg(x ? x.sym : k, 12, 12, 22, x?.color)}</svg><span class="el">${name}</span>`;
};

function legendHtml() {
  const g = app.map.legend,
    all = items(),
    k = itemOf(),
    it = k && all.find((i) => i.k == k);
  if (it) return itemHtml(it);
  return `<h2>범례</h2><p class="n">범례 안의 항목을 한 번 더 누르면 그것만 끌어 옮기거나 고칠 수 있어요. 모서리를 끌면 크기가 바뀌어요.</p>${g.at ? `<div class="bs">${button("legtidy", "다시 줄 맞춰 놓기")}</div>` : ""}<h3>항목</h3>${all
    .map(
      (i, n) =>
        `<div class="row"><button class="m" data-legit="${esc(i.k)}">${itemLabel(i)}</button><button class="q" data-legmv="${n},-1" aria-label="앞으로" ${n ? "" : "disabled style=opacity:.2"}>${UPI}</button><button class="q" data-legmv="${n},1" aria-label="뒤로" ${n < all.length - 1 ? "" : "disabled style=opacity:.2"}>${DNI}</button><button class="q ${iconNote(i.k).on ? "" : "off"}" data-legvis="${esc(i.k)}" aria-label="범례에 보이기" title="범례에 보이기">${EYE}</button></div>`,
    )
    .join(
      "",
    )}<h3>항목 더하기</h3><div class="ics">${SYMBOLS.map(([a, l]) => `<button class="b" data-legadd="${a}">+ ${l}</button>`).join("")}${iconKinds()
    .map((a) => `<button class="b" data-legadd="${a}">+ ${iconLabel(a)}</button>`)
    .join(
      "",
    )}</div><div class="bs">${button("legkey", "역 모양 설명 넣기")}</div><h3>모양</h3>${rangeField("s", "크기", g.s, 0.3, 2, 0.05)}<div class="g">${field("w", "너비", g.w, "number", 'min="60"')}${field("h", "높이", g.h ?? "", "number", 'min="20" placeholder="자동"')}</div>${g.at ? "" : rangeField("cols", "단 수", g.cols || 1, 1, 8)}${checkField("row", "노선 번호와 가로 선으로 촘촘하게", g.row)}${checkField("lg-fill", "바탕 채우기", g.bg != "none")}<div class="g">${g.bg == "none" ? "" : field("bg", "바탕색", g.bg || "#FFFFFF", "color")}${field("bd", "테두리 색", g.bd || "#000000", "color")}</div>${rangeField("bw", "테두리 굵기", g.bw ?? 8, 0, 30)}${rangeField("r", "모서리 둥글기", g.r ?? 0, 0, 80)}<div class="bs">${button("del", "범례 숨기기")}</div>`;
}

function itemHtml({ k, l, x }: Item) {
  const n = iconNote(k),
    own = app.map.legend.ic?.[k];
  return `<h2>범례 항목</h2><div class="bs">${button("legback", "← 범례 전체")}</div>${field(`li-ko-${k}`, "이름", n.ko)}${field(`li-en-${k}`, "영문", n.en)}${
    l
      ? own?.ko != null || own?.en != null
        ? `<div class="bs">${button("legname", "노선 이름 그대로 쓰기")}</div>`
        : `<p class="n">여기서 고치면 범례에서만 바뀌고 노선 이름은 그대로예요.</p>`
      : ""
  }${rangeField(`li-z-${k}`, "크기", n.z, 0.3, 4, 0.05)}${field(`li-c-${k}`, "글자 색", n.c, "color")}${
    x
      ? `<h3>앞에 놓을 그림</h3><div class="ics">${[...SYMBOLS, ...iconKinds().map((a) => [a, ""])]
          .map(
            ([a, b]) =>
              `<button class="b" data-legsym="${a}" aria-pressed="${a == x.sym}">${b || iconLabel(a)}</button>`,
          )
          .join("")}</div>${x.sym ? field("lg-color", "그림 색", x.color, "color") : ""}`
      : ""
  }<div class="bs">${l ? button("legline", "노선 색과 선 모양 바꾸기") : ""}${x ? button("dup", "복제") : ""}${n.on ? "" : `<button class="b k" data-legvis="${esc(k)}">범례에 넣기</button>`}${x ? button("del", "삭제", "d") : n.on ? button("del", "범례에서 빼기", "d") : ""}</div><p class="n">끌거나 방향키로 옮겨요. 다른 항목과 줄이 맞으면 달라붙고, Alt를 누르면 자유롭게 움직여요.</p>`;
}

/* ---- 급행 ---- */

const expressHtml = (e: Express) => {
  const t = trackOf(e),
    q = pathOf(e.path),
    S = q ? stopsAlong(q, e.off) : [],
    pick = (k: "a" | "b", l: string) =>
      `<label class="f">${l}<select id="f-${k}" data-f="${k}">${t?.[k] ? "" : `<option value="" selected>선의 끝</option>`}${S.map(({ s }) => `<option value="${esc(s.id)}" ${t?.[k]?.s === s ? "selected" : ""}>${esc(s.ko.replace(/\n/g, " ") || "이름 없는 역")}</option>`).join("")}</select></label>`;
  return `<h2>급행</h2><p class="n">지도에서 작은 동그라미를 누르면 서는 역이 바뀌고, 선을 끌면 간격이, 끝을 끌면 다니는 구간이 바뀌어요.</p>${field("ko", "이름", e.ko)}${field("en", "영문 이름", e.en)}<div class="g">${pick("a", "시작 역")}${pick("b", "끝 역")}</div>${field("color", "색", e.color, "color")}${swatches}${rangeField("w", "굵기", e.w, 1, 12, 0.2)}${rangeField("exgap", "본선과의 간격", Math.abs(e.off), 5, 120)}<div class="bs">${button("exside", "반대쪽으로")}${button("exlabel", "구간을 지도에 적기")}</div><h3>서는 역</h3><div class="bs">${button("exall", "모두")}${button("exhub", "환승역만")}</div>${(
    t?.all ?? []
  )
    .map(({ s }) =>
      checkField(
        `exst-${s.id}`,
        esc(s.ko.replace(/\n/g, " ") || "이름 없는 역"),
        t!.stops.has(s.id),
        t!.a?.s === s || t!.b?.s === s,
      ),
    )
    .join(
      "",
    )}<div class="bs">${button("expath", "본선 고르기")}${button("dup", "복제")}${button("del", "급행 삭제", "d")}</div>`;
};

/* 구간이나 노선에 붙은 급행의 목록 */
const expressList = (P: MapPath[]) =>
  `<h3>급행</h3>${P.flatMap((p) => expressOn(p.id))
    .map((e) => {
      const t = trackOf(e),
        n = (x?: { s: Station }) => esc(x?.s.ko.replace(/\n/g, "") ?? "");
      return `<div class="row"><button class="m" data-ex="${esc(e.id)}"><i class="chip" style="background:${e.color};width:4px"></i><span><b>${esc(e.ko) || "이름 없음"}</b><small>${n(t?.a)}~${n(t?.b)}</small></span></button></div>`;
    })
    .join("")}<div class="bs">${button("addex", "급행 넣기")}</div>`;

const nameOf = (s?: Station) => esc(s?.ko.replace(/\n/g, " ") || "이름 없는 역");

/* 고른 환승통로 */
const linkHtml = (l: Link) => {
  const j = jointOf(l);
  return `<h2>환승통로</h2><p class="n">역을 옮기면 통로도 따라와요.</p>${j ? `<div class="bs">${[j.a, j.b].map((s) => `<button class="b" data-st="${esc(s.id)}">${nameOf(s)}</button>`).join("")}</div>` : ""}<div class="f" style="font-size:13px;color:var(--ink2)">모양</div>${segmented("k", l.k, LINK_STYLES, 3)}${isTube(l.k) ? "" : field("color", "색", l.color, "color") + swatches}${rangeField("w", isTube(l.k) ? "전체 굵기" : "굵기", j?.w ?? 5, 2, l.k == "open" ? 60 : l.k == "bar" ? 40 : 20, 0.5)}${isTube(l.k) ? rangeField("e", "검은 테두리 굵기", j?.e ?? 2.6, 0.5, 12, 0.5) : ""}${isTube(l.k) ? "" : noteFields(l.k == "solid" ? "pass" : "walk")}<div class="bs">${button("del", "통로 삭제", "d")}</div>`;
};

/* 이 역에서 다른 역으로 가는 통로 */
const linksHtml = (s: Station) =>
  app.map.stations.length < 2
    ? ""
    : `<h3>다른 역과 잇기</h3>${linksAt(s)
        .map(
          ({ l, o }) =>
            `<div class="row"><button class="m" data-link="${esc(l.id)}"><span><b>${nameOf(o)}</b><small>${LINK_STYLES.find(([k]) => k == l.k)![1]}</small></span></button></div>`,
        )
        .join(
          "",
        )}<div class="bs">${button("linkbar", "대롱으로 잇기")}${button("linksolid", "실선 통로로 잇기")}${button("linkdot", "점선 통로로 잇기")}</div>`;

const DIRS = ["nw↖", "n↑", "ne↗", "w←", "", "e→", "sw↙", "s↓", "se↘"];

/* 짧은 선과 번호로 알려 주는 환승 노선 */
const transferHtml = (s: Station) => {
  const { mine, metro } = transferChoices(s),
    opts = (L: { k: string; ko: string }[]) =>
      L.map((x) => `<option value="${esc(x.k)}">${esc(x.ko)}</option>`).join("");
  return `<h3>환승 노선 표시</h3>${s.tr ? "" : `<p class="n">지도에 그리지 않은 노선을 짧은 선과 번호로 알려 줘요.</p>`}${(
    s.tr ?? []
  )
    .map(
      (t, i) =>
        `<div class="tr"><input data-f="trc-${i}" id="f-trc-${i}" type="color" value="${t.c}" aria-label="색"><input data-f="trt-${i}" id="f-trt-${i}" value="${esc(t.t)}" maxlength="20" aria-label="번호나 이름"><button class="b d" data-rmtr="${i}" aria-label="${esc(t.t)} 빼기">빼기</button></div>${checkField(`trh-${i}`, "한쪽에만 긋기", t.h)}`,
    )
    .join(
      "",
    )}<label class="f"><select id="f-addtr" aria-label="환승 노선 넣기"><option value="">+ 환승 노선 넣기</option>${mine.length ? `<optgroup label="이 지도의 노선">${opts(mine)}</optgroup>` : ""}<option value="+">번호와 색 직접 정하기</option><optgroup label="수도권 노선">${opts(metro)}</optgroup></select></label>${s.tr ? `<div class="dir">${DIRS.map((d) => (d ? `<button data-way="${d.slice(0, -1)}" aria-pressed="${d.slice(0, -1) == s.td}" aria-label="번호를 ${d.at(-1)} 쪽에">${d.at(-1)}</button>` : `<button data-way="auto" aria-label="번호를 겹치지 않는 쪽에">자동</button>`)).join("")}</div><p class="n">번호를 끌면 방향과 길이가 바뀌어요.</p>` : ""}`;
};

/* 이 역에 급행이 서는지 */
const expressHere = (s: Station) => {
  const E = expressAt(s);
  return E.length
    ? `<h3>급행</h3>${E.map(({ e, on, end }) => checkField(`exon-${e.id}`, `${esc(e.ko) || "급행"} 정차${end ? " (끝 역)" : ""}`, on, end)).join("")}`
    : "";
};

const signField = (l: Line) =>
  field("sign", "번호나 짧은 이름", l.sign || "", "text", `maxlength="12" placeholder="${esc(signOf(l))}"`);

/* 고른 꼭짓점에서 나누거나, 닫힌 선을 동그라미로 */
function pathTools(o: MapPath) {
  const v = app.vertex,
    cut = v != null && !o.closed && v > 0 && v < o.pts.length - 1;
  return cut || o.closed
    ? `<div class="bs">${cut ? button("cut", "여기서 구간 나누기") : button("circle", "동그라미로 만들기")}</div>${cut ? `<p class="n">나누면 한쪽만 건설 중으로 바꾸거나 지울 수 있어요.</p>` : ""}`
    : "";
}

/* 아이콘이 범례에 어떻게 나올지 */
const noteFields = (k: string) => {
  const n = iconNote(k);
  return `${checkField(`li-on-${k}`, "범례에 넣기", n.on)}<div class="g">${field(`li-ko-${k}`, "범례 이름", n.ko)}${field(`li-en-${k}`, "영문", n.en)}</div>`;
};

function lineHtml(l: Line) {
  return `<h2>노선</h2>${field("ko", "노선 이름", l.ko)}${field("en", "영문 이름", l.en)}${field("color", "노선 색", l.color, "color")}${swatches}<div class="f" style="font-size:13px;color:var(--ink2)">선 모양</div>${segmented("sty", l.sty || "solid", LINE_STYLES, 3)}<p class="n">일반철도는 점선이나 철도 무늬, 광역철도는 두 줄로 구분해 보세요. 속 점선은 선 안에 연한 토막이, 속 연하게는 진한 테두리 안에 연한 색이 들어가요. 범례에도 같은 모양으로 나와요.</p>${l.sty == "inlay" ? `${rangeField("iw", "속 점선 굵기(%)", l.iw ?? 62, 10, 90)}${rangeField("io", "속 점선 진하기(%)", l.io ?? 50, 10, 100)}<div class="bs">${button("inthin", "가늘고 또렷하게")}${button("insoft", "굵고 연하게")}</div>` : ""}${rangeField("w", "굵기", l.w, 3, 40)}${(l.sty || "solid") == "solid" ? checkField("ring", "작은 역을 노선 색 고리로", l.ring) : ""}${checkField("wip", "노선 전체가 건설 중", l.wip)}${l.wip ? wipField() : ""}${checkField("leg", "범례에 넣기", l.leg)}<h3>노선 번호</h3>${signField(l)}${segmented("sf", l.sf || "disc", SIGN_FORMS, 2)}${l.sf == "ring" || l.sf == "box" ? checkField("sc", "글자도 노선 색으로", l.sc) : ""}<div class="bs">${button("signs", "노선 끝에 번호 달기")}${button("sign", "눌러서 놓기")}${button("nametag", "번호와 이름표 놓기")}</div><p class="n">띄어쓰기를 넣으면 두 줄로 나와요.</p>${thruHtml(pathsOf(l))}${expressList(pathsOf(l))}<div class="bs">${button("drawline", "이 노선 그리기", "k")}${button("del", "노선 삭제", "d")}</div>`;
}

/* 건설 중인 구간의 색. 지도 전체에 함께 적용된다 */
const wipField = () => checkField("wipc", "건설 중을 노선 색으로 (지도 전체)", app.map.wipc);

const lineChip = (l: Line) => `<i class="chip" style="background:${chipStyle(l)}"></i>${esc(l.ko)}`;

/* 나란히 달리는 노선의 순서. 사이의 단추를 누르면 양옆이 바뀐다 */
const orderRow = (what: string, lines: Line[]) =>
  `<div class="ord">${lines
    .map(
      (l, i) =>
        (i
          ? `<button ${what} data-from="${esc(lines[i - 1].id)}" data-to="${esc(l.id)}" title="자리 바꾸기" aria-label="${esc(lines[i - 1].ko)}, ${esc(l.ko)} 자리 바꾸기">⇄</button>`
          : "") + `<span>${lineChip(l)}</span>`,
    )
    .join("")}</div>`;

const ORDER_NOTE = `<p class="n">왼쪽이나 위에 있는 노선부터예요. ⇄를 누르면 양옆 노선의 자리가 바뀌어요.</p>`;

const ordersHtml = (O: Order[]) =>
  O.length
    ? `<h3>나란한 노선 순서</h3>${O.map(({ c, lines }) => orderRow(`data-swap="${c}"`, lines)).join("")}${ORDER_NOTE}`
    : "";

/* 역에 모인 노선의 순서. 바로 보이게 역 이름보다 앞에 둔다 */
function stationOrder(s: Station) {
  const C = cellsOf(s);
  if (mirrored(s)) C.reverse();
  return C.length > 1
    ? `<h3>칸 순서</h3>${orderRow("data-cell", C)}<p class="n">지도에서 역 곁의 색을 끌어 옮겨도 돼요. 나란히 달리는 노선은 함께 달리는 길에서도 자리가 바뀌어요.</p>`
    : ordersHtml(ordersAt(s));
}

/* 지나는 노선이 여럿일 때: 서지 않고 지나치는 노선 */
function stopsHtml(s: Station) {
  const on = linesOf(s),
    L = [...on, ...nearLines(s)];
  if (L.length < 2) return "";
  return `<h3>서는 노선</h3><div class="ics">${L.map((l) => `<button class="b" data-stop="${esc(l.id)}" aria-pressed="${on.includes(l) && !s.skip?.includes(l.id)}">${lineChip(l)}</button>`).join("")}</div>`;
}

function vertexFields(o: MapPath) {
  const v = app.vertex != null ? o.pts[app.vertex] : undefined,
    r = v ? v[2] || 0 : Math.max(...o.pts.map((p) => p[2] || 0)),
    /* 큰 선은 크게 굽힐 수 있게, 가장 긴 변의 절반까지 */
    most = Math.max(
      ...segsOf(o).map(([i, j]) => Math.hypot(o.pts[i][0] - o.pts[j][0], o.pts[i][1] - o.pts[j][1])),
    ),
    max = Math.max(120, Math.ceil(r), Math.ceil(most / 2));
  return (
    rangeField("r", v ? "이 모서리 둥글기" : "모든 모서리 둥글기", r, 0, max) +
    (v
      ? `<div class="g">${field("vx", "X", round1(v[0]), "number")}${field("vy", "Y", round1(v[1]), "number")}</div>`
      : `<p class="n">흰 네모를 누르면 모서리 하나만 고쳐요.</p>`)
  );
}

const EYE =
  '<svg class="i" viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

const LOCK = '<svg class="i" viewBox="0 0 24 24"><path d="M5 11h14v10H5zM8 11V7a4 4 0 018 0v4"/></svg>';

const UPI = '<svg class="i" viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg>';

const DNI = '<svg class="i" viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg>';

export function drawPanel() {
  document
    .querySelectorAll<HTMLElement>("#tabs button")
    .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab == app.tab)));
  let h: string;
  if (app.tab == "line")
    h =
      app.map.lines
        .map(
          (l, i) =>
            `<div class="row ${isSel("line", l.id) ? "cur" : ""}"><button class="m" data-line="${esc(l.id)}"><i class="chip" style="background:${chipStyle(l)}"></i><span><b>${esc(l.ko) || "이름 없음"}</b><small>${esc(l.en)}</small></span></button><button class="q" data-mv="${i},-1" aria-label="위로" ${i ? "" : "disabled style=opacity:.2"}>${UPI}</button><button class="q" data-mv="${i},1" aria-label="아래로" ${i < app.map.lines.length - 1 ? "" : "disabled style=opacity:.2"}>${DNI}</button></div>`,
        )
        .join("") +
      `<div class="bs">${button("newline", "새 노선 그리기", "k")}</div><p class="n">아래에 있는 노선이 겹칠 때 위에 그려져요. 범례도 이 순서를 따라요.</p>`;
  else if (app.tab == "layer")
    h =
      LAYERS.map(
        ([k, l]) =>
          `<div class="row"><span class="m">${l}</span><button class="q ${visible[k] === false || (k == "leg" && !app.map.legend.on) ? "off" : ""}" data-vis="${k}" aria-label="${l} 보이기" title="보이기">${EYE}</button><button class="q ${locked[k] ? "" : "off"}" data-lock="${k}" aria-label="${l} 잠그기" title="잠그기">${LOCK}</button></div>`,
      ).join("") +
      `<p class="n">잠그면 지도에서 눌러도 골라지지 않아요. 숨긴 레이어는 내보낸 그림에서도 빠져요.</p>`;
  else h = propsHtml();
  $("#body").innerHTML = h;
}

export function drawToolStrip() {
  const a = $("#act");
  const n = app.tool == "sel" ? app.sel.filter((s) => s.t == "st").length : 0;
  a.hidden = !(app.draft && !app.draft.rect) && n < 2 && !app.gather && !app.linking;
  if (!app.draft && !a.hidden)
    a.innerHTML =
      (n > 1 ? `<button data-a="merge">역 ${n}개를 하나로 합치기</button>` : "<i></i>") +
      (app.gather || app.linking ? `<button data-a="ungather">취소</button>` : "");
  if (app.draft && !a.hidden)
    a.innerHTML =
      (app.draft.pts.length > 1 ? `<button data-a="fin">그리기 끝내기</button>` : "<i></i>") +
      `${app.draft.k == "line" && app.map.stations.length ? `<button data-a="pass" aria-pressed="${!!app.draft.pass}">역에 안 서기</button>` : ""}<button data-a="cancel">취소</button>`;
  const s = $("#strip");
  s.hidden = app.tool != "line" && app.tool != "ico";
  if (!iconKinds().includes(app.iconKind)) app.iconKind = "air";
  if (app.tool == "ico")
    s.innerHTML =
      iconKinds()
        .map((k) => `<button data-ico="${k}" aria-pressed="${k == app.iconKind}">${iconLabel(k)}</button>`)
        .join("") + `<button data-a="logo">+ 로고 올리기</button>`;
  if (app.tool == "ico") {
    const b = s.querySelector<HTMLElement>("[aria-pressed=true]");
    if (b) s.scrollLeft = b.offsetLeft - (s.clientWidth - b.offsetWidth) / 2;
  }
  if (app.tool == "line")
    s.innerHTML =
      app.map.lines
        .map(
          (l) =>
            `<button data-line="${esc(l.id)}" aria-pressed="${l.id == app.lineId}"><i style="background:${chipStyle(l)}"></i>${esc(l.ko)}</button>`,
        )
        .join("") + `<button data-a="newline">+ 새 노선</button>`;
}

export function refresh() {
  draw();
  drawPanel();
  drawToolStrip();
  $("#mapName").textContent = app.map.name;
  updateUndoButtons();
  const one = app.tool == "sel" && !app.gather && !app.linking && onlySelected("st");
  $("#hint").textContent =
    app.linking && app.tool == "sel"
      ? "이을 다른 역을 누르세요"
      : app.gather && app.tool == "sel"
        ? "합칠 역을 차례로 누르세요. 다시 누르면 빠져요"
        : one && cellsOf(one).length > 1
          ? "색을 끌면 노선 순서가 바뀌고, 십자 화살표를 끌면 노선과 함께 옮겨요"
          : one && linesOf(one).length
            ? "십자 화살표를 끌면 지나는 노선과 함께 옮겨요"
            : app.tool == "sel" && onlySelected("ex")
              ? "작은 동그라미를 누르면 서는 역이 바뀌고, 선을 끌면 간격이 바뀌어요"
              : app.tool == "sel" && onlySelected("leg") && !itemOf()
                ? "항목을 한 번 더 누르면 그것만 옮기고 고칠 수 있어요"
                : app.draft && app.tool == "line"
                  ? `마지막 점을 한 번 더 누르면 끝나요${matchMedia("(hover: hover)").matches ? ". Alt를 누른 채 찍으면 지나는 역에 서지 않아요" : ""}`
                  : HINT[app.tool] || "";
  document
    .querySelectorAll<HTMLElement>("[data-tool]")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool == app.tool)));
}

let editing = false;

/* 고치기 시작할 때 선 위에 있던 역들 */
let editR: Rider[] = [];

$("#body").addEventListener("focusin", () => (editing = false));

const beginEdit = () => {
  if (!editing) {
    commit();
    editing = true;
    editR = riders();
  }
};

$("#body").addEventListener("input", (e) => {
  const i = e.target as HTMLInputElement,
    k = i.dataset.f;
  if (!k) return;
  const v = i.type == "checkbox" ? i.checked : i.type == "number" || i.type == "range" ? +i.value : i.value,
    out = $(`[data-out="${CSS.escape(k)}"]`);
  if (out) out.textContent = String(v);
  if (k == "o-under") {
    if (app.underlay) app.underlay.o = Number(v);
    draw();
    return;
  }
  if (k.startsWith("o-")) {
    options[k.slice(2) as keyof typeof options] = Boolean(v);
    return;
  }
  const li = /^li-(ko|en|on|z|c)-(.+)$/.exec(k);
  if (li) {
    beginEdit();
    setNote(li[2], li[1] == "on" ? { off: !v } : { [li[1]]: v });
    draw();
    scheduleSave();
    return;
  }
  if (k.startsWith("thc-")) {
    beginEdit();
    tintThru(k.slice(4), String(v));
    i.dataset.f = "thc-" + v;
    draw();
    scheduleSave();
    return;
  }
  if (k == "wipc") {
    /* 어디서 바꾸든 지도 전체의 설정이다 */
    beginEdit();
    if (v) app.map.wipc = true;
    else delete app.map.wipc;
    draw();
    scheduleSave();
    return;
  }
  const one = k == "rot" ? onlySelected("st") : null;
  if (one) {
    beginEdit();
    tilt(one, Number(v));
    draw();
    scheduleSave();
    return;
  }
  const tr = /^tr([tch])-(\d+)$/.exec(k);
  if (tr) {
    const t = onlySelected("st")?.tr?.[+tr[2]];
    if (!t) return;
    beginEdit();
    if (tr[1] == "h") v ? (t.h = true) : delete t.h;
    else t[tr[1] as "t" | "c"] = String(v);
    draw();
    scheduleSave();
    return;
  }
  const ex = /^ex(st|on)-(.+)$/.exec(k);
  if (ex) {
    const e = ex[1] == "st" ? onlySelected("ex") : app.map.express.find((e) => e.id == ex[2]),
      id = ex[1] == "st" ? ex[2] : app.sel[0]?.id;
    if (!e || !id) return;
    beginEdit();
    e.stops = [...e.stops.filter((x) => x != id), ...(v ? [id] : [])];
    draw();
    scheduleSave();
    return;
  }
  const e1 = onlySelected("ex");
  if (e1 && k == "exgap") {
    beginEdit();
    e1.off = Math.sign(e1.off) * Number(v);
    draw();
    scheduleSave();
    return;
  }
  const g = onlySelected("leg");
  if (g && (k == "lg-fill" || k == "lg-color" || (k == "h" && !i.value))) {
    beginEdit();
    const x = g.add?.find((x) => x.id == app.leg);
    if (k == "h") delete g.h;
    else if (k == "lg-fill") v ? delete g.bg : (g.bg = "none");
    else if (x) x.color = String(v);
    draw();
    scheduleSave();
    return;
  }
  if (g && k == "s" && g.h) {
    /* 손으로 맞춘 범례는 테두리도 함께 커진다 */
    beginEdit();
    const z = Number(v) / g.s;
    g.w = round1(g.w * z);
    g.h = round1(g.h * z);
  }
  if (i.type == "number" && (!i.value || !Number.isFinite(v))) return;
  beginEdit();
  const s = app.sel[0],
    path = onlySelected("path"),
    /* 입력칸 이름(data-f)이 곧 고칠 속성 이름이다 */
    o = (s ? getItem(s) : app.map) as unknown as Record<string, unknown>;
  if (path && k == "r") {
    const o = path,
      v = Number(i.value);
    const only = app.vertex;
    o.pts
      .flatMap((p, i) =>
        only != null && i != only
          ? []
          : /* 함께 달리는 노선은 모서리도 같이 굽는다 */
            [
              p,
              ...twins(o, p).flatMap(([id, j]) => {
                const q = pathOf(id)!;
                return q !== o && q.k == "line" && together(o, i, q, j) ? [q.pts[j]] : [];
              }),
            ],
      )
      .forEach((p) => {
        if (v) p[2] = v;
        else p.length = 2 as Point["length"];
      });
    ride(editR);
  } else if (path && app.vertex != null && (k == "vx" || k == "vy")) {
    const o = path,
      v = Number(i.value),
      q = o.pts[app.vertex],
      n = [k == "vx" ? v : q[0], k == "vy" ? v : q[1]];
    for (const [id, j] of [...twins(o, q), [o.id, app.vertex] as const]) {
      const w = pathOf(id)!.pts[j];
      w[0] = n[0];
      w[1] = n[1];
    }
    ride(editR);
  } else if (k == "sign") {
    const l = s?.t == "ico" ? signLine(getItem(s)!.kind) : s?.t == "line" ? getItem(s) : null;
    if (l) l.sign = String(v).trim();
  } else if (!s && (k == "w" || k == "h")) {
    if (Number(v) < 200 || Number(v) > 8000) return;
    o[k] = v;
  } else {
    if (k == "w" && Number(v) <= 0) return;
    o[k] = v;
    if (k == "closed") ride(editR);
  }
  if (!s && k == "name") $("#mapName").textContent = String(v);
  draw();
  scheduleSave();
});

$("#body").addEventListener("change", (e) => {
  const i = e.target as HTMLInputElement | HTMLSelectElement;
  if (["checkbox", "range", "color", "select-one"].includes(i.type)) editing = false;
  if (i.id == "f-addtr") {
    if (i.value) addTransfer(i.value);
    return;
  }
  if (i.id == "f-addthru") {
    if (i.value) addThru(i.value);
    return;
  }
  if (i.id == "f-along" && i.value) {
    const p = onlySelected("path");
    if (p) addAlong(p, i.value);
    return;
  }
  if (["wip", "row", "lg-fill", "rot"].includes(i.dataset.f || "")) drawPanel();
  if (i.dataset.f == "bw" && onlySelected("path")) drawPanel();
  if (onlySelected("ex") && ["a", "b"].includes(i.dataset.f || "")) {
    editing = false;
    drawPanel();
  }
  if (i.dataset.f == "line") {
    app.lineId = i.value;
    drawPanel();
  }
});
