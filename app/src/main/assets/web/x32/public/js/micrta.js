// Microphone RTA: the device microphone through Web Audio. Used by the RTA page and the EQ graph.
// Levels are dBFS of the microphone, not calibrated SPL.
import { G, el, store } from "./core.js";

export const micOk = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export const mic = { on: false, err: "", rate: 48000 };
let ctx = null, an = null, stream = null, buf = null, users = 0, starting = null, raf = 0;
const subs = new Set();
const ENBW = 10 * Math.log10(1.73); // Blackman window: power sum of a band reads this much high
// Web Audio gives |X|/N with a Blackman window: a full-scale sine reads -13.6 dB. CAL makes it read -3 dBFS (its RMS).
const CAL = -20 * Math.log10(0.5 * 0.42) - 3.01;

function tick() {
  raf = 0;
  if (!an) return;
  an.getFloatFrequencyData(buf);
  for (const f of subs) f();
  raf = requestAnimationFrame(tick);
}

// Call micStart() when a view needs the microphone and micStop() when it is done.
export function micStart() {
  users++;
  if (an) return Promise.resolve(true);
  if (starting) return starting;
  starting = (async () => {
    try {
      if (!micOk()) throw new Error(location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost"
        ? "This browser has no microphone access." : "The microphone needs HTTPS. Open the site through your HTTPS address, or use the Android app.");
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!users) { s.getTracks().forEach((t) => t.stop()); return false; }
      stream = s;
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      await ctx.resume();
      an = ctx.createAnalyser(); an.fftSize = 16384; an.smoothingTimeConstant = 0; an.minDecibels = -140; an.maxDecibels = 0;
      ctx.createMediaStreamSource(stream).connect(an);
      buf = new Float32Array(an.frequencyBinCount);
      Object.assign(mic, { on: true, err: "", rate: ctx.sampleRate });
      tick();
      return true;
    } catch (e) {
      users = 0;
      mic.err = e && e.name === "NotAllowedError" ? "Microphone blocked. Allow it for this site (or for the app in Android settings)."
        : e && e.name === "NotFoundError" ? "No microphone found." : (e && e.message) || String(e);
      for (const f of subs) f();
      return false;
    } finally { starting = null; }
  })();
  return starting;
}

export function micStop() {
  users = Math.max(0, users - 1);
  if (users || !an) return;
  cancelAnimationFrame(raf); raf = 0;
  stream.getTracks().forEach((t) => t.stop());
  ctx.close().catch(() => {});
  ctx = an = stream = buf = null; mic.on = false;
  for (const f of subs) f();
}

export function micSub(f) { subs.add(f); return () => subs.delete(f); }

document.addEventListener("visibilitychange", () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); });

// Band level in dBFS from lo to hi Hz: the power sum of the FFT bins in the band (pink noise reads flat).
export function bandDb(lo, hi) {
  if (!buf) return -140;
  const hz = mic.rate / an.fftSize, a = Math.max(1, Math.round(lo / hz)), b = Math.min(buf.length - 1, Math.round(hi / hz));
  if (b < a) return buf[Math.min(buf.length - 1, a)] + CAL; // band narrower than one bin
  let p = 0;
  for (let i = a; i <= b; i++) p += Math.pow(10, buf[i] / 10);
  return 10 * Math.log10(p || 1e-14) - ENBW + CAL;
}

// Strongest peaks (feedback finder): frequencies of the highest local maxima, at least 1/3 octave apart.
function peaks(n = 3, floor = -85) {
  if (!buf) return [];
  const hz = mic.rate / an.fftSize, out = [];
  const c = [];
  for (let i = Math.ceil(30 / hz); i < Math.min(buf.length - 1, 18000 / hz); i++)
    if (buf[i] > floor && buf[i] >= buf[i - 1] && buf[i] > buf[i + 1]) c.push(i);
  c.sort((x, y) => buf[y] - buf[x]);
  for (const i of c) {
    const a = buf[i - 1], b = buf[i], d = buf[i + 1], k = (a - d) / (2 * (a - 2 * b + d) || 1); // parabolic fit
    const f = (i + k) * hz;
    if (out.every((o) => Math.abs(Math.log2(f / o.f)) > 1 / 3)) out.push({ f, db: b + CAL });
    if (out.length >= n) break;
  }
  return out;
}

const fmtHz = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 1 : 2) + " kHz" : Math.round(f) + " Hz");
const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const note = (f) => { const m = Math.round(69 + 12 * Math.log2(f / 440)); return NOTE[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };

// 1/N octave bands, centres on the base-2 series through 1 kHz, 20 Hz to 20 kHz.
function bandsOf(N) {
  const r = [];
  for (let k = Math.ceil(N * Math.log2(20 / 1000)); 1000 * Math.pow(2, k / N) <= 20000; k++) {
    const f = 1000 * Math.pow(2, k / N), e = Math.pow(2, 1 / (2 * N));
    r.push([f / e, f * e, f]);
  }
  return r;
}

// ---------------- RTA page ----------------
let pageStop = null;
export function buildRta() {
  if (pageStop) pageStop();
  const v = document.getElementById("v-rta"); v.innerHTML = "";
  const bar = el("div", "rtabar"), box = el("div", "rtabox"), cv = el("canvas"), info = el("div", "rtainfo");
  box.append(cv); v.append(bar, box, info);
  const opt = { res: store.get("rtaRes", 3), speed: store.get("rtaSpeed", "slow"), hold: store.get("rtaHold", true) };
  let bands = bandsOf(opt.res === 0 ? 3 : opt.res), lvl = [], pk = [], frozen = false, running = false, last = 0;
  const reset = () => { bands = bandsOf(opt.res === 0 ? 3 : opt.res); lvl = bands.map(() => -140); pk = bands.map(() => -140); };
  reset();

  const seg = (items, cur, fn) => {
    const s = el("div", "seg");
    for (const [k, t] of items) { const b = el("button", k === cur ? "on" : "", t); b.onclick = () => { s.querySelectorAll("button").forEach((x) => x.classList.remove("on")); b.classList.add("on"); fn(k); }; s.append(b); }
    return s;
  };
  const go = el("button", "primary", "Start mic");
  const frz = el("button", null, "Freeze"), clr = el("button", null, "Clear peaks");
  const hold = el("label", "chk"), hc = el("input"); hc.type = "checkbox"; hc.checked = opt.hold; hold.append(hc, "Peak hold");
  hc.onchange = () => { opt.hold = hc.checked; store.set("rtaHold", opt.hold); if (!opt.hold) pk = pk.map(() => -140); draw(); };
  frz.onclick = () => { frozen = !frozen; frz.classList.toggle("on", frozen); };
  clr.onclick = () => { pk = pk.map(() => -140); draw(); };
  bar.append(go,
    seg([[3, "1/3 oct"], [6, "1/6"], [12, "1/12"], [0, "Line"]], opt.res, (k) => { opt.res = k; store.set("rtaRes", k); reset(); draw(); }),
    seg([["fast", "Fast"], ["slow", "Slow"]], opt.speed, (k) => { opt.speed = k; store.set("rtaSpeed", k); }),
    hold, frz, clr);

  const update = () => {
    if (G.view !== "rta" || !v.isConnected) { stop(); return; }
    if (!mic.on) { draw(); return; }
    if (frozen) return;
    const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000 || 0.016); last = now;
    const fall = (opt.speed === "fast" ? 60 : 15) * dt; // dB per second the level falls
    for (let i = 0; i < bands.length; i++) {
      const d = bandDb(bands[i][0], bands[i][1]);
      lvl[i] = d > lvl[i] ? (opt.speed === "fast" ? d : lvl[i] + (d - lvl[i]) * Math.min(1, dt * 8)) : Math.max(d, lvl[i] - fall);
      if (opt.hold && lvl[i] > pk[i]) pk[i] = lvl[i];
    }
    draw();
  };
  const unsub = micSub(update);
  const start = async () => {
    go.disabled = true;
    running = await micStart();
    go.disabled = false; go.textContent = running ? "Stop mic" : "Start mic";
    draw();
  };
  const stop = () => { if (running) { running = false; micStop(); } go.textContent = "Start mic"; };
  go.onclick = () => (running ? (stop(), draw()) : start());
  pageStop = () => { stop(); unsub(); pageStop = null; };

  const ro = new ResizeObserver(() => draw()); ro.observe(box);
  function draw() {
    const W = box.clientWidth, H = box.clientHeight; if (!W || !H) return;
    const dpr = devicePixelRatio || 1; if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue("--text").trim() || "#ddd";
    const L = 34, B = 18, PW = W - L, PH = H - B, TOP = 0, BOT = -100;
    const x = (f) => L + (Math.log(f / 20) / Math.log(1000)) * PW, y = (d) => ((TOP - Math.max(BOT, Math.min(TOP, d))) / (TOP - BOT)) * PH;
    c.font = "11px system-ui"; c.globalAlpha = 1;
    for (const f of [20, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]) {
      c.strokeStyle = ink; c.globalAlpha = .1; c.beginPath(); c.moveTo(x(f), 0); c.lineTo(x(f), PH); c.stroke();
      c.globalAlpha = .55; c.fillStyle = ink; c.textAlign = "center"; c.textBaseline = "top"; c.fillText(f >= 1000 ? f / 1000 + "k" : f, x(f), PH + 3);
    }
    for (let d = TOP; d >= BOT; d -= 10) {
      c.strokeStyle = ink; c.globalAlpha = .1; c.beginPath(); c.moveTo(L, y(d)); c.lineTo(W, y(d)); c.stroke();
      c.globalAlpha = .55; c.fillStyle = ink; c.textAlign = "right"; c.textBaseline = "middle"; c.fillText(d, L - 4, y(d));
    }
    c.globalAlpha = 1;
    if (opt.res === 0 && mic.on && buf) { // FFT line
      const hz = mic.rate / an.fftSize;
      c.strokeStyle = "#52b6ff"; c.lineWidth = 1.5; c.beginPath();
      let px = -1, mx = -200;
      for (let i = Math.ceil(20 / hz); i < buf.length && i * hz <= 20000; i++) {
        const X = Math.round(x(i * hz)); mx = Math.max(mx, buf[i] + CAL);
        if (X !== px) { const Y = y(mx); px < 0 ? c.moveTo(X, Y) : c.lineTo(X, Y); px = X; mx = -200; }
      }
      c.stroke(); c.lineWidth = 1;
    } else {
      for (let i = 0; i < bands.length; i++) {
        const X0 = x(Math.max(20, bands[i][0])), X1 = x(Math.min(20000, bands[i][1])), Y = y(lvl[i]);
        const g = c.createLinearGradient(0, PH, 0, 0); g.addColorStop(0, "#2a8f5a"); g.addColorStop(.6, "#d9c24a"); g.addColorStop(.85, "#e0563f");
        c.fillStyle = g; c.fillRect(X0 + .5, Y, Math.max(1, X1 - X0 - 1), PH - Y);
        if (opt.hold && pk[i] > BOT) { c.fillStyle = ink; c.fillRect(X0 + .5, y(pk[i]) - 1, Math.max(1, X1 - X0 - 1), 2); }
      }
    }
    if (!mic.on) {
      c.fillStyle = ink; c.globalAlpha = .7; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "14px system-ui";
      c.fillText(mic.err || "Tap Start mic to measure with this device's microphone.", L + PW / 2, PH / 2, PW - 20); c.globalAlpha = 1;
    }
    const p = mic.on ? peaks() : [];
    info.textContent = mic.on ? (p.length ? "Peaks: " + p.map((o) => `${fmtHz(o.f)} (${note(o.f)}) ${Math.round(o.db)} dB`).join(" · ") : "Peaks: none")
      + (frozen ? " · Frozen" : "") + " · dBFS, not calibrated" : "";
  }
  draw();
}

// ---------------- EQ graph overlay ----------------
// 100 log bands from 20 Hz to 18.66 kHz (the console RTA layout), scaled 0..1 for drawing.
export function micOverlay(f, onFrame) {
  const lv = new Float32Array(100).fill(-140);
  let last = 0;
  const unsub = micSub(() => {
    const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000 || 0.016); last = now;
    for (let i = 0; i < 100; i++) {
      const d = bandDb(f(i), f(i + 1));
      lv[i] = d > lv[i] ? d : Math.max(d, lv[i] - 20 * dt);
    }
    onFrame();
  });
  return { lv, h: (i) => Math.max(0, Math.min(1, (lv[i] + 96) / 84)), unsub };
}
