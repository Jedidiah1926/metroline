/** 화면에 늘 있는 요소를 찾는다. */
export const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s) as T;

export const svg = $<SVGSVGElement>("#map");
