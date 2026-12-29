import type { ICONS } from "./icons";

/** 지도 좌표. */
import type { Haul } from "./haul";

export type Vec = [x: number, y: number];
/** 노선이나 땅의 꼭짓점. 셋째 값은 모서리 둥글기. */
export type Point = [x: number, y: number, radius?: number];
/** 그리는 중에 맞춰진 점. hit은 무언가에 붙었음을, close는 첫 점에 닿았음을 뜻한다. */
export type SnapPoint = Point & {
  hit?: boolean;
  close?: boolean;
  /** 옆으로 비켜 그린 노선에 붙었을 때, 저장할 자리에서 보이는 자리까지 */
  o?: Vec;
  /** 다른 노선을 따라갈 때 그 사이의 꼭짓점 */
  via?: Point[];
  /** 앞 점에서 여기까지는 역에 서지 않고 지나간다 */
  ns?: boolean;
};

export type Align = "start" | "middle" | "end";
export type LineStyle = "solid" | "dash" | "rail" | "twin" | "inlay" | "pale";
export type PathKind = "line" | "area" | "river" | "border";
export type Marker = "dot" | "ring" | "cap" | "bar";
/** 환승통로의 모양: 흰 대롱, 속이 비치는 대롱, 가는 실선, 동그란 점선, 짧은 점선, 굵고 촘촘한 점선 */
export type LinkStyle = "bar" | "open" | "solid" | "dot" | "dash" | "tick";
/** 노선 번호의 모양: 색을 채운 동그라미와 네모, 흰 바탕에 색 테두리를 두른 동그라미와 네모 */
export type SignForm = "disc" | "block" | "ring" | "box";
export type BuiltinIcon = keyof typeof ICONS;

export interface Line {
  id: string;
  ko: string;
  en: string;
  color: string;
  w: number;
  sty?: LineStyle;
  /** 작은 역을 노선 색 고리로 그릴지 */
  ring?: boolean;
  /** 노선 전체가 건설 중인지 */
  wip?: boolean;
  /** 동그라미 안에 쓸 번호나 짧은 이름. 없으면 노선 이름에서 딴다 */
  sign?: string;
  /** 번호의 모양. 없으면 색을 채운 동그라미 */
  sf?: SignForm;
  /** 흰 바탕의 번호에서 글자도 노선 색으로 쓸지 */
  sc?: boolean;
  /** 속 점선의 굵기와 진하기. 백분율 */
  iw?: number;
  io?: number;
  /** 범례에 넣을지 */
  leg: boolean;
}

export interface MapPath {
  id: string;
  k: PathKind;
  /** k가 "line"일 때 속한 노선 id */
  line?: string;
  name?: string;
  color?: string;
  w?: number;
  pts: Point[];
  closed: boolean;
  /** 이 구간만 건설 중인지 */
  wip?: boolean;
  /** 함께 달리는 다른 선을 이 선의 오른쪽(1)이나 왼쪽(-1)에 두기로 정한 것 */
  side?: Record<string, number>;
  /** 이 구간으로 직통하는 노선들. 노선 id나 색 */
  thru?: string[];
  /** 땅과 물의 테두리 색과 굵기. 굵기가 없으면 긋지 않는다 */
  bd?: string;
  bw?: number;
}

export interface Station {
  id: string;
  /** 환승 캡슐이면 점이 여러 개 */
  pts: Point[];
  mk: Marker;
  ko: string;
  en: string;
  koSub: string;
  enSub: string;
  /** 캡슐의 점들을 차례로가 아니라 가까운 것끼리 갈래로 잇는다 */
  fk?: boolean;
  /** 빨간 안내문 */
  note: string;
  size: number;
  al: Align;
  /** 첫 점에서 글자까지의 거리 */
  dx: number;
  dy: number;
  bold?: boolean;
  /** 이름의 기울기. 도 단위 */
  rot?: number;
  /** 이름 옆 아이콘: 기본 아이콘 이름이나 로고 id */
  ic?: string[];
  /** 지나지만 서지 않는 노선 */
  skip?: string[];
  /** 역 자리를 지나지는 않지만 옆에서 함께 서는 노선들 */
  join?: string[];
  /** 노선의 칸 순서를 직접 정했을 때 */
  ord?: string[];
  /** 짧은 선과 번호로만 알려 주는 환승 노선 */
  tr?: Transfer[];
  /** 그 번호를 둘 방위와, 짧은 선의 길이. 길이가 없으면 알아서 정한다 */
  td?: string;
  tl?: number;
}

/** 지도에 그리지 않은 환승 노선 하나. */
export interface Transfer {
  /** 번호나 이름, 색 */
  t: string;
  c: string;
  /** 번호 쪽에만 선을 긋는다 */
  h?: boolean;
}

export interface Arrow {
  id: string;
  x: number;
  y: number;
  rev: boolean;
  /** 여러 노선이 나란할 때 어느 노선의 화살표인지 */
  line?: string;
}

export interface Icon {
  id: string;
  /** 기본 아이콘 이름, 로고 id("u-…"), 또는 노선 번호("n-" 뒤에 노선 id) */
  kind: string;
  x: number;
  y: number;
  size: number;
  color: string;
}

/** 직접 올린 로고. ar은 가로세로 비율. */
export interface Logo {
  id: string;
  name: string;
  src: string;
  ar: number;
}

export interface Label {
  id: string;
  ko: string;
  en: string;
  x: number;
  y: number;
  size: number;
  color: string;
  al: Align;
  it: boolean;
  wt: number;
  /** 기울기. 도 단위 */
  rot?: number;
  /** 앞에 붙일 번호의 노선 id */
  n?: string;
  /** 둘째 줄의 크기. 백분율 */
  es?: number;
}

export interface Legend {
  on: boolean;
  x: number;
  y: number;
  w: number;
  s: number;
  /** 몇 단으로 나눌지 */
  cols?: number;
  /** 노선 번호와 가로 선으로 촘촘하게 보일지 */
  row?: boolean;
  /** 아이콘 종류마다 범례에 쓸 말. 없으면 기본 이름으로 넣는다 */
  ic?: Record<string, IconNote>;
  /** 손으로 정한 높이. 내용이 더 크면 내용을 따른다 */
  h?: number;
  /** 항목의 순서. 여기 없는 항목은 원래 이웃 옆에 들어간다 */
  ord?: string[];
  /** 자유롭게 놓은 항목의 자리. 범례의 왼쪽 위에서부터, 크기(s)를 곱하기 전 값 */
  at?: Record<string, Vec>;
  /** 직접 넣은 항목 */
  add?: LegendMark[];
  /** 바탕색, 테두리 색과 굵기. 바탕이 "none"이면 비운다 */
  bg?: string;
  bd?: string;
  bw?: number;
  /** 상자 모서리의 둥글기 */
  r?: number;
}
/** 범례 항목 하나를 고친 내용. 아이콘은 그 종류, 노선은 "l-"+id, 직접 넣은 것은 "x-…"로 찾는다. */
export interface IconNote {
  ko?: string;
  en?: string;
  off?: boolean;
  /** 크기 배율 */
  z?: number;
  /** 글자 색 */
  c?: string;
}
export interface LegendMark {
  /** "x-…" */
  id: string;
  /** 글자 앞의 그림: 없음, 환승역, 작은 역, 선, 네모 또는 아이콘 종류 */
  sym: string;
  color: string;
}

/** 본선 옆을 나란히 달리는 급행. 정차역마다 작은 고리를 그린다. */
export interface Express {
  id: string;
  /** 붙어 있는 구간(MapPath)의 id */
  path: string;
  ko: string;
  en: string;
  color: string;
  w: number;
  /** 본선과의 간격. 나아가는 방향의 오른쪽이 +, 왼쪽이 - */
  off: number;
  /** 다니는 구간의 두 끝 역. 없으면 선의 끝까지 */
  a?: string;
  b?: string;
  /** 서는 역들. 끝 역은 적지 않아도 선다 */
  stops: string[];
}

/** 이름이 다른 두 역을 잇는 환승통로. */
export interface Link {
  id: string;
  /** 두 역의 id */
  a: string;
  b: string;
  k: LinkStyle;
  /** 점선의 색 */
  color: string;
  /** 굵기. 없으면 역 크기에 맞춘다 */
  w?: number;
  /** 대롱의 검은 테두리 굵기. 없으면 역 크기에 맞춘다 */
  e?: number;
}

/** 저장하고 내보내는 지도 전체. */
export interface MetroMap {
  v: 2;
  name: string;
  w: number;
  h: number;
  bg: string;
  /** 역 이름 둘레에 바탕색 테두리를 둘러 선 위에서도 읽히게 할지 */
  halo?: boolean;
  /** 건설 중인 구간을 회색 대신 노선 색으로 그릴지 */
  wipc?: boolean;
  /** 역 이름의 굵기. 없으면 700 */
  nw?: number;
  /** 환승역 안의 색 점 크기. 백분율 */
  dz?: number;
  lines: Line[];
  paths: MapPath[];
  stations: Station[];
  arrows: Arrow[];
  icons: Icon[];
  logos: Logo[];
  labels: Label[];
  legend: Legend;
  express: Express[];
  links: Link[];
}

/** 고를 수 있는 것의 종류와 그 내용. */
export interface Items {
  st: Station;
  arr: Arrow;
  lab: Label;
  ico: Icon;
  path: MapPath;
  line: Line;
  leg: Legend;
  ex: Express;
  lk: Link;
}
export type ItemKind = keyof Items;
export type Selection = { [K in ItemKind]: { t: K; id: string } }[ItemKind];

export type Tool = "sel" | "hand" | "line" | "st" | "arr" | "area" | "river" | "border" | "lab" | "ico";
export type Tab = "prop" | "line" | "layer";
export type Layer = "leg" | "lab" | "st" | "ico" | "arr" | "line" | "border" | "geo";

export interface View {
  x: number;
  y: number;
  k: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 그리는 중인 선이나 땅. */
export interface Draft {
  k: PathKind;
  line?: string;
  color?: string;
  pts: SnapPoint[];
  rect?: boolean;
  closed?: boolean;
  /** 이어서 그리는 기존 구간 */
  ext?: string;
  rev?: boolean;
  /** 새로 그리는 곳 전체가 역에 서지 않는지, 닫는 구간만 그런지 */
  pass?: boolean;
  shut?: boolean;
}

/** 화면에 그릴 글자 한 줄. */
export interface TextRun {
  t: string;
  s: number;
  w: number;
  c: string;
  x: number;
  y: number;
  a?: Align;
  i?: boolean;
  /** 기울기와 그 중심 */
  rot?: Turn;
  /** 글자 둘레를 두르는 색 */
  o?: string;
}

/** 기울기(도)와 그 중심. */
export interface Turn {
  a: number;
  x: number;
  y: number;
}

/** 기울어 있을 수 있는 네모. 좌표는 기울이기 전의 것 */
export interface Slab extends Box {
  rot?: Turn;
}

/** 어떤 점이 선의 어디에 붙어 있는지. i·j·t는 꺾은선 기준, v·u는 둥근 모서리 기준. */
export interface Hit {
  x: number;
  y: number;
  d: number;
  q: MapPath;
  i: number;
  j: number;
  t: number;
  ang: number;
  v?: number | null;
  u?: number;
}

export interface Anchor extends Pick<Hit, "i" | "j" | "t" | "v" | "u"> {
  id: string;
  /** 기억할 때의 자리 */
  o: Vec;
}

/** 선을 따라 움직이는 역이나 화살표. */
export interface Rider {
  p: Vec;
  h: Anchor[];
  set(map: MetroMap, to: Vec): void;
}

export type VertexRef = [pathId: string, index: number];

/** 끌기를 시작할 때 고른 것과 그때의 값. */
export interface Grabbed {
  s: Selection;
  v: Items[ItemKind];
}

interface DragBase {
  /** 누른 화면 좌표와 지도 좌표 */
  c: Vec;
  p: Vec;
  v0: View;
  moved: boolean;
  e: PointerEvent;
  /** 끌기 전 지도(되돌리기용) */
  pre?: string;
  click?: boolean;
  pick?: Selection;
  add?: boolean;
}
export type Drag = DragBase &
  (
    | { t: "pan" | "tool"; rect?: boolean }
    | { t: "vert"; g: Vec; tip?: boolean; q: string; i: number; tw: VertexRef[]; R: Rider[] }
    | { t: "mid"; g: Vec; q: string; i: number }
    | {
        t: "seg";
        q: string;
        i: number;
        j: number;
        a: Point;
        b: Point;
        ta: VertexRef[];
        tb: VertexRef[];
        R: Rider[];
      }
    | { t: "whole"; q: string; o: Point[]; R: Rider[] }
    | { t: "dot"; i: number }
    /** 역을 지나는 노선과 함께 옮기는 중 */
    | { t: "haul"; h: Haul; was: Map<string, string> }
    /** 모서리 맞추기(i번째)나 펴기(-1) 단추를 누르는 중 */
    | { t: "align"; i: number }
    | {
        /** 환승역의 색을 끌어 순서를 바꾸는 중. x0, y는 첫 색의 자리, x는 끄는 색의 자리 */
        t: "order";
        /** 칩을 뒤집어 늘어놓았는지 */
        flip: boolean;
        i: number;
        ids: string[];
        now: string[];
        was: Map<string, string>;
        x0: number;
        y: number;
        x: number;
      }
    | { t: "txt" | "obj"; o: Grabbed[]; R: Rider[]; leg?: string }
    /** 환승 번호를 끌어 방향과 길이를 바꾸는 중 */
    | { t: "tr"; id: string }
    /** 급행선을 끌어 간격을 바꾸거나(side), 끝을 끌어 구간을 바꾸거나(a, b), 정차역을 누르는 중(stop) */
    | { t: "ex"; id: string; k: "side" | "a" | "b" | "stop"; st?: string }
    /** 범례 안의 항목을 옮기는 중 */
    | { t: "item"; k: string }
    /** 범례의 크기를 바꾸는 중. d는 잡은 쪽(n, s, e, w) */
    | { t: "size"; d: string; b: Box }
    | { t: "box"; b?: Box }
  );

/** 저장된 지도 한 건. */
export interface SavedMap {
  name: string;
  json: string;
  updatedAt: number;
  deleted?: boolean;
}

/** Claude 안에서 열었을 때만 있는 저장·다운로드 기능. */
export interface ClaudeUser {
  id(): Promise<string | null>;
}
export interface ClaudeCollection {
  get(): Promise<{ docs: { id: string; data(): Partial<SavedMap> }[] }>;
  doc(id: string): { set(value: SavedMap): Promise<unknown> };
}
export interface ClaudeDb {
  collection(path: string): ClaudeCollection;
}
export interface ClaudeDownloads {
  save(file: { filename: string; data: string | Blob }): Promise<unknown>;
}

declare global {
  interface Window {
    claude?: {
      use?(name: "db"): Promise<ClaudeDb | null>;
      use?(name: "user"): Promise<ClaudeUser | null>;
      use?(name: "downloads"): Promise<ClaudeDownloads | null>;
    };
  }
}
