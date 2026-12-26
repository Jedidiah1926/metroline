import { $ } from "./dom";

let openedBy: HTMLElement | null = null;

export function closePop() {
  $("#pop").hidden = true;
  openedBy = null;
}

export function openPop(btn: HTMLElement, html: string) {
  if (openedBy == btn) {
    closePop();
    return;
  }
  openedBy = btn;
  const p = $("#pop"),
    r = btn.getBoundingClientRect();
  p.innerHTML = html;
  p.hidden = false;
  p.style.top = r.bottom + 6 + "px";
  p.style.left = Math.max(10, Math.min(r.left, innerWidth - p.offsetWidth - 10)) + "px";
}
