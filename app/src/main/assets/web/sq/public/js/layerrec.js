// Record a console layer: press Sel on the console on each strip of the layer, in order. The app saves that order.
import { S, G, el, api, toast, on } from "./core.js";

const KIND = [[/^\/ch\/(\d+)$/, "ch"], [/^\/fxrtn\/(\d+)$/, "fxr"], [/^\/mtx\/(\d+)$/, "mtx"], [/^\/dca\/(\d+)$/, "dca"]];
// Strip paths to the layer text: "/ch/01", "/ch/02", "", "/bus/13" -> "ch1-2, -, fx1".
export function stripsText(list) {
  const tok = list.map((b) => {
    if (!b) return ["-", 0];
    if (b === "/main/st") return ["lr", 0];
    const m = /^\/bus\/(\d+)$/.exec(b);
    if (m) { const n = +m[1], aux = (G.caps && G.caps.aux) || 12; return n > aux ? ["fx", n - aux] : ["aux", n]; }
    for (const [re, k] of KIND) { const r = re.exec(b); if (r) return [k, +r[1]]; }
    return null;
  }).filter(Boolean);
  const out = [];
  for (let i = 0; i < tok.length;) {
    const [k, n] = tok[i]; let j = i;
    if (n) while (j + 1 < tok.length && tok[j + 1][0] === k && tok[j + 1][1] === tok[j][1] + 1) j++;
    out.push(!n ? k : j > i ? `${k}${n}-${tok[j][1]}` : `${k}${n}`);
    i = j + 1;
  }
  return out.join(", ");
}

let open = null;
// li: layer index (A = 0). done(text) runs after a save.
export async function recordLayer(li, done) {
  if (open) open();
  const L = await api("/api/layers");
  const defs = L.defs.map((d) => ({ ...d }));
  while (defs.length < 6) defs.push({ name: "ABCDEF"[defs.length], strips: "" });
  const name = defs[li].name || "ABCDEF"[li];
  const list = [];
  const bar = el("div", "recbar"), head = el("div", "rechead"), chips = el("div", "recchips"), btns = el("div", "row");
  head.append(el("b", null, `Recording layer ${name}`),
    el("span", "note", " Show this layer on the console, then press Sel on each fader from left to right. Tap Blank for an empty fader."));
  const draw = () => {
    chips.innerHTML = "";
    list.forEach((b, i) => chips.append(el("span", "pill" + (b ? "" : " dim"), `${i + 1} ${b ? S.get(b + "/config/name") || b.slice(1) : "—"}`)));
    if (!list.length) chips.append(el("span", "note", "Waiting for Sel…"));
    chips.scrollLeft = chips.scrollWidth;
  };
  const blank = el("button", null, "Blank"), undo = el("button", null, "Undo"), save = el("button", "primary", "Save"), cancel = el("button", null, "Cancel");
  blank.onclick = () => { list.push(""); draw(); };
  undo.onclick = () => { list.pop(); draw(); };
  let last = ["", 0];
  const off = on("/-stat/selpress", (v) => {
    const b = String(v || "").split("|")[1];
    if (!b) return;
    const now = performance.now();
    if (b === last[0] && now - last[1] < 350) return; // one press can send the message twice
    last = [b, now];
    if (list.length >= 32) { toast("A layer has at most 32 faders", true); return; }
    list.push(b); draw();
  });
  const close = () => { off(); bar.remove(); open = null; };
  cancel.onclick = close;
  save.onclick = async () => {
    while (list.length && !list[list.length - 1]) list.pop();
    defs[li].strips = stripsText(list);
    try {
      await api("/api/layers", { defs });
      toast(`Layer ${name} saved: ${defs[li].strips || "empty"}`);
      close();
      if (done) done(defs[li].strips);
    } catch (e) { toast(e.message, true); }
  };
  btns.append(blank, undo, save, cancel);
  bar.append(head, chips, btns);
  document.body.append(bar);
  open = close;
  draw();
  if (G.meta && G.meta.mock) { // demo: the simulator presses Sel on inputs 1-8
    for (let i = 0; i < 8 && open === close; i++) { await new Promise((r) => setTimeout(r, 400)); api("/api/sim/desk", { sel: i }).catch(() => {}); }
  }
}
