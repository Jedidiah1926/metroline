import { $ } from "./dom";

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(t: string) {
  const e = $("#toast");
  e.textContent = t;
  e.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => e.classList.remove("on"), 2600);
}
