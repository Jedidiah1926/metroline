import type { Point, Vec } from "./types";
export const uid = () => Math.random().toString(36).slice(2, 9);

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

export const FONT = "Pretendard, Inter, 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

export const PALETTE = [
  "#D52B2B",
  "#FD9A28",
  "#F2C500",
  "#55D62A",
  "#1E8E4E",
  "#16A79D",
  "#3BA4E8",
  "#2350C4",
  "#7B49C9",
  "#FFA9F2",
  "#C2187A",
  "#8A5A2B",
  "#6B747D",
  "#111111",
];

/** 두 색을 섞는다. t가 1이면 b. */
export const mix = (a: string, b: string, t: number) =>
  "#" +
  [1, 3, 5]
    .map((i) => {
      const [x, y] = [a, b].map((c) => parseInt(c.slice(i, i + 2), 16));
      return Math.round(x + (y - x) * t)
        .toString(16)
        .padStart(2, "0");
    })
    .join("");

export const numOr = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);

export const hexOr = (v: unknown, d: string) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : d);

export const wrapAngle = (a: number) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);

export const round1 = (v: number) => Math.round(v * 10) / 10;
export const round2 = (v: number) => Math.round(v * 100) / 100;

export const roundVec = (v: Vec): Vec => [round1(v[0]), round1(v[1])];

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** 둥글기가 있을 때만 셋째 값을 넣는다. */
export const point = (x: number, y: number, r?: number): Point => (r ? [x, y, r] : [x, y]);
