import type { MetroMap } from "./types";
import { parseMap } from "./load";
import { PALETTE, uid } from "./util";
import map from "./pohang.json";

/** 내장된 지도: 포항시 가상철도. 편집 파일로 내보낸 그대로라, 바꾸려면 파일만 갈아 끼우면 된다. */
export const pohang = (): MetroMap => parseMap(map);

export function blank(): MetroMap {
  return {
    v: 2,
    name: "새 노선도",
    w: 1600,
    h: 1200,
    bg: "#FFFFFF",
    lines: [{ id: uid(), ko: "1호선", en: "Line 1", color: PALETTE[0], w: 13, leg: true }],
    paths: [],
    stations: [],
    arrows: [],
    logos: [],
    icons: [],
    labels: [],
    express: [],
    links: [],
    legend: { on: true, x: 40, y: 40, w: 320, s: 0.7 },
  };
}
