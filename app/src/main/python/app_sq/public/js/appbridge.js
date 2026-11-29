// Android app (MixDeck APK): switch console family and check for updates.
import { el } from "./core.js";

export function appBlock() {
  const A = window.MixDeckApp;
  if (!A) return null;
  const sec = el("div", "sec"); sec.append(el("h2", null, "App"));
  const cur = A.current(), seg = el("div", "seg");
  for (const [k, t] of [["x32", "X32 / M32 / TF1"], ["sq", "Allen & Heath SQ"]]) {
    const b = el("button", cur === k ? "on" : "", t);
    b.onclick = () => { if (k !== cur) A.switchTo(k); };
    seg.append(b);
  }
  const up = el("button", null, "Check for updates");
  up.onclick = () => A.checkUpdate();
  const r = el("div", "row"); r.append(el("span", "note", "Console"), seg, up);
  sec.append(r, el("p", "note", `Version ${A.version()}. Switching restarts the app.`));
  return sec;
}
