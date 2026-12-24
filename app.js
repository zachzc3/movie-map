"use strict";
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fold = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, "and").replace(/^the /, "").replace(/[^\p{L}\p{N}]+/gu, "");
const usd = m => m == null ? "n/a" : m >= 1000 ? "$" + (m / 1000).toFixed(2) + "B" : m >= 1 ? "$" + m.toFixed(m >= 100 ? 0 : 1) + "M" : "$" + Math.max(1, Math.round(m * 1000)) + "K";
const one = n => (Math.round(n * 10) / 10).toFixed(1);
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
const avg = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
const FAMS = ["Action and adventure", "Comedy", "Drama", "Horror", "Sci-fi and fantasy", "Crime and thriller", "Animation", "Romance and musicals", "War, history, westerns, docs"];
// key: [button, what one group is called, where its names come from]
const BY = {
  similar: ["Similar movies"], genre: ["Genre", "Genre", "genre"], dir: ["Director", "Director", "people"], cast: ["Actor", "Actor", "people"], series: ["Franchise", "Franchise", "series"],
  decade: ["Decade", "Decade"], theme: ["Subject", "Subject", "theme"], place: ["Set in", "Set in", "place"], era: ["Time period", "Time period", "era"], studio: ["Studio", "Studio", "studio"],
  writer: ["Writer", "Writer", "people"], music: ["Composer", "Composer", "people"], source: ["Based on", "Based on", "source"], award: ["Awards", "Award", "award"], country: ["Country", "Country", "country"],
  crit: ["Critics score", "Tomatometer"], mine: ["My rating", "My rating"],
};
const ROLE = { dir: "Director", cast: "Actor", writer: "Writer", music: "Composer", dp: "Cinematographer" };
const cv = $("c"), ctx = cv.getContext("2d");
const st = { view: "map", by: "similar", tmode: "lanes", tmetric: "share", tsmooth: 5, tfoc: -1, fams: new Set(FAMS.keys()), y0: null, y1: null, genre: "", country: "", seen: "", size: "gross", rank: "n", top: 36, sel: -1, hover: -1, grp: null, who: "films", chart: "gross", tab: "recs", taste: "dir" };
let D, A, P, cam = { map: null, time: null }, groups = [], nodes = [], laneH = 1, laneMids = [], allH = 1, W = 0, H = 0, col = {}, raf = 0, yLo = 1920, yHi, anim = 0, index, model = null;
let mine = new Map(), own = false; // id -> { r: rating out of 10, w: on the watchlist }
try { const m = localStorage.movieMine; if (m) { mine = new Map(JSON.parse(m)); own = true; } } catch { /* storage unavailable */ }
const save = () => { own = true; model = null; try { localStorage.movieMine = JSON.stringify([...mine]); } catch { /* storage unavailable */ } };
const my = a => mine.get(a.q)?.r ?? null, want = a => !!mine.get(a.q)?.w && my(a) == null;
const rated = () => { let n = 0; for (const a of A) n += my(a) != null; return n; };
const person = s => s.replace(/ \([^)]*\)$/, "");
const nameOf = (k, v) => k === "decade" ? v + "s" : k === "crit" ? (v === 100 ? "100%" : `${v} to ${v + 9}%`) : k === "mine" ? (v >= 10 ? "10" : `${v} to ${v}.9`) : k === "dp" || BY[k][2] === "people" ? person(P[v]) : D.names[BY[k][2]][v];
const keysOf = (a, k) => k === "decade" ? [Math.floor(a.year / 10) * 10] : k === "crit" ? (a.rt == null ? [] : [Math.floor(a.rt / 10) * 10]) : k === "mine" ? (my(a) == null ? [] : [Math.floor(my(a) + 1e-9)]) : a[k];
const tagline = a => a.genre.slice(0, 2).map(g => D.names.genre[g]).join(", ") || FAMS[a.fam];
const directors = a => a.dir.slice(0, 2).map(i => person(P[i])).join(", ");

/* ---------- filters and sizes ---------- */
const val = a => st.size === "mine" ? Math.max(0, (my(a) ?? 0) - 2) ** 2 : a[st.size] || 0;
const show = a => st.size === "mine" ? (my(a) == null ? "Not rated" : `You gave it ${one(my(a))}`) : st.size === "links" ? `Covered in ${a.links} languages` : a[st.size] ? `${usd(a[st.size])} box office` : "Box office unknown";
const passes = a => st.fams.has(a.fam) && (!st.genre || a.genre.includes(+st.genre)) && (!st.country || a.country.includes(+st.country)) && a.year >= (st.y0 ?? 0) && a.year <= (st.y1 ?? 9999)
  && (!st.seen || (st.seen === "rated" ? my(a) != null : st.seen === "want" ? want(a) : my(a) == null));
function refilter(refit) {
  let n = 0; for (const a of A) n += a.on = passes(a);
  const top = Math.max(1e-9, ...A.map(val)); for (const a of A) a.r = 1.6 + 15 * Math.sqrt(val(a) / top);
  arrange(refit);
  if (st.view === "time" && st.tmode === "all") allTimeline();
  $("count").textContent = grouped() ? `${plural(n, "movie")}, ${groups.length} of ${plural(groups.total, "group")}` : `${n.toLocaleString()} of ${plural(A.length, "movie")}`;
  if (st.view === "charts") charts(); if (st.view === "you") forYou(); if (st.view === "deg") { dg.top = ""; rg.lay = null; degrees(); } if (st.view === "time" && st.tmode === "share") genreShare(); draw();
}

/* ---------- grouping: each group is a packed disc, and a movie appears in every group it belongs to ---------- */
const grouped = () => st.view === "map" && st.by !== "similar";
const inOrder = k => k === "decade" || k === "crit" || k === "mine";
const shrink = (l, mean, k) => l.length ? (l.reduce((a, b) => a + b, 0) + mean * k) / (l.length + k) : -1; // an average over a few movies counts for less
const myMean = () => avg(A.map(my).filter(x => x != null)) ?? 5;
function collect(k, pool) { const m = new Map(); for (const a of pool) for (const v of new Set(keysOf(a, k))) { let l = m.get(v); if (!l) m.set(v, l = []); l.push(a); } return m; }
function score(l) {
  return st.rank === "gross" ? l.reduce((s, a) => s + (a.gross || 0), 0) : st.rank === "mine" ? shrink(l.map(my).filter(x => x != null), myMean(), 2) : st.rank === "crit" ? shrink(l.map(a => a.rt).filter(x => x != null), 60, 3) : l.length;
}
function arrange(refit) {
  groups = []; groups.total = 0; $("more").hidden = true; if (refit) cam.map = null;
  if (!grouped()) { nodes = A.map(a => ({ a, x: a.x, y: a.y })); return; }
  const least = st.seen || inOrder(st.by) ? 1 : 2;
  const l = [...collect(st.by, A.filter(a => a.on))].filter(e => e[1].length >= least).map(([v, f]) => ({ k: st.by, v, f, s: score(f) })).sort((a, b) => b.s - a.s || b.f.length - a.f.length);
  const keep = inOrder(st.by) || st.by === "genre" ? l : l.slice(0, st.top);
  if (st.grp && st.grp.k === st.by && !keep.some(g => g.v === st.grp.v)) { const g = l.find(g => g.v === st.grp.v); if (g) keep.push(g); }
  $("more").hidden = keep.length >= l.length; groups = keep; groups.total = l.length;
  for (const g of groups) { // sunflower spiral, biggest movies in the middle
    g.f.sort((a, b) => b.r - a.r); let area = 0;
    g.n = g.f.map((a, i) => { const r = a.r + 1.1, d = i ? Math.sqrt(area / .66 + r * r * .4) : 0; area += r * r; return { a, dx: Math.cos(i * 2.39996) * d, dy: Math.sin(i * 2.39996) * d, r }; });
    relax(g.n); g.r = Math.max(13, ...g.n.map(n => Math.hypot(n.dx, n.dy) + n.r)) + 5;
  }
  if (inOrder(st.by)) { groups.sort((a, b) => a.v - b.v); rowsOf(groups); } else pack(groups);
  nodes = []; for (const g of groups) for (const n of g.n) { n.x = g.x + n.dx; n.y = g.y + n.dy; nodes.push(n); }
}
function relax(n) { // push overlapping dots apart, using a grid to find neighbours
  if (n.length < 2) return; const cell = 2 * Math.max(...n.map(q => q.r));
  for (let t = 0; t < (n.length > 900 ? 5 : 14); t++) {
    const G = new Map(), key = (i, j) => i * 4099 + j; let hit = 0;
    for (const q of n) { q.i = Math.floor(q.dx / cell); q.j = Math.floor(q.dy / cell); const k = key(q.i, q.j); if (!G.has(k)) G.set(k, []); G.get(k).push(q); }
    for (const q of n) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of G.get(key(q.i + i, q.j + j)) || []) if (o !== q) {
      const x = q.dx - o.dx, y = q.dy - o.dy, d = Math.hypot(x, y) || .01, v = q.r + o.r - d; if (v <= .2) continue; hit++;
      const w = v / d * .5, f = o.r * o.r / (o.r * o.r + q.r * q.r); q.dx += x * w * f; q.dy += y * w * f; o.dx -= x * w * (1 - f); o.dy -= y * w * (1 - f);
    }
    if (!hit) break;
  }
}
function pack(l) { // biggest first, each next one touching two others, as near the centre as it fits
  const put = [], gap = 7, f = Math.min(2, Math.max(.6, W / Math.max(H, 1)));
  for (const g of [...l].sort((a, b) => b.r - a.r)) {
    if (!put.length) { g.x = g.y = 0; put.push(g); continue; }
    let best = null, bc = Infinity;
    const tryAt = (x, y) => { const c = Math.hypot(x / f, y); if (c < bc && put.every(o => Math.hypot(o.x - x, o.y - y) >= o.r + g.r + gap - .01)) { bc = c; best = [x, y]; } };
    for (let i = 0; i < put.length; i++) {
      const a = put[i], ra = a.r + g.r + gap; if (put.length < 3) for (let t = 0; t < 12; t++) tryAt(a.x + Math.cos(t * Math.PI / 6) * ra, a.y + Math.sin(t * Math.PI / 6) * ra);
      for (let j = i + 1; j < put.length; j++) {
        const b = put[j], rb = b.r + g.r + gap, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d > ra + rb || !d) continue;
        const u = (ra * ra - rb * rb + d * d) / (2 * d), h2 = ra * ra - u * u; if (h2 < 0) continue;
        const h = Math.sqrt(h2), mx = a.x + dx * u / d, my = a.y + dy * u / d; tryAt(mx - dy * h / d, my + dx * h / d); tryAt(mx + dy * h / d, my - dx * h / d);
      }
    }
    [g.x, g.y] = best || [put.length * g.r * 2, 0]; put.push(g);
  }
}
function rowsOf(l) { // decades and scores read in order, wrapped into rows
  if (!l.length) return; const total = l.reduce((s, g) => s + g.r * 2 + 16, 0), big = Math.max(...l.map(g => g.r * 2)); let wide = total, best = 0;
  const lay = w => { let x = 0, y = 0, right = 0, row = []; const flush = () => { const h = Math.max(...row.map(g => g.r)); for (const g of row) { g.x -= x / 2; g.y = y + h; } right = Math.max(right, x); y += h * 2 + 26; x = 0; row = []; };
    for (const g of l) { if (row.length && x + g.r * 2 > w) flush(); g.x = x + g.r; x += g.r * 2 + 16; row.push(g); } flush(); return [right, y]; };
  for (let n = 1; n <= 6; n += .25) { const w = Math.max(total / n, big) * 1.01, [rw, rh] = lay(w), k = Math.min(W / rw, H / rh); if (k > best) { best = k; wide = w; } }
  lay(wide);
}

/* ---------- canvas ---------- */
function theme() {
  const p = document.createElement("i"); document.body.append(p);
  const g = v => { p.style.color = `var(--${v})`; return getComputedStyle(p).color; };
  col = { bg: g("bg"), ink: g("ink"), mute: g("mute"), dim: g("dim"), line: g("line"), card: g("card"), f: FAMS.map((_, i) => g("f" + i)) }; p.remove();
}
const list = () => st.view === "time" ? (st.tmode === "all" ? A.filter(a => a.on && a.year >= yLo).map(a => ({ a, x: a.ax, y: a.ay })) : A.filter(a => a.year >= yLo).map(a => ({ a, x: a.tx, y: a.ty }))) : nodes;
let drawn = [];
function fit() {
  if (st.view === "time") {
    if (st.tmode === "all") {
      allTimeline();
      const s = Math.min(3.5, Math.max(.6, (yHi - yLo) * 10 * (H - 96) / Math.max(W - 60, 1) / Math.max(allH, 10)));
      for (const a of A) if (a.ay0 != null) a.ay = a.ay0 * s;
    } else {
      const s = Math.min(4, Math.max(1, (yHi - yLo) * 10 * (H - 80) / Math.max(W - 60, 1) / laneH));
      for (const a of A) a.ty = a.ty0 * s;
      laneMids.s = s;
    }
  }
  let x0, x1, y0, y1;
  if (grouped() && groups.length) { x0 = Math.min(...groups.map(g => g.x - g.r)); x1 = Math.max(...groups.map(g => g.x + g.r)); y0 = Math.min(...groups.map(g => g.y - g.r)) - 8; y1 = Math.max(...groups.map(g => g.y + g.r)); }
  else {
    let l = list(); const on = l.filter(n => n.a.on); if (st.view === "map" && on.length > 5) l = on; if (!l.length) { cam[st.view] ||= { k: 1, fit: 1, x: W / 2, y: H / 2 }; cam.base = 1; return draw(); }
    const q = (k, p) => { const s = l.map(n => n[k]).sort((m, n) => m - n); return s[Math.floor((s.length - 1) * p)]; }; x0 = q("x", .004); x1 = q("x", .996); y0 = q("y", .004); y1 = q("y", .996);
  }
  const k = Math.min((W - 50) / Math.max(x1 - x0, 20), (H - (st.view === "time" ? 116 : 76)) / Math.max(y1 - y0, 20), 12);
  cam[st.view] = { k, fit: k, x: W / 2 - k * (x0 + x1) / 2, y: H / 2 - (st.view === "time" ? 14 : 4) - k * (y0 + y1) / 2 }; cam.base = k; draw();
}
const scaleR = k => grouped() ? k : Math.min(2.6, Math.max(.45, Math.pow(k / cam.base, .55) * cam.baseR));
const draw = () => { if (!raf) raf = requestAnimationFrame(paint); };
const calm = matchMedia("(prefers-reduced-motion:reduce)");
function glide() { if (calm.matches || document.hidden) return; for (const a of A) a.from = null; for (const n of drawn) n.a.from ||= [n.sx, n.sy]; anim = performance.now(); } // dots travel from where they are to their new group
function paint() {
  raf = 0; const v = cam[st.view]; if (!v || !W) return;
  const dpr = devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = col.bg; ctx.fillRect(0, 0, W, H);
  const R = scaleR(v.k), focus = st.sel >= 0 ? st.sel : st.hover, gr = grouped(), near = focus >= 0 && !gr ? new Map(A[focus].sim) : null, pick = st.grp && st.sel < 0 && !gr ? new Set(st.grp.f) : null;
  const t = anim ? Math.min(1, Math.max(0, performance.now() - anim) / 650) : 1, e = 1 - (1 - t) ** 3; if (t >= 1) anim = 0;
  if (st.view === "time") axes(v);
  if (gr) {
    ctx.globalAlpha = e;
    for (const g of groups) { const x = g.x * v.k + v.x, y = g.y * v.k + v.y, r = g.r * v.k; if (x + r < 0 || x - r > W || y + r < 0 || y - r > H) continue; ctx.fillStyle = col.card; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); if (st.grp && st.grp.k === g.k && st.grp.v === g.v) { ctx.strokeStyle = col.ink; ctx.lineWidth = 2; ctx.stroke(); } }
    ctx.globalAlpha = 1;
  }
  const vis = [];
  for (const n of list()) {
    const a = n.a; n.sx = n.x * v.k + v.x; n.sy = n.y * v.k + v.y; n.sr = Math.max(a.r * R, .7);
    if (t < 1 && a.from) { n.sx = a.from[0] + (n.sx - a.from[0]) * e; n.sy = a.from[1] + (n.sy - a.from[1]) * e; }
    if (n.sx > -40 - n.sr && n.sx < W + 40 + n.sr && n.sy > -40 - n.sr && n.sy < H + 40 + n.sr) vis.push(n);
  }
  drawn = vis; const hot = [];
  if (!gr) for (const n of vis) if (!n.a.on) { ctx.fillStyle = col.dim; ctx.beginPath(); ctx.arc(n.sx, n.sy, Math.min(n.sr, 2), 0, 7); ctx.fill(); }
  for (const n of vis) {
    const a = n.a; if (!a.on) continue; const is = a.i === focus, faint = (near && !is && !near.has(a.i)) || (gr && st.sel >= 0 && !is) || (pick && !pick.has(a)); if (is || near?.has(a.i)) hot.push(n);
    ctx.globalAlpha = faint ? (gr ? .3 : .14) : 1; ctx.fillStyle = col.f[a.fam]; ctx.beginPath(); ctx.arc(n.sx, n.sy, n.sr, 0, 7); ctx.fill();
    if (n.sr > 4) { ctx.strokeStyle = gr ? col.card : col.bg; ctx.lineWidth = 1; ctx.stroke(); }
    if (n.sr > 3.4 && my(a) != null) { ctx.strokeStyle = col.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(n.sx, n.sy, n.sr + (gr ? 0 : 1.5), 0, 7); ctx.stroke(); }
  }
  ctx.globalAlpha = 1; const me = hot.filter(n => n.a.i === focus);
  if (near && me[0] && t >= 1) {
    ctx.strokeStyle = col.mute; ctx.globalAlpha = .55; ctx.setLineDash([3, 4]); ctx.lineWidth = 1; for (const n of hot) { ctx.beginPath(); ctx.moveTo(me[0].sx, me[0].sy); ctx.lineTo(n.sx, n.sy); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1; for (const n of hot) { ctx.fillStyle = col.f[n.a.fam]; ctx.beginPath(); ctx.arc(n.sx, n.sy, Math.max(n.sr, 3), 0, 7); ctx.fill(); }
  }
  for (const n of me) { ctx.strokeStyle = col.ink; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(n.sx, n.sy, Math.max(n.sr, 3) + 3, 0, 7); ctx.stroke(); }
  if (t >= 1) labels(vis, hot, me, near, pick, v); else draw();
}
function wrap(t, n) { const out = [""]; for (const x of t.split(" ")) { const l = out.at(-1); if (l && (l + " " + x).length > n) out.push(x); else out[out.length - 1] = l ? l + " " + x : x; } return out; }
function labels(vis, hot, me, near, pick, v) {
  const boxes = [], clash = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]), gr = grouped(), zoomed = v.k / cam.base;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  const put = (lines, x, y, s, w, force) => {
    ctx.font = `${w} ${s}px Archivo, system-ui, sans-serif`; const m = Math.max(...lines.map(l => ctx.measureText(l).width)) / 2 + 3, h = s * 1.12 * lines.length, b = [x - m, y - h / 2, x + m, y + h / 2];
    if (!force && clash(b)) return false; boxes.push(b); ctx.strokeStyle = col.bg; ctx.lineWidth = 4; ctx.fillStyle = col.ink;
    lines.forEach((l, i) => { const ly = y + (i - (lines.length - 1) / 2) * s * 1.12; ctx.strokeText(l, x, ly); ctx.fillText(l, x, ly); }); return true;
  };
  for (const n of me) put([n.a.name], n.sx, n.sy - Math.max(n.sr, 3) - 13, 16, 800, true);
  if (gr) for (const g of [...groups].sort((a, b) => b.r - a.r)) {
    const x = g.x * v.k + v.x, y = (g.y - g.r) * v.k + v.y, r = g.r * v.k; if (x < -r || x > W + r || y > H || y + 2 * r < 0) continue;
    const s = Math.max(13, Math.min(20, r * .17)), t = nameOf(g.k, g.v); put(r * 2 > t.length * s * .55 ? [t] : wrap(t, Math.max(9, Math.floor(r * 2 / s / .52))).slice(0, 3), x, r > H / 2 ? Math.max(y, 18) : y + s * .2, s, 800);
  }
  if (st.view === "map" && !gr && !near && !pick && zoomed < 3.2) for (const [t, x, y, n] of D.regions) put([t], x * v.k + v.x, y * v.k + v.y, Math.max(14, Math.min(21, 9 + Math.sqrt(n) * .7)), 800);
  const pool = (near ? hot.filter(n => !me.includes(n)) : vis.filter(n => n.a.on && (!pick || pick.has(n.a)))).sort((a, b) => b.sr - a.sr);
  let left = near || pick ? 70 : gr ? (zoomed > 1.6 ? 160 : 40) : Math.min(220, 24 + 22 * zoomed);
  for (const n of pool) {
    if (left-- <= 0) break;
    if (gr) { if (n.sr < 15 && (zoomed < 2.2 || n.sr < 6)) continue; put(wrap(n.a.name, Math.max(12, n.sr / 3.2)).slice(0, 3), n.sx, n.sy, 12, 500); }
    else { const inside = n.sr > 20 && n.a.name.length * 6 < n.sr * 2; put([n.a.name], n.sx, inside ? n.sy : n.sy + n.sr + 9, 13, 500); }
  }
}
function axes(v) {
  ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.fillStyle = col.mute; ctx.font = "500 13px Inter, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
  const every = v.k * 100 > 420 ? 1 : v.k * 100 > 260 ? 5 : v.k * 100 > 60 ? 10 : 20;
  for (let y = Math.ceil(yLo / every) * every; y <= yHi; y += every) { const x = (y - 1950) * 10 * v.k + v.x; if (x < 0 || x > W) continue; ctx.beginPath(); ctx.moveTo(x, 26); ctx.lineTo(x, H); ctx.stroke(); ctx.fillText(y, x, 8); }
  if (st.tmode === "all") {
    const by = v.y;
    if (by > 26 && by < H) { ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(0, by + 6); ctx.lineTo(W, by + 6); ctx.stroke(); }
  } else {
    const s = laneMids.s || 1;
    ctx.font = "600 12px Inter, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    FAMS.forEach((name, f) => {
      if (!st.fams.has(f) || laneMids[f] == null) return;
      const y = laneMids[f] * s * v.k + v.y;
      if (y < 32 || y > H - 16) return;
      ctx.fillStyle = col.f[f]; ctx.beginPath(); ctx.arc(14, y, 4.5, 0, 7); ctx.fill();
      ctx.strokeStyle = col.bg; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeText(name, 24, y);
      ctx.fillStyle = col.mute; ctx.fillText(name, 24, y);
    });
  }
}
function timeline() {
  let base = 0; laneMids = [];
  FAMS.forEach((_, f) => {
    const l = A.filter(a => a.fam === f && a.year >= yLo).sort((a, b) => (b.gross || 0) - (a.gross || 0)), cells = new Map(); let top = 0;
    for (const a of l) { const n = cells.get(a.year) || 0; cells.set(a.year, n + 1); a.lane = Math.floor(n / 3); a.tx = (a.year - 1950) * 10 + (n % 3 - 1) * 3.1; top = Math.max(top, a.lane); }
    for (const a of l) a.ty0 = a.ty = base + (a.lane % 2 ? 1 : -1) * Math.ceil(a.lane / 2) * 3.3 + top * 1.65;
    laneMids[f] = base + top * 1.65;
    base += top * 3.3 + 16;
  });
  laneH = base;
}
function allTimeline() {
  const byY = new Map();
  for (const a of A) { a.ay0 = null; if (!a.on || a.year < yLo) continue; let l = byY.get(a.year); if (!l) byY.set(a.year, l = []); l.push(a); }
  let maxRow = 1;
  for (const [y, l] of byY) {
    l.sort((a, b) => a.fam - b.fam || (b.gross || 0) - (a.gross || 0));
    l.forEach((a, n) => {
      const row = Math.floor(n / 3);
      a.ax = (y - 1950) * 10 + (n % 3 - 1) * 3.1;
      a.ay0 = a.ay = -row * 3.3;
      if (row > maxRow) maxRow = row;
    });
  }
  allH = maxRow * 3.3 + 12;
}

/* ---------- pointer ---------- */
const pts = new Map(); let moved = 0, pinch = 0;
const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
function pickAt(x, y) { let best = -1, bd = 1e9; for (const n of drawn) { if (!n.a.on) continue; const d = Math.hypot(n.sx - x, n.sy - y) - n.sr; if (d < (grouped() ? 1.5 : 7) && d < bd) { bd = d; best = n.a.i; } } return best; }
function groupAt(x, y) {
  if (!grouped()) return null; const v = cam.map;
  return groups.find(g => Math.abs(g.x * v.k + v.x - x) < Math.min(60, g.r * v.k) && Math.abs((g.y - g.r) * v.k + v.y - y) < 12) || groups.find(g => Math.hypot(g.x * v.k + v.x - x, g.y * v.k + v.y - y) < g.r * v.k);
}
function zoom(f, x, y) { const v = cam[st.view]; if (!v) return; const k = Math.min(cam.base * 40, Math.max(cam.base * .5, v.k * f)); f = k / v.k; v.x = x - (x - v.x) * f; v.y = y - (y - v.y) * f; v.k = k; draw(); }
cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); moved = 0; pinch = 0; });
cv.addEventListener("pointermove", e => {
  if (!A) return; const p = at(e), o = pts.get(e.pointerId), v = cam[st.view];
  if (o) {
    moved += Math.abs(p[0] - o[0]) + Math.abs(p[1] - o[1]); pts.set(e.pointerId, p); $("tip").hidden = true;
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
    else { v.x += p[0] - o[0]; v.y += p[1] - o[1]; draw(); } return;
  }
  if (e.pointerType === "touch") return;
  const h = pickAt(...p), g = h < 0 && groupAt(...p), t = $("tip"); cv.classList.toggle("hot", h >= 0 || !!g); t.hidden = h < 0 && !g;
  if (h >= 0) { const a = A[h]; t.innerHTML = `<b>${esc(a.name)} (${a.year})</b>${esc([directors(a), tagline(a)].filter(Boolean).join(". "))}<br>${esc(show(a))}${my(a) != null && st.size !== "mine" ? `<br>You gave it ${one(my(a))}` : ""}`; }
  else if (g) { const m = g.f.map(my).filter(x => x != null); t.innerHTML = `<b>${esc(nameOf(g.k, g.v))}</b>${plural(g.f.length, "movie")}, ${usd(g.f.reduce((s, a) => s + (a.gross || 0), 0) || null)} in total${m.length ? `<br>Your average is ${one(avg(m))} over ${m.length}` : ""}`; }
  t.style.left = Math.max(4, Math.min(p[0] + 14, W - 260)) + "px"; t.style.top = Math.min(p[1] + 14, H - 100) + "px";
  if (h !== st.hover) { st.hover = h; draw(); }
});
const up = e => { const p = pts.get(e.pointerId); pts.delete(e.pointerId); pinch = 0; if (!p || moved >= 8 || e.type !== "pointerup") return; const h = pickAt(...p), g = h < 0 && groupAt(...p); h >= 0 ? select(h) : g ? openGroup(g.k, g.v) : close(); };
cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
cv.addEventListener("pointerleave", () => { $("tip").hidden = true; if (st.hover >= 0) { st.hover = -1; draw(); } });
cv.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0016), ...at(e)); }, { passive: false });
cv.addEventListener("keydown", e => { const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (d) { e.preventDefault(); cam[st.view].x += d[0]; cam[st.view].y += d[1]; draw(); } else if (e.key === "+" || e.key === "=") zoom(1.4, W / 2, H / 2); else if (e.key === "-") zoom(.7, W / 2, H / 2); });
$("zoom").addEventListener("click", e => { const z = e.target.dataset.z; if (z) +z ? zoom(+z, W / 2, H / 2) : fit(); else if (e.target.id === "more") { st.top += 36; glide(); refilter(true); fit(); } });

/* ---------- panels ---------- */
const bar = (f, c) => f == null ? "" : `<i class="bar" style="--c:var(--f${c});width:${Math.max(1, f * 100)}%"></i>`;
const row = (a, small, v, f) => `<li><button class="r" data-a="${a.i}"><i class="dot" style="--c:var(--f${a.fam})"></i><span class="n">${esc(a.name)}<small>${esc(small)}</small>${bar(f, a.fam)}</span><span class="v">${esc(v)}</span></button></li>`;
const grow = (k, v, small, r, f, c = 8) => `<li><button class="r" data-g="${k}:${v}"><span class="n">${esc(nameOf(k, v))}<small>${esc(small)}</small>${bar(f, c)}</span><span class="v">${esc(r)}</span></button></li>`;
const links = (k, l) => l.map(v => `<button class="lk" data-g="${k}:${v}">${esc(nameOf(k, v))}</button>`).join(", ");
const mode = l => { const c = new Map(); for (const x of l) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1]); };
const hash = h => history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
function close() { if (st.sel < 0 && !st.grp) return; st.sel = -1; st.grp = null; $("panel").hidden = true; hash(st.view === "deg" ? actorHash() : st.view === "time" ? "time=" + st.tmode : grouped() ? "by=" + st.by : ""); measure(); draw(); }
function go(i) { if (st.view !== "map" && !(st.view === "time" && st.tmode !== "share")) view("map"); select(i); centre(i); }
function centre(i) {
  measure(); const n = list().filter(n => n.a.i === i), v = cam[st.view]; if (!v) return;
  if (!n.length) { if (st.view === "time") view("map"); if (st.by !== "similar") setBy("similar"); select(i); if (nodes.some(n => n.a.i === i)) centre(i); return; }
  if (grouped() && n.length > 1) return draw(); // in several groups at once: ring them all
  v.k = Math.max(v.k, cam.base * (grouped() ? 2 : 3)); v.x = W / 2 - n[0].x * v.k; v.y = (innerWidth <= 860 ? H * .2 : H / 2) - n[0].y * v.k; draw();
}
function shared(a, b) { // why two movies sit together, in words
  const out = [], both = k => a[k].filter(x => b[k].includes(x)), s = both("series"), d = both("dir"), c = both("cast"), w = both("writer"), t = both("theme"), g = both("genre");
  if (s.length) out.push(nameOf("series", s[0])); if (d.length) out.push(person(P[d[0]])); if (c.length) out.push(c.slice(0, 2).map(i => person(P[i])).join(", ")); if (w.length && !d.length) out.push("same writer");
  if (t.length) out.push(t.slice(0, 2).map(i => D.names.theme[i].toLowerCase()).join(", ")); if (out.length < 2 && g.length) out.push(g.slice(0, 2).map(i => D.names.genre[i].toLowerCase()).join(", ")); return out.slice(0, 3).join("; ");
}
function rateOptions(r) { const l = []; for (let v = 10; v >= .5; v -= .5) l.push(v); if (r != null && !l.includes(r)) { l.push(r); l.sort((a, b) => b - a); } return l.map(v => `<option value="${v}" ${v === r ? "selected" : ""}>${v % .5 ? v : one(v)}</option>`).join(""); }
function select(i) {
  st.sel = i; st.hover = -1; const a = A[i], p = $("panel"), m = mine.get(a.q) || {}; hash(a.q);
  const fact = (t, k) => a[k].length ? `<div><dt>${t}</dt><dd>${links(k, a[k])}</dd></div>` : "", guess = m.r == null && rated() >= 15 ? predict(a) : null;
  p.innerHTML = `<div class="top film"><div class="ph" style="--c:var(--f${a.fam})"></div><div><h2>${esc(a.name)}</h2><p class="sub">${esc([a.year, a.run && a.run + " min", a.country.slice(0, 2).map(c => D.names.country[c]).join(", ")].filter(Boolean).join(", "))}</p>${a.dir.length ? `<p class="sub">Directed by ${links("dir", a.dir)}</p>` : ""}</div><button id="x" aria-label="Close">✕</button></div>
  <div class="tags">${a.genre.map(g => `<button data-g="genre:${g}">${esc(D.names.genre[g])}</button>`).join("")}</div>
  <dl><div><dt>Box office</dt><dd>${usd(a.gross)}</dd></div><div><dt>In 2025 dollars</dt><dd>${usd(a.real)}</dd></div><div><dt>${a.rt == null && a.mc != null ? "Metacritic" : "Tomatometer"}</dt><dd>${a.rt != null ? a.rt + "%" : a.mc ?? "n/a"}</dd></div></dl>
  <p class="plot" id="plot"></p>
  <div class="rate"><label>My rating <select id="rate"><option value="">Not rated</option>${rateOptions(m.r)}</select></label>${m.r == null ? `<button id="wl" aria-pressed="${!!m.w}">${m.w ? "On my watchlist" : "Add to watchlist"}</button>` : ""}</div>${guess == null ? "" : `<p class="sub">Going by your ratings, you might give it about ${one(guess)}.</p>`}
  <div class="acts"><a target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(`${a.name} ${a.year} trailer`)}">Trailer</a><a target="_blank" rel="noopener" href="https://www.justwatch.com/us/search?q=${encodeURIComponent(a.name)}">Where to watch</a>${a.imdb ? `<a target="_blank" rel="noopener" href="https://www.imdb.com/title/${esc(a.imdb)}/">IMDb</a>` : ""}<a target="_blank" rel="noopener" href="https://en.wikipedia.org/wiki/${encodeURIComponent((a.wiki || a.name).replace(/ /g, "_"))}">Wikipedia</a></div>
  <dl class="facts">${fact("Cast", "cast")}${fact("Writers", "writer")}${fact("Music", "music")}${fact("Franchise", "series")}${fact("Studio", "studio")}${fact("About", "theme")}${fact("Set in", "place")}${fact("Period", "era")}${fact("Based on", "source")}${fact("Awards", "award")}</dl>
  <h3>Similar movies</h3><ul class="rows">${a.sim.slice(0, 12).map(([j, s]) => row(A[j], `${A[j].year}. ${shared(a, A[j])}`, my(A[j]) != null ? "You: " + one(my(A[j])) : s + "% match")).join("")}</ul>
  <h3>How are they connected?</h3><input id="conn" list="names" placeholder="Another movie" aria-label="Connect to another movie"><div id="path"></div>`;
  p.hidden = false; p.scrollTop = 0; measure(); draw(); intro(a);
}
async function intro(a) { // poster and opening lines, live from Wikipedia
  try {
    const q = new URLSearchParams({ action: "query", format: "json", formatversion: 2, origin: "*", redirects: 1, prop: "extracts|pageimages", exintro: 1, explaintext: 1, exsentences: 3, piprop: "thumbnail", pithumbsize: 330, pilicense: "any", titles: a.wiki || a.name });
    const g = (await (await fetch("https://en.wikipedia.org/w/api.php?" + q)).json()).query.pages[0]; if (A[st.sel] !== a) return;
    if (g.extract) $("plot").textContent = g.extract.trim();
    if (g.thumbnail) { const im = new Image(); im.alt = `Poster for ${a.name}`; im.onload = () => A[st.sel] === a && document.querySelector("#panel .ph")?.replaceWith(im); im.src = g.thumbnail.source; }
  } catch { /* poster and text are extras */ }
}
function openGroup(k, v, move = true) {
  st.sel = -1; st.hover = -1; const isP = BY[k][2] === "people", f = isP ? A.filter(a => Object.keys(ROLE).some(r => a[r].includes(v))) : A.filter(a => keysOf(a, k).includes(v)), on = grouped() && st.by === k;
  st.grp = { k, v, f }; hash(`${k}=${encodeURIComponent(isP ? P[v] : nameOf(k, v))}`);
  const p = $("panel"), rs = f.map(my).filter(x => x != null), rt = f.map(a => a.rt).filter(x => x != null), jobs = a => Object.keys(ROLE).filter(r => a[r].includes(v));
  const mates = isP ? mode(f.flatMap(a => [...new Set([...a.dir, ...a.cast, ...a.writer, ...a.music])]).filter(x => x !== v)).filter(x => x[1] > 1).slice(0, 8) : [], roleOf = x => ["cast", "dir", "writer", "music"].find(r => f.some(a => a[r].includes(x)));
  const tops = (t, kk) => { const l = mode(f.flatMap(a => a[kk])).filter(x => x[1] > 1).slice(0, 6); return l.length ? `<h3>${t}</h3><ul class="rows">${l.map(([x, c]) => grow(kk, x, "", plural(c, "movie"))).join("")}</ul>` : ""; };
  p.innerHTML = `<div class="top plain"><div><h2>${esc(nameOf(k, v))}</h2><p class="sub">${isP ? Object.keys(ROLE).map(r => [ROLE[r], f.filter(a => a[r].includes(v)).length]).filter(x => x[1]).map(([n, c]) => `${n} of ${c}`).join(", ") : `${BY[k][1]}, ${plural(f.length, "movie")}`}</p></div><button id="x" aria-label="Close">✕</button></div>
  <dl><div><dt>Total box office</dt><dd>${usd(f.reduce((s, a) => s + (a.gross || 0), 0) || null)}</dd></div><div><dt>Average Tomatometer</dt><dd>${rt.length ? Math.round(avg(rt)) + "%" : "n/a"}</dd></div><div><dt>My average</dt><dd>${rs.length ? one(avg(rs)) : "n/a"}</dd></div></dl>
  ${rs.length ? `<p class="sub">You have rated ${rs.length} of ${f.length}.</p>` : ""}
  <div class="acts">${on ? "" : '<button id="onmap">Show on the map</button>'}${isP && f.some(a => a.cast.includes(v)) ? '<button id="todeg">Degrees of separation</button>' : ""}${isP ? `<a target="_blank" rel="noopener" href="https://en.wikipedia.org/wiki/${encodeURIComponent(P[v].replace(/ /g, "_"))}">Wikipedia</a>` : ""}</div>
  <div class="two"><label>Sort movies by <select id="gsort"><option value="year">Newest</option><option value="gross">Box office</option><option value="rt">Tomatometer</option><option value="mine">My rating</option></select></label></div><ul class="rows" id="films"></ul>
  ${mates.length ? `<h3>Works with most</h3><ul class="rows">${mates.map(([x, c]) => grow(roleOf(x), x, "", plural(c, "movie"))).join("")}</ul>` : ""}${isP ? "" : tops("Directors who come up most", "dir") + tops("Actors who come up most", "cast")}`;
  const fill = s => {
    const key = { year: a => a.year, gross: a => a.gross || 0, rt: a => a.rt ?? -1, mine: a => my(a) ?? -1 }[s], l = [...f].sort((a, b) => key(b) - key(a)), right = a => s === "gross" ? usd(a.gross) : s !== "rt" && my(a) != null ? "You: " + one(my(a)) : a.rt != null ? a.rt + "%" : "";
    $("films").innerHTML = l.slice(0, 150).map(a => row(a, `${a.year}. ${isP ? jobs(a).map(r => ROLE[r].toLowerCase()).join(", ") : tagline(a)}`, right(a))).join("") + (l.length > 150 ? `<li class="sub">And ${l.length - 150} more.</li>` : "");
  };
  fill("year"); $("gsort").onchange = e => fill(e.target.value); p.hidden = false; p.scrollTop = 0; measure();
  if (on && move) { if (!groups.some(g => g.v === v)) { refilter(true); fit(); } const g = groups.find(g => g.v === v); if (g) frame(g); } draw();
}
function frame(g) { const v = cam.map, h = innerWidth <= 860 ? H * .38 : H; v.k = Math.min(cam.base * 12, Math.min(W, h) / (g.r * 2.5)); v.x = W / 2 - g.x * v.k; v.y = h / 2 - g.y * v.k; }
const jump = s => { const n = s.indexOf(":"); openGroup(s.slice(0, n), +s.slice(n + 1)); };
$("panel").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "x") close(); else if (b.dataset.a) go(+b.dataset.a); else if (b.dataset.g) jump(b.dataset.g);
  else if (b.id === "onmap") { const { k, v } = st.grp; if (st.view !== "map") view("map"); setBy(k, v); }
  else if (b.id === "todeg") { dg.from = st.grp.v; dg.to = null; dg.step = 1; view("deg"); }
  else if (b.id === "wl") { const a = A[st.sel]; mine.get(a.q)?.w ? mine.delete(a.q) : mine.set(a.q, { r: null, w: 1 }); save(); refilter(); select(a.i); }
});
let byPerson; const filmsOf = p => { if (!byPerson) { byPerson = new Map(); for (const a of A) for (const x of new Set([...a.cast, ...a.dir])) { if (!byPerson.has(x)) byPerson.set(x, []); byPerson.get(x).push(a.i); } } return byPerson.get(p) || []; };
$("panel").addEventListener("change", e => {
  if (e.target.id === "rate") { const a = A[st.sel], r = e.target.value; r ? mine.set(a.q, { r: +r }) : mine.delete(a.q); save(); refilter(); select(a.i); return; }
  if (e.target.id !== "conn") return; const t = byName(e.target.value), out = $("path"), s = st.sel;
  if (t < 0) { out.innerHTML = '<p class="sub">That movie is not on the map.</p>'; return; } if (t === s) { out.innerHTML = '<p class="sub">That is the same movie.</p>'; return; }
  const prev = new Map([[s, null]]), q = [s], used = new Set(); let n = 0;
  while (n < q.length && !prev.has(t)) { const i = q[n++]; for (const p of new Set([...A[i].cast, ...A[i].dir])) { if (used.has(p)) continue; used.add(p); for (const j of filmsOf(p)) if (!prev.has(j)) { prev.set(j, [i, p]); q.push(j); } } }
  if (!prev.has(t)) { out.innerHTML = '<p class="sub">No chain of actors or directors links these two.</p>'; return; }
  const steps = []; let i = t; while (prev.get(i)) { const [f, p] = prev.get(i); steps.unshift([i, p]); i = f; }
  out.innerHTML = `<div class="path"><b>${plural(steps.length, "step")}, through actors and directors</b><span>${esc(A[s].name)}</span>${steps.map(([j, p]) => `<small>${esc(person(P[p]))}</small><button data-a="${j}">${esc(A[j].name)} (${A[j].year})</button>`).join("")}</div>`;
});

/* ---------- your taste: how far each director, actor, style and so on pulls your ratings up or down ---------- */
// [movies needed before it counts much, weight]. Weights were fitted on held-back ratings; subject, studio and franchise added nothing.
const PULL = { dir: [3, .2], cast: [5, .15], genre: [12, .6], writer: [5, .1], decade: [12, .4] }, LIKE = .6;
const critOf = a => a.rt ?? a.mc ?? null;
function train(l = A.filter(a => my(a) != null)) {
  const mean = avg(l.map(my)), c = l.filter(a => critOf(a) != null), cm = avg(c.map(critOf)) ?? 60; let xy = 0, xx = 400; for (const a of c) { const d = critOf(a) - cm; xy += d * (my(a) - mean); xx += d * d; }
  const b = xy / xx, eff = {}, res = new Map(l.map(a => [a, my(a) - mean - (critOf(a) == null ? 0 : b * (critOf(a) - cm))]));
  for (const k in PULL) eff[k] = new Map([...collect(k, l)].map(([v, f]) => [v, f.reduce((s, a) => s + res.get(a), 0) / (f.length + PULL[k][0])]));
  return { mean, cm, b, eff, w: new Map(l.map(a => [a.i, res.get(a)])) };
}
function predict(a) {
  model ||= train(); const { mean, cm, b, eff, w } = model; let s = mean + (critOf(a) == null ? 0 : b * (critOf(a) - cm));
  for (const k in PULL) { const l = keysOf(a, k).map(v => eff[k].get(v) || 0); if (l.length) s += l.reduce((x, y) => x + y, 0) / Math.sqrt(l.length) * PULL[k][1]; }
  let n = 0, d = 1.5; for (const [j, v] of a.sim) if (w.has(j)) { const g = (v / 100) ** 2; n += g * w.get(j); d += g; } return Math.max(.5, Math.min(10, s + n / d * LIKE));
}
const because = a => a.sim.filter(([j]) => my(A[j]) >= model.mean + .5).map(([j, s]) => [A[j], s * my(A[j])]).sort((x, y) => y[1] - x[1]).slice(0, 2).map(x => `${x[0].name} (${one(my(x[0]))})`);

/* ---------- lists ---------- */
const WHO = { films: "Movies", dir: "Directors", cast: "Actors", writer: "Writers", music: "Composers", series: "Franchises", studio: "Studios" }, CH = { gross: "Box office", real: "Box office, inflation adjusted", rt: "Tomatometer", n: "Number of movies", links: "Worldwide fame", mine: "My rating" };
const about = () => `Data from Wikipedia and Wikidata, ${esc(D.asof)}. Box office is worldwide where Wikipedia lists it, and older totals are often incomplete. Inflation uses US consumer prices. Worldwide fame counts the languages with a Wikipedia article about a movie. Posters and summaries load live from Wikipedia, whose text is under <a target="_blank" rel="noopener" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA</a>.`;
function charts() {
  const on = A.filter(a => a.on), k = st.chart, f = st.who === "films", mean = k === "rt" || k === "mine", least = k === "rt" ? 4 : 3; let h;
  const fmt = v => k === "gross" || k === "real" ? usd(v) : k === "rt" ? Math.round(v) + "%" : k === "mine" ? one(v) : k === "n" ? plural(v, "movie") : f ? plural(v, "language") : v.toLocaleString(), g = a => k === "mine" ? my(a) : a[k];
  if (f) { const l = on.filter(g).sort((a, b) => g(b) - g(a) || b.links - a.links).slice(0, 100), m = l.length && g(l[0]); h = l.map((a, n) => row(a, `${n + 1}. ${a.year}. ${[directors(a), tagline(a)].filter(Boolean).join(". ")}`, fmt(g(a)), g(a) / m)).join(""); }
  else {
    const l = [...collect(st.who, on)].map(([v, l]) => { const x = l.map(g).filter(x => x != null); return { v, l, s: k === "n" ? l.length : mean ? (x.length >= least ? avg(x) : 0) : x.reduce((s, y) => s + y, 0) }; }).filter(x => x.s).sort((a, b) => b.s - a.s || b.l.length - a.l.length).slice(0, 100), m = l[0]?.s;
    h = l.map((x, n) => grow(st.who, x.v, `${n + 1}. ${plural(x.l.length, "movie")}, including ${[...x.l].sort((a, b) => b.links - a.links).slice(0, 2).map(a => a.name).join(" and ")}`, fmt(x.s), x.s / m, mode(x.l.map(a => a.fam))[0][0])).join("");
  }
  $("list").innerHTML = `<div class="in"><h2>Biggest ${esc(WHO[st.who].toLowerCase())}</h2><p class="note">Follows the filters above.${f || k === "n" ? "" : mean ? ` Averages need at least ${least} movies.` : " Adds up every movie on this map they worked on."}</p>
  <div class="seg">${Object.entries(WHO).map(([id, n]) => `<button data-who="${id}" aria-pressed="${id === st.who}">${n}</button>`).join("")}</div><div class="two"><label>Rank by <select id="ch">${Object.entries(CH).filter(x => !(f && x[0] === "n")).map(([id, n]) => `<option value="${id}" ${id === k ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
  <ul class="rows">${h || `<li class="sub">${k === "mine" ? "No ratings of yours match. You can add some in For you." : "Nothing matches these filters."}</li>`}</ul><p class="note">${about()}</p></div>`;
}
function forYou() {
  const n = rated(), wl = A.filter(want), tab = n >= 15 ? st.tab : wl.length ? "watch" : "none"; let body = "", lead = "";
  if (n) model ||= train();
  if (tab === "recs") {
    lead = "Movies you have not rated, with a guess at your score. It looks at how you rate each director, actor, writer, style and decade, at similar movies, and at the critics. Use the filters above to narrow it.";
    body = A.filter(a => a.on && my(a) == null).map(a => [a, predict(a)]).sort((x, y) => y[1] - x[1]).slice(0, 80).map(([a, p]) => { const w = because(a); return row(a, `${a.year}. ${w.length ? "You liked " + w.join(" and ") : tagline(a)}${want(a) ? ". On your watchlist" : ""}`, "about " + one(p), p / 10); }).join("");
  } else if (tab === "watch") {
    lead = n >= 15 ? "Your watchlist, with the ones you are likely to enjoy most first." : "Your watchlist.";
    body = wl.filter(a => a.on).map(a => [a, n >= 15 ? predict(a) : null]).sort((x, y) => y[1] - x[1]).map(([a, p]) => row(a, `${a.year}. ${tagline(a)}`, p ? "about " + one(p) : "", p && p / 10)).join("");
  } else if (tab === "taste") {
    const k = st.taste, least = k === "genre" || k === "decade" ? 5 : 3, mean = myMean(), l = [...collect(k, A.filter(a => a.on && my(a) != null))].filter(x => x[1].length >= least).map(([v, f]) => [v, f, shrink(f.map(my), mean, 2)]).sort((x, y) => y[2] - x[2]);
    lead = `Your favorites among those you have rated at least ${least} times. Many good movies rank above a few.`;
    body = `<div class="two"><label>Show <select id="taste">${["dir", "cast", "genre", "series", "theme", "place", "writer", "music", "studio", "decade", "source"].map(x => `<option value="${x}" ${x === k ? "selected" : ""}>${BY[x][0]}</option>`).join("")}</select></label></div><ul class="rows">` + l.slice(0, 60).map(([v, f], i) => grow(k, v, `${i + 1}. ${plural(f.length, "movie")}, best: ${[...f].sort((a, b) => my(b) - my(a)).slice(0, 2).map(a => a.name).join(" and ")}`, one(avg(f.map(my))), avg(f.map(my)) / 10, mode(f.map(a => a.fam))[0][0])).join("") + "</ul>";
  } else if (tab === "gap") {
    const l = A.filter(a => a.on && my(a) != null && a.rt != null), z = g => { const m = avg(l.map(g)), s = Math.sqrt(avg(l.map(a => (g(a) - m) ** 2))) || 1; return a => (g(a) - m) / s; }, f = z(my), g = z(a => a.rt), d = l.map(a => [a, f(a) - g(a)]).sort((x, y) => y[1] - x[1]), r = ([a]) => row(a, `${a.year}. ${tagline(a)}`, `You ${one(my(a))}, critics ${a.rt}%`);
    lead = "Where you and the critics disagree most, after allowing for how harsh each of you is."; if (d.length) body = `<h3>You liked more than critics did</h3><ul class="rows">${d.slice(0, 20).map(r).join("")}</ul><h3>Critics liked more than you did</h3><ul class="rows">${d.slice(-20).reverse().map(r).join("")}</ul>`;
  }
  const on = v => `aria-pressed="${tab === v}"`;
  $("list").innerHTML = `<div class="in"><h2>For you</h2><p class="note">${n ? `You have rated ${plural(n, "movie")} on this map, averaging ${one(myMean())}. Ratings stay in this browser.` : "Load your ratings, or rate at least 15 movies by clicking them on the map, and this page suggests what to watch next."}</p>
  ${tab !== "none" ? `<div class="seg">${n >= 15 ? `<button data-tab="recs" ${on("recs")}>Suggestions</button>` : ""}<button data-tab="watch" ${on("watch")}>Watchlist (${wl.length})</button>${n >= 15 ? `<button data-tab="taste" ${on("taste")}>My favorites</button><button data-tab="gap" ${on("gap")}>Me against the critics</button>` : ""}</div><p class="note">${lead}</p>` : ""}
  ${body.startsWith("<li") ? `<ul class="rows">${body}</ul>` : body || (tab !== "none" ? '<p class="sub">Nothing matches.</p>' : "")}
  <details id="load1" ${n || wl.length ? "" : "open"}><summary>Load ratings from Letterboxd or IMDb</summary><div id="drop"><label for="files"><b>Choose files</b> or drop them here</label><input id="files" type="file" multiple accept=".csv"><p class="sub">They are read on your device and never uploaded.</p></div>
   <p class="note"><b>Letterboxd:</b> open Settings, then Data, then Export your data. Unzip it and load ratings.csv and watchlist.csv.</p><p class="note"><b>IMDb:</b> open Your ratings, choose Export, and load the file it makes.</p><p class="note"><b>Any spreadsheet:</b> save it as CSV with columns called Title, Year and Rating (out of 10).</p><p class="sub" id="imported" aria-live="polite"></p>${n || wl.length ? '<button id="dl">Download my ratings</button> <button id="wipe">Remove all my ratings</button>' : ""}</details><p class="note">${about()}</p></div>`;
}
function csv(t) {
  const rows = [[]]; let f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c !== '"') f += c; else if (t[i + 1] === '"') { f += c; i++; } else q = false; } else if (c === '"') q = true; else if (c === ",") { rows.at(-1).push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; rows.at(-1).push(f); f = ""; rows.push([]); } else f += c; }
  rows.at(-1).push(f); return rows.filter(r => r.length > 1);
}
async function importFiles(files) {
  let n = 0, w = 0; const miss = [], bad = [], ids = new Map(A.filter(a => a.imdb).map(a => [a.imdb, a]));
  for (const file of files) {
    const r = csv(await file.text()), h = (r.shift() || []).map(x => x.trim().toLowerCase()), c = (...l) => l.map(x => h.indexOf(x)).find(x => x >= 0) ?? -1, ct = c("name", "title"), cy = c("year"), cr = c("your rating", "rating"), ci = c("const"), stars = h.includes("letterboxd uri"); // Letterboxd rates out of 5
    if (ct < 0) { bad.push(file.name); continue; }
    for (const x of r) {
      const t = x[ct]?.trim(); if (!t) continue; const a = ids.get(x[ci]) || find(t, parseInt(x[cy], 10)), v = cr < 0 ? NaN : parseFloat(x[cr]); if (!a) { miss.push(t); continue; }
      if (v >= 0) { mine.set(a.q, { r: Math.min(10, stars ? v * 2 : v) }); n++; } else if (my(a) == null) { mine.set(a.q, { r: null, w: 1 }); w++; }
    }
  }
  save(); refilter(); $("imported").textContent = [n && `Added ${plural(n, "rating")}.`, w && `Added ${w} to your watchlist.`, miss.length && `Not on this map: ${miss.slice(0, 25).join(", ")}${miss.length > 25 ? ` and ${miss.length - 25} more` : ""}.`, bad.length && `${bad.join(", ")} has no Title column, so it was skipped.`].filter(Boolean).join(" ") || "Nothing to read in that file."; $("load1").open = true;
}
const find = (t, y) => { const l = (index.get(fold(t)) || []).map(i => A[i]); return y ? l.filter(a => Math.abs(a.year - y) <= 1).sort((a, b) => Math.abs(a.year - y) - Math.abs(b.year - y))[0] : l[0]; };
const byName = t => { const m = t.match(/^(.*) \((\d{4})\)$/); return (m ? find(m[1], +m[2]) : find(t))?.i ?? -1; };
$("list").addEventListener("change", e => { const t = e.target; if (t.id === "files") importFiles([...t.files]); else if (t.id === "ch") { st.chart = t.value; charts(); } else if (t.id === "taste") { st.taste = t.value; forYou(); } });
for (const t of ["dragover", "dragleave", "drop"]) $("list").addEventListener(t, e => { const d = e.target.closest?.("#drop"); if (!d) return; e.preventDefault(); d.classList.toggle("over", t === "dragover"); if (t === "drop") importFiles([...e.dataTransfer.files]); });
$("list").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.a) go(+b.dataset.a); else if (b.dataset.g) jump(b.dataset.g); else if (b.dataset.who) { st.who = b.dataset.who; if (st.who === "films" && st.chart === "n") st.chart = "gross"; charts(); } else if (b.dataset.tab) { st.tab = b.dataset.tab; forYou(); }
  else if (b.id === "dl") { const q = s => `"${String(s).replace(/"/g, '""')}"`, l = A.filter(a => mine.has(a.q)), u = URL.createObjectURL(new Blob(["﻿Title,Year,Rating\n" + l.map(a => [q(a.name), a.year, my(a) ?? ""].join(",")).join("\n")], { type: "text/csv" })), x = document.createElement("a"); x.href = u; x.download = "my-movie-ratings.csv"; x.click(); setTimeout(() => URL.revokeObjectURL(u), 1e3); }
  else if (b.id === "wipe" && confirm("Remove all your ratings and your watchlist from this browser?")) { mine.clear(); save(); refilter(); }
});

/* ---------- degrees of any actor ---------- */
const dg = { from: null, to: null, step: 1, run: 0, top: "" }; let dgBy, dgSpread;
const actorHash = () => dg.from == null ? "" : `degrees=${encodeURIComponent(P[dg.from])}${dg.to == null ? "" : "&to=" + encodeURIComponent(P[dg.to])}`;
let actors; const actorList = () => actors ||= [...collect("cast", A)].map(([v, l]) => ({ v, n: l.length, key: fold(person(P[v])) })).sort((a, b) => b.n - a.n);
const twins = v => actorList().some(x => x.v !== v && x.key === fold(person(P[v])));
const label = v => v == null ? "" : twins(v) ? P[v] : person(P[v]);
function findActor(t) { const k = fold(t); if (!k) return null; const full = actorList().find(x => fold(P[x.v]) === k), l = actorList(); return (full || l.find(x => x.key === k) || l.find(x => x.key.startsWith(k)) || l.find(x => x.key.includes(k)))?.v ?? -1; }
function degrees(shuffle) {
  if (dg.from == null) dg.from = findActor("Kevin Bacon"); if (dg.from < 0) dg.from = actorList()[0].v;
  dgBy = Degrees.graph(A.filter(a => a.on)); const on = dgBy.has(dg.from), c = label(dg.from), poss = c + (c.endsWith("s") ? "’" : "’s"); dgSpread = Degrees.spread(dgBy, dg.from); hash(actorHash());
  const { dist } = dgSpread, rings = []; let found = null; for (const [p, d] of dist) if (d) (rings[d] ||= []).push(p); if (!rings[dg.step]) dg.step = 1;
  const far = rings.length - 1, most = Math.max(1, ...rings.map(x => x?.length || 0)), out = dgBy.size - dist.size; let res = "";
  if (on && dg.to != null) {
    const t = label(dg.to), w = dg.to === dg.from ? null : Degrees.chain(dgBy, dgSpread, dg.to, shuffle);
    found = w; if (dg.to === dg.from) res = `<p class="big">That is the same person, so zero degrees.</p>`;
    else if (!w) res = `<p class="big">${dgBy.has(dg.to) ? `No chain links ${esc(c)} and ${esc(t)}.` : `${esc(t)} is not in any movie that matches the filters above.`}</p>`;
    else res = `<p class="big">${esc(t)} is ${plural(w.steps.length, "degree")} from ${esc(c)}.</p>
      <ol class="chain"><li><button class="face" data-g="cast:${dg.from}" data-t="${esc(P[dg.from])}"><i class="ph"></i><b>${esc(c)}</b></button></li>${w.steps.map(({ film: a, actor: p }) => `<li><button class="film" data-film="${a.i}" data-t="${esc(a.wiki || a.name)}"><i class="ph" style="--c:var(--f${a.fam})"></i><span>was in <b>${esc(a.name)}</b> (${a.year}) with</span></button></li><li><button class="face" data-g="cast:${p}" data-t="${esc(P[p])}"><i class="ph"></i><b>${esc(label(p))}</b></button></li>`).join("")}</ol>
      ${w.n > 1 ? `<div class="two"><button id="dgmore">Show another chain</button><span class="sub">One of ${w.n.toLocaleString()} equally short chains.</span></div>` : '<p class="sub">This is the only chain this short.</p>'}`;
  }
  const ring = (rings[dg.step] || []).sort((a, b) => dgBy.get(b).length - dgBy.get(a).length);
  $("list").innerHTML = `<div class="in"><h2>Degrees of ${esc(c)}</h2><p class="note">Put any actor at the center, then pick someone else to see how few shared movies it takes to link them. The filters above apply, so you can allow only the 1980s, only horror, or only movies you rated.</p>
  <div class="pair"><label>Center <input id="dgfrom" list="dgnames" value="${esc(c)}" autocomplete="off"></label><button id="dgswap" ${dg.to == null ? "disabled" : ""}>Swap</button><label>Link to <input id="dgto" list="dgnames" value="${esc(label(dg.to))}" placeholder="Any actor" autocomplete="off"></label><button id="dgrand">Random actor</button></div><datalist id="dgnames"></datalist>
  ${on && far > 0 ? `<div id="ringbox"><canvas id="rings" aria-label="Rings around ${esc(c)}, one for each degree of separation. The lists below hold the same people."></canvas><div id="ringtip" hidden></div><div id="ringzoom"><button data-rz="1.6" aria-label="Zoom in">+</button><button data-rz="0.625" aria-label="Zoom out">−</button><button data-rz="0">Fit</button></div></div><p class="note ringnote">Each dot is an actor, bigger with more movies and colored by the kind they make most. Choose one to light up the chain. Zoom in and drag to read more names.</p>` : ""}
  <div id="dgres" aria-live="polite">${dg.miss ? `<p class="big">No actor called ${esc(dg.miss)} is on this map.</p>` : on ? res : `<p class="big">${esc(c)} is not in any movie that matches the filters above.</p>`}</div>
  ${on && far > 0 ? `<h3>How far everyone is from ${esc(c)}</h3><p class="note">${esc(poss)} average is ${Degrees.average(dist).toFixed(2)} degrees over ${plural(dist.size - 1, "actor")}.${out ? ` ${plural(out, "actor")} cannot be reached.` : ""} Choose a row to see who is there.</p>
  <ul class="rows">${rings.map((x, d) => x ? `<li><button class="r" data-step="${d}" aria-pressed="${d === dg.step}"><span class="n">${plural(d, "degree")}${bar(x.length / most, 5)}</span><span class="v">${plural(x.length, "actor")}</span></button></li>` : "").join("")}</ul>
  <h3>${dg.step === 1 ? `Shared a movie with ${esc(c)}` : `${dg.step} degrees away`}</h3><div class="tags">${ring.slice(0, 40).map(p => `<button data-to="${p}">${esc(label(p))}</button>`).join("")}</div>${ring.length > 40 ? `<p class="sub">The 40 with the most movies, out of ${ring.length.toLocaleString()}.</p>` : ""}` : ""}
  <h3>Who makes the best center?</h3><div id="dgtop">${dg.top || `<p class="note">Compares the 200 actors with the most movies by how few steps it takes them to reach everyone else.</p><button id="dgrank">Rank them</button>`}</div>
  <p class="note">Counts the main cast that Wikipedia lists for the ${A.filter(a => a.on).length.toLocaleString()} movies shown, including voice roles. Small parts are left out, so some numbers are higher than in the full game. ${about()}</p></div>`;
  faces(); ringShow(found);
}
/* the circle: center actor in the middle, one ring per degree */
const rg = { for: null, lay: null, z: 1, x: 0, y: 0, hot: null, path: null, t0: 0, raf: 0, size: 0 };
const famOf = p => (rg.fam ||= new Map()).get(p) ?? (rg.fam.set(p, mode(filmsOf(p).filter(i => A[i].cast.includes(p)).map(i => A[i].fam))[0][0]), rg.fam.get(p));
const ringDraw = () => { if (!rg.raf) rg.raf = requestAnimationFrame(ringPaint); };
function ringShow(found) {
  const c = $("rings"); if (!c) return; if (rg.for !== dg.from || !rg.lay) { rg.lay = Degrees.rings(dgBy, dgSpread); rg.for = dg.from; Object.assign(rg, { z: 1, x: 0, y: 0, t0: calm.matches ? 0 : performance.now() }); }
  rg.hot = null; rg.path = found ? [{ p: dg.from }, ...found.steps.map(s => ({ p: s.actor, a: s.film }))] : null; c.classList.toggle("zoomed", rg.z > 1); new ResizeObserver((_, o) => c.isConnected ? ringPaint() : o.disconnect()).observe(c); ringDraw();
}
const trail = p => { const l = []; for (let q = p; q !== dg.from; q = rg.lay.back.get(q).q) l.unshift({ p: q, a: rg.lay.back.get(q).a }); return [{ p: dg.from }, ...l]; };
function ringPaint() {
  rg.raf = 0; const c = $("rings"); if (!c || !rg.lay) return; const w = c.clientWidth, dpr = devicePixelRatio || 1; if (!w) return; if (c.width !== Math.round(w * dpr)) c.width = c.height = Math.round(w * dpr); rg.size = w;
  const g = c.getContext("2d"), t = rg.t0 ? Math.min(1, (performance.now() - rg.t0) / 700) : 1, grow = 1 - (1 - t) ** 3, R = (w / 2 - 6) * rg.z * grow, cx = w / 2 + rg.x, cy = w / 2 + rg.y, { spot, bands } = rg.lay, path = rg.hot != null ? trail(rg.hot) : rg.path, lit = path && new Set(path.map(s => s.p));
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, w);
  for (const b of [...bands].reverse()) { g.fillStyle = b.d % 2 ? col.card : col.bg; g.beginPath(); g.arc(cx, cy, b.r1 * R, 0, 7); g.fill(); g.strokeStyle = col.line; g.lineWidth = 1; g.stroke(); }
  g.fillStyle = col.bg; g.beginPath(); g.arc(cx, cy, bands[0].r0 * R, 0, 7); g.fill(); const seen = [];
  for (const s of spot.values()) {
    if (!s.d) continue; s.sx = cx + s.x * R; s.sy = cy + s.y * R; s.sr = Math.max(.8, s.r * R); if (s.sx < -s.sr || s.sx > w + s.sr || s.sy < -s.sr || s.sy > w + s.sr) continue; seen.push(s);
    g.globalAlpha = lit ? .22 : 1; g.fillStyle = col.f[famOf(s.p)]; g.beginPath(); g.arc(s.sx, s.sy, s.sr, 0, 7); g.fill();
  }
  g.globalAlpha = 1; const me = spot.get(dg.from); me.sx = cx; me.sy = cy; me.sr = me.r * R;
  if (path) { g.strokeStyle = col.ink; g.lineWidth = 3; g.lineJoin = "round"; g.beginPath(); path.forEach((s, i) => { const o = spot.get(s.p); i ? g.lineTo(o.sx, o.sy) : g.moveTo(o.sx, o.sy); }); g.stroke(); for (const s of path.slice(1)) { const o = spot.get(s.p), q = Math.max(6, o.sr); g.fillStyle = col.f[famOf(s.p)]; g.beginPath(); g.arc(o.sx, o.sy, q, 0, 7); g.fill(); g.strokeStyle = col.ink; g.lineWidth = 2; g.stroke(); } }
  g.fillStyle = col.ink; g.beginPath(); g.arc(cx, cy, Math.max(6, me.sr), 0, 7); g.fill();
  if (t < 1) return ringDraw(); g.textAlign = "center"; g.textBaseline = "middle"; const boxes = [];
  const put = (s, x, y, px, wt, force, ink = col.ink) => { g.font = `${wt} ${px}px Archivo, system-ui, sans-serif`; const m = g.measureText(s).width / 2 + 3; if (force) x = Math.max(m, Math.min(w - m, x)); const b = [x - m, y - px * .62, x + m, y + px * .62]; if (!force && (b[0] < 0 || b[2] > w || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]))) return; boxes.push(b); g.strokeStyle = col.bg; g.lineWidth = 4; g.lineJoin = "round"; g.strokeText(s, x, y); g.fillStyle = ink; g.fillText(s, x, y); };
  const hub = Math.max(6, me.sr); boxes.push([cx - hub, cy - hub, cx + hub, cy + hub]); put(label(dg.from), cx, cy + Math.max(6, me.sr) + 11, 15, 800, true); if (path) for (const s of path.slice(1)) { // the first side with room, or above if there is none
    const o = spot.get(s.p), t = label(s.p), q = Math.max(6, o.sr); g.font = "800 14px Archivo, system-ui, sans-serif"; const h = g.measureText(t).width / 2 + q + 7, up = o.sy < cy ? -1 : 1, n = boxes.length;
    for (const [x, y] of [[0, up * (q + 11)], [0, -up * (q + 11)], [h, 0], [-h, 0]]) { put(t, o.sx + x, o.sy + y, 14, 800, false); if (boxes.length > n) break; } if (boxes.length === n) put(t, o.sx, o.sy - q - 11, 14, 800, true);
  }
  for (const b of bands) { const h = (b.r1 - b.r0) * R; if (h > 8) put(h < 15 || w < 500 ? String(b.d) : plural(b.d, "degree"), cx, cy - (b.r0 + b.r1) / 2 * R, h < 15 ? 11 : 13, 800, false, col.mute); }
  if (!path) { const fame = s => dgBy.get(s.p).length * (1 + 1 / s.d); seen.sort((a, b) => fame(b) - fame(a)); let left = Math.round((w < 500 ? 14 : 40) * Math.min(5, rg.z)); for (const s of seen.slice(0, 1500)) { if (left <= 0) break; const n = boxes.length; put(label(s.p), s.sx, s.sy + s.sr + 8, 12, 500); if (boxes.length > n) left--; } }
}
const ringAt = e => { const b = $("rings").getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, reach = e.pointerType === "touch" ? 14 : 6; let best = null, bd = reach; if (rg.lay) for (const s of rg.lay.spot.values()) { if (!s.d || s.sx == null) continue; const d = Math.hypot(s.sx - x, s.sy - y) - s.sr; if (d < bd) { bd = d; best = s.p; } } return { p: best, x, y }; };
function ringZoom(f) { if (!f) Object.assign(rg, { z: 1, x: 0, y: 0 }); else { const z = Math.max(1, Math.min(12, rg.z * f)), k = z / rg.z; rg.x *= k; rg.y *= k; rg.z = z; ringKeep(); } $("rings").classList.toggle("zoomed", rg.z > 1); ringDraw(); }
const ringKeep = () => { const m = rg.size / 2 * (rg.z - 1); rg.x = Math.max(-m, Math.min(m, rg.x)); rg.y = Math.max(-m, Math.min(m, rg.y)); };
let ringDrag = null;
$("list").addEventListener("pointerdown", e => { if (e.target.id !== "rings") return; ringDrag = { x: e.clientX, y: e.clientY, far: 0 }; if (rg.z > 1) e.target.setPointerCapture(e.pointerId); });
$("list").addEventListener("pointermove", e => {
  if (e.target.id !== "rings") return; const tip = $("ringtip");
  if (ringDrag && e.buttons) { const dx = e.clientX - ringDrag.x, dy = e.clientY - ringDrag.y; ringDrag.x = e.clientX; ringDrag.y = e.clientY; ringDrag.far += Math.abs(dx) + Math.abs(dy); if (rg.z > 1) { rg.x += dx; rg.y += dy; ringKeep(); tip.hidden = true; ringDraw(); } return; }
  if (e.pointerType === "touch") return; const { p, x, y } = ringAt(e); e.target.classList.toggle("hot", p != null); tip.hidden = p == null;
  if (p != null) { const l = trail(p); tip.innerHTML = `<b>${esc(label(p))}</b>${plural(l.length - 1, "degree")}, ${plural(dgBy.get(p).length, "movie")}<br>${l.slice(1).map((s, i) => `${esc(s.a.name)} with ${esc(label(l[i].p))}`).reverse().join("<br>")}`; tip.style.left = Math.max(0, Math.min(x + 14, rg.size - 262)) + "px"; tip.style.top = y + 16 + "px"; }
  if (p !== rg.hot) { rg.hot = p; ringDraw(); }
});
$("list").addEventListener("pointerup", e => { if (e.target.id !== "rings" || !ringDrag) return; const far = ringDrag.far; ringDrag = null; if (far > 8) return; const { p } = ringAt(e); if (p == null) { if (dg.to == null) return; dg.to = null; } else dg.to = p; dg.miss = ""; const y = $("list").scrollTop; degrees(); $("list").scrollTop = y; });
$("list").addEventListener("pointercancel", () => { ringDrag = null; });
$("list").addEventListener("pointerout", e => { if (e.target.id === "rings" && rg.hot != null) { rg.hot = null; $("ringtip").hidden = true; ringDraw(); } });
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => setTimeout(ringDraw, 50)); document.fonts?.ready.then(ringDraw);
async function faces() { // photos and posters for the chain, live from Wikipedia
  const els = [...document.querySelectorAll(".chain [data-t]")], run = ++dg.run; if (!els.length) return;
  try {
    const q = new URLSearchParams({ action: "query", format: "json", formatversion: 2, origin: "*", redirects: 1, prop: "pageimages", piprop: "thumbnail", pithumbsize: 200, pilimit: 50, pilicense: "any", titles: [...new Set(els.map(e => e.dataset.t))].slice(0, 50).join("|") });
    const r = (await (await fetch("https://en.wikipedia.org/w/api.php?" + q)).json()).query, to = new Map([...(r.normalized || []), ...(r.redirects || [])].map(x => [x.from, x.to])), pic = new Map(r.pages.map(p => [p.title, p.thumbnail?.source])); if (run !== dg.run) return;
    for (const e of els) { let t = e.dataset.t; for (let n = 0; n < 3 && to.has(t); n++) t = to.get(t); const s = pic.get(t); if (!s) continue; const im = new Image(); im.alt = ""; im.onload = () => e.querySelector(".ph")?.replaceWith(im); im.src = s; }
  } catch { /* pictures are extras */ }
}
async function rankCenters() {
  const box = $("dgtop"), by = dgBy; box.innerHTML = '<p class="sub">Working it out…</p>'; await new Promise(r => setTimeout(r, 30));
  const l = [...by].sort((a, b) => b[1].length - a[1].length).slice(0, 200).map(([p, f]) => { const { dist } = Degrees.spread(by, p); return { p, n: f.length, size: dist.size, s: Degrees.average(dist) }; }), big = Math.max(...l.map(x => x.size));
  if (by !== dgBy || !$("dgtop")) return; const ok = l.filter(x => x.size > big / 2).sort((a, b) => a.s - b.s), at = ok.findIndex(x => x.p === dg.from), li = (x, i) => `<li><button class="r" data-center="${x.p}"><span class="n">${esc(label(x.p))}<small>${i + 1}. ${plural(x.n, "movie")}</small></span><span class="v">${x.s.toFixed(2)} average</span></button></li>`;
  dg.top = `<p class="note">Average degrees to every other actor, lowest first. Choose one to put them at the center.</p><ul class="rows">${ok.slice(0, 25).map(li).join("")}${at >= 25 ? li(ok[at], at) : ""}</ul>`; $("dgtop").innerHTML = dg.top;
}
$("list").addEventListener("input", e => { if (e.target.id !== "dgfrom" && e.target.id !== "dgto") return; const k = fold(e.target.value); $("dgnames").innerHTML = k ? actorList().filter(x => x.key.includes(k)).sort((a, b) => b.key.startsWith(k) - a.key.startsWith(k) || b.n - a.n).slice(0, 12).map(x => `<option value="${esc(label(x.v))}">`).join("") : ""; });
$("list").addEventListener("change", e => {
  const w = e.target.id === "dgfrom" ? "from" : e.target.id === "dgto" ? "to" : ""; if (!w) return; const t = e.target.value.trim(), v = findActor(t); dg.miss = "";
  if (v === -1) dg.miss = t; else if (v == null) { if (w === "to") dg.to = null; } else { dg[w] = v; if (w === "from") dg.step = 1; } degrees(); $(w === "from" ? "dgfrom" : "dgto").focus();
});
$("list").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || st.view !== "deg") return; const d = b.dataset; if (d.rz) return ringZoom(+d.rz); if (b.id === "dgmore") return degrees(true); if (b.id === "dgrank") return void rankCenters(); if (d.film) return select(+d.film);
  const up = () => $("list").scrollTo({ top: 0, behavior: calm.matches ? "auto" : "smooth" }); dg.miss = "";
  if (b.id === "dgswap") { [dg.from, dg.to] = [dg.to, dg.from]; dg.step = 1; degrees(); } else if (b.id === "dgrand") { const l = [...dgBy].filter(([p, f]) => f.length > 2 && p !== dg.from && p !== dg.to); if (l.length) { dg.to = l[Math.floor(Math.random() * l.length)][0]; degrees(); } }
  else if (d.step) { const y = $("list").scrollTop; dg.step = +d.step; degrees(); $("list").scrollTop = y; } else if (d.to) { dg.to = +d.to; degrees(); up(); } else if (d.center) { dg.from = +d.center; dg.step = 1; degrees(); up(); }
});

/* ---------- genre popularity over time ---------- */
const TM = { share: "Share of movies", grossShare: "Share of box office (2025$)", count: "Movies per year", gross: "Box office per year (2025$)" };
function genreShare() {
  const on = A.filter(a => a.on && a.year >= yLo);
  const fams = [...FAMS.keys()].filter(f => st.fams.has(f));
  if (st.tfoc >= 0 && !st.fams.has(st.tfoc)) st.tfoc = -1;
  if (!on.length || !fams.length) {
    $("list").innerHTML = `<div class="in"><h2>Genre popularity over time</h2><p class="note">No movies match the current filters.</p></div>`;
    return;
  }
  const y0 = Math.max(yLo, st.y0 ?? yLo), y1 = Math.min(yHi, st.y1 ?? yHi);
  const years = []; for (let y = y0; y <= y1; y++) years.push(y);
  const idx = new Map(years.map((y, i) => [y, i]));
  const rawC = fams.map(() => new Float64Array(years.length));
  const rawG = fams.map(() => new Float64Array(years.length));
  const topByY = years.map(() => new Map());
  const fPos = new Map(fams.map((f, i) => [f, i]));
  for (const a of on) {
    const yi = idx.get(a.year), fi = fPos.get(a.fam); if (yi == null || fi == null) continue;
    rawC[fi][yi] += 1; rawG[fi][yi] += a.real || a.gross || 0;
    const prev = topByY[yi].get(a.fam);
    if (!prev || (a.real || a.gross || 0) > (prev.real || prev.gross || 0) || (!(a.real || a.gross) && a.links > prev.links)) topByY[yi].set(a.fam, a);
  }
  const useGross = st.tmetric === "grossShare" || st.tmetric === "gross";
  const isShare = st.tmetric === "share" || st.tmetric === "grossShare";
  const src = useGross ? rawG : rawC;
  const half = Math.floor(st.tsmooth / 2);
  const sm = fams.map((_, fi) => years.map((_, yi) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, yi - half); k <= Math.min(years.length - 1, yi + half); k++) { s += src[fi][k]; c++; }
    return c ? s / c : 0;
  }));
  const tot = years.map((_, yi) => fams.reduce((s, _, fi) => s + sm[fi][yi], 0));
  const vals = fams.map((_, fi) => years.map((_, yi) => isShare ? (tot[yi] > 0 ? sm[fi][yi] / tot[yi] * 100 : 0) : sm[fi][yi]));
  const yMax = isShare ? 100 : Math.max(1, ...tot);

  const W = 860, H = 350, L = 52, R = 16, T = 14, B = 32, iw = W - L - R, ih = H - T - B;
  const xAt = i => L + (years.length > 1 ? iw * i / (years.length - 1) : iw / 2);
  const yAt = v => T + ih * (1 - v / yMax);
  const ticks = isShare ? [0, 25, 50, 75, 100] : Array.from({ length: 5 }, (_, i) => yMax * i / 4);
  const fmtY = v => isShare ? Math.round(v) + "%" : useGross ? usd(v) : Math.round(v).toLocaleString();
  const grid = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${yAt(t).toFixed(1)}" y2="${yAt(t).toFixed(1)}"/><text x="${L - 8}" y="${(yAt(t) + 4).toFixed(1)}" text-anchor="end">${esc(fmtY(t))}</text>`).join("");
  const step = years.length > 60 ? 10 : years.length > 25 ? 5 : 2;
  const xl = years.map((y, i) => y % step === 0 ? `<text x="${xAt(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${y}</text>` : "").join("");

  const cum = years.map(() => 0);
  const bands = fams.map((f, fi) => {
    const bot = [...cum];
    for (let i = 0; i < years.length; i++) cum[i] += vals[fi][i];
    const topPts = years.map((_, i) => `${i ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(cum[i]).toFixed(1)}`).join("");
    const botPts = years.map((_, i) => { const j = years.length - 1 - i; return `L${xAt(j).toFixed(1)},${yAt(bot[j]).toFixed(1)}`; }).join("");
    const op = st.tfoc < 0 ? .88 : st.tfoc === f ? .98 : .16;
    return `<path class="band" data-fam="${f}" d="${topPts}${botPts}Z" fill="var(--f${f})" opacity="${op}"/>`;
  }).join("");

  // Peak decade per active genre family
  const decMap = new Map();
  for (const a of on) {
    const dec = Math.floor(a.year / 10) * 10;
    let d = decMap.get(dec); if (!d) decMap.set(dec, d = { tot: 0, by: new Map() });
    const w = useGross ? (a.real || a.gross || 0) : 1;
    d.tot += w;
    let e = d.by.get(a.fam); if (!e) d.by.set(a.fam, e = { w: 0, top: a });
    e.w += w;
    if ((a.real || a.gross || 0) > (e.top.real || e.top.gross || 0)) e.top = a;
  }
  const peaks = fams.map(f => {
    let bestDec = null, bestShare = -1, bestFilm = null;
    for (const [dec, d] of decMap) {
      if (d.tot <= 0) continue;
      const e = d.by.get(f); if (!e) continue;
      const sh = e.w / d.tot;
      if (sh > bestShare) { bestShare = sh; bestDec = dec; bestFilm = e.top; }
    }
    return bestDec == null ? "" : `<li><button class="r" data-a="${bestFilm.i}"><i class="dot" style="--c:var(--f${f})"></i><span class="n">${esc(FAMS[f])}<small>Peaked in the ${bestDec}s (${Math.round(bestShare * 100)}% ${useGross ? "of box office" : "of movies"}) · e.g. ${esc(bestFilm.name)} (${bestFilm.year})</small>${bar(bestShare, f)}</span><span class="v">${bestDec}s</span></button></li>`;
  }).join("");

  $("list").innerHTML = `<div class="in"><h2>Genre popularity over time</h2>
    <p class="note">See when each genre family rose and fell across ${years[0]}–${years.at(-1)}. Follows the filters above. Hover the chart for any year, or click a genre to highlight it.</p>
    <div class="seg">${Object.entries(TM).map(([k, n]) => `<button data-tmetric="${k}" aria-pressed="${st.tmetric === k}">${n}</button>`).join("")}</div>
    <div class="two"><label>Smoothing <select id="tsmooth"><option value="1" ${st.tsmooth === 1 ? "selected" : ""}>Exact year</option><option value="5" ${st.tsmooth === 5 ? "selected" : ""}>5-year average</option><option value="10" ${st.tsmooth === 10 ? "selected" : ""}>10-year average</option></select></label></div>
    <div id="gchart"><svg id="gsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stacked area chart of genre popularity over time"><g class="grid">${grid}</g>${bands}${xl}<line class="hair" id="ghair" x1="0" x2="0" y1="${T}" y2="${H - B}" hidden/></svg><div id="gtip" hidden></div></div>
    <div class="gleg">${fams.map(f => `<button data-tfoc="${f}" class="${st.tfoc >= 0 && st.tfoc !== f ? "dim" : ""}" aria-pressed="${st.tfoc === f}"><i class="dot" style="--c:var(--f${f})"></i>${esc(FAMS[f])}</button>`).join("")}${st.tfoc >= 0 ? `<button data-tfoc="-1">Show all</button>` : ""}</div>
    <h3>Peak decade by genre</h3><ul class="rows">${peaks}</ul>
    <p class="note">${about()}</p></div>`;

  const svg = $("gsvg"), hair = $("ghair"), tip = $("gtip"), box = $("gchart");
  const showYear = e => {
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const sx = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(years.length - 1, Math.round((sx - L) / iw * (years.length - 1))));
    const x = xAt(i); hair.setAttribute("x1", x.toFixed(1)); hair.setAttribute("x2", x.toFixed(1)); hair.hidden = false;
    const rows = fams.map((f, fi) => ({ f, v: vals[fi][i] })).sort((a, b) => b.v - a.v);
    const pickFam = st.tfoc >= 0 ? st.tfoc : rows[0]?.f;
    const topF = topByY[i].get(pickFam) || [...topByY[i].values()].sort((a, b) => (b.real || b.gross || 0) - (a.real || a.gross || 0))[0];
    tip.innerHTML = `<b>${years[i]}</b>` + rows.slice(0, 6).map(({ f, v }) =>
      `<div class="gr"><span><i style="--c:var(--f${f})"></i>${esc(FAMS[f])}</span><b>${isShare ? Math.round(v) + "%" : useGross ? usd(v) : one(v)}</b></div>`).join("")
      + (topF ? `<div class="topfilm">Top ${esc(FAMS[topF.fam].split(",")[0].toLowerCase())}: ${esc(topF.name)}</div>` : "");
    tip.hidden = false;
    const br = box.getBoundingClientRect(), lx = e.clientX - br.left;
    tip.style.left = (lx + 18 + tip.offsetWidth > br.width ? Math.max(8, lx - tip.offsetWidth - 14) : lx + 14) + "px";
    tip.style.top = Math.max(8, Math.min(e.clientY - br.top - 10, br.height - tip.offsetHeight - 8)) + "px";
  };
  svg.addEventListener("pointermove", showYear);
  svg.addEventListener("pointerleave", () => { hair.hidden = true; tip.hidden = true; });
  svg.addEventListener("click", e => { const b = e.target.closest("[data-fam]"); if (!b) return; const f = +b.dataset.fam; st.tfoc = st.tfoc === f ? -1 : f; genreShare(); });
}

/* ---------- controls ---------- */
function measure() { // keeps the middle of the map in the middle when the stage changes size
  const b = $("stage").getBoundingClientRect(); if (!b.width) return; const dpr = devicePixelRatio || 1; if (W === b.width && H === b.height && cv.width === Math.round(b.width * dpr)) return;
  const v = cam[st.view]; if (v && W) { v.x += (b.width - W) / 2; v.y += (b.height - H) / 2; } W = b.width; H = b.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
}
function byUI() {
  document.querySelectorAll("#by button").forEach(b => { const on = b.dataset.by === st.by; b.setAttribute("aria-pressed", on); if (on && innerWidth <= 860) $("by").scrollLeft = b.offsetLeft - $("by").offsetLeft - 60; });
  document.querySelectorAll("#tmode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.tm === st.tmode));
  $("rankwrap").hidden = !grouped() || inOrder(st.by) || st.by === "genre"; $("groupbar").hidden = st.view !== "map"; $("timebar").hidden = st.view !== "time";
}
function view(v) {
  st.view = v; const canvas = v === "map" || (v === "time" && st.tmode !== "share"); $("stage").hidden = !canvas; $("list").hidden = canvas; $("panel").hidden = true; st.sel = -1; st.grp = null; byUI();
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v)); hash(v === "time" ? "time=" + st.tmode : grouped() ? "by=" + st.by : ""); measure(); refilter(); if (!canvas) { $("list").scrollTop = 0; return; }
  if (!cam[v]) fit(); cam.base = cam[v].fit; draw();
}
function setTmode(m) {
  const wasCanvas = st.tmode !== "share", isCanvas = m !== "share";
  if (wasCanvas && isCanvas && st.tmode !== m) glide();
  st.tmode = m; st.sel = -1; st.grp = null; $("panel").hidden = true; byUI();
  $("stage").hidden = !isCanvas; $("list").hidden = isCanvas;
  hash("time=" + m);
  if (!isCanvas) { genreShare(); $("list").scrollTop = 0; return; }
  measure(); cam.time = null; refilter(); fit(); cam.base = cam.time.fit; draw();
}
function setBy(k, v) {
  glide(); st.by = k; st.top = 36; st.sel = -1; st.grp = v == null ? null : { k, v, f: [] }; $("panel").hidden = true; byUI(); measure(); refilter(true); fit();
  if (v != null) openGroup(k, v); else hash(k === "similar" ? "" : "by=" + k);
}
document.querySelector("nav").addEventListener("click", e => A && e.target.dataset.v && view(e.target.dataset.v));
$("tmode").addEventListener("click", e => { const m = e.target.dataset.tm; if (m && A) setTmode(m); });
$("list").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || st.view !== "time") return;
  if (b.dataset.tmetric) { st.tmetric = b.dataset.tmetric; genreShare(); }
  else if (b.dataset.tfoc != null) { const f = +b.dataset.tfoc; st.tfoc = f < 0 || st.tfoc === f ? -1 : f; genreShare(); }
});
$("list").addEventListener("change", e => { if (e.target.id === "tsmooth") { st.tsmooth = +e.target.value; genreShare(); } });
$("by").innerHTML = Object.entries(BY).map(([k, [n]]) => `<button data-by="${k}" aria-pressed="${k === "similar"}">${n}</button>`).join("");
$("by").addEventListener("click", e => { const k = e.target.dataset.by; if (!k || !A) return; if (k === "mine" && !rated()) view("you"); else setBy(k); });
$("ftoggle").onclick = () => { const o = $("filters").classList.toggle("open"); $("ftoggle").setAttribute("aria-expanded", o); };
$("fams").innerHTML = FAMS.map((f, i) => `<button data-f="${i}" aria-pressed="true"><i class="dot" style="--c:var(--f${i})"></i>${esc(f)}</button>`).join("");
const famsUI = () => document.querySelectorAll("#fams button").forEach(b => b.setAttribute("aria-pressed", st.fams.has(+b.dataset.f)));
const again = () => { if (grouped()) { glide(); refilter(true); fit(); } else if (st.view === "time" && st.tmode === "all") { glide(); cam.time = null; refilter(); fit(); } else refilter(); };
$("fams").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || !A) return; const f = +b.dataset.f;
  if (st.fams.size === FAMS.length) st.fams = new Set([f]); else st.fams.has(f) ? st.fams.delete(f) : st.fams.add(f); if (!st.fams.size) st.fams = new Set(FAMS.keys()); famsUI(); again();
});
for (const k of ["genre", "country", "size", "seen", "rank"]) $(k).onchange = e => { st[k] = e.target.value; again(); };
for (const k of ["y0", "y1"]) $(k).onchange = e => { st[k] = parseInt(e.target.value, 10) || null; again(); };
$("reset").onclick = () => { Object.assign(st, { fams: new Set(FAMS.keys()), y0: null, y1: null, genre: "", country: "", seen: "" }); for (const k of ["y0", "y1", "genre", "country", "seen"]) $(k).value = ""; famsUI(); again(); };
$("lucky").onclick = () => {
  if (!A) return; let l = A.filter(a => a.on && my(a) == null); l = rated() >= 15 ? l.map(a => [a, predict(a)]).sort((x, y) => y[1] - x[1]).slice(0, 250).map(x => x[0]) : l.filter(a => a.rt >= 75); if (l.length) go(l[Math.floor(Math.random() * l.length)].i);
};
let hit = 0, things = [];
$("q").addEventListener("input", () => {
  const t = fold($("q").value), h = $("hits"); if (!t || !A) { h.hidden = true; $("q").setAttribute("aria-expanded", false); return; }
  const s = (k, w) => (k === t ? 1e6 : k.startsWith(t) ? 1e4 : 0) + w;
  const l = [...A.filter(a => a.key.includes(t)).map(a => [s(a.key, a.links), `data-a="${a.i}"`, a.name, a.year]), ...things.filter(x => x.key.includes(t)).map(x => [s(x.key, x.n * 6), `data-g="${x.k}:${x.v}"`, x.t, `${BY[x.k][1]}, ${x.n}`])].sort((a, b) => b[0] - a[0]).slice(0, 12); hit = 0;
  h.innerHTML = l.map((x, n) => `<li role="option" aria-selected="${!n}" ${x[1]}>${esc(x[2])}<span>${esc(x[3])}</span></li>`).join("") || "<li>Nothing by that name</li>"; h.hidden = false; $("q").setAttribute("aria-expanded", true);
});
$("q").addEventListener("keydown", e => {
  const l = [...$("hits").querySelectorAll("[data-a],[data-g]")]; if (e.key === "Escape") return $("hits").hidden = true; if (!l.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hit = (hit + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length; l.forEach((x, n) => x.setAttribute("aria-selected", n === hit)); l[hit].scrollIntoView({ block: "nearest" }); }
  if (e.key === "Enter") l[hit]?.click();
});
$("hits").addEventListener("click", e => { const l = e.target.closest("[data-a],[data-g]"); if (!l) return; $("hits").hidden = true; $("q").value = ""; if (l.dataset.a) go(+l.dataset.a); else { const [k, v] = l.dataset.g.split(":"); if (st.view !== "map") view("map"); setBy(k, +v); } });
document.addEventListener("click", e => { if (!e.target.closest(".find")) $("hits").hidden = true; });
document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

/* ---------- start ---------- */
(async () => {
  try { const r = await fetch("data.json"); if (!r.ok) throw 0; D = await r.json(); } catch { $("load").textContent = "The map data did not load. Reload the page to try again."; return; }
  const [c0, cpi] = D.cpi; P = D.names.people;
  A = D.films.map((r, i) => { const a = { i }; D.cols.forEach((k, n) => a[k] = r[n]); a.key = fold(a.name); a.real = a.gross ? a.gross * cpi.at(-1) / cpi[Math.min(cpi.length - 1, Math.max(0, a.year - c0))] : null; return a; });
  index = new Map(); for (const a of A) for (const k of new Set([a.key, fold(a.wiki || a.name)])) { if (!index.has(k)) index.set(k, []); index.get(k).push(a.i); }
  const ppl = new Map(); // one search entry per person, under the job they did most
  for (const k in BY) if (BY[k][2]) for (const [v, l] of collect(k, A)) { const x = { k, v, t: nameOf(k, v), key: fold(nameOf(k, v)), n: l.length }; if (BY[k][2] !== "people") { if (l.length > 1) things.push(x); } else if (!(ppl.get(v)?.n >= x.n)) ppl.set(v, x); }
  things.push(...ppl.values());
  if (!own) try { const r = await fetch("mine.json"); if (r.ok) mine = new Map(Object.entries(await r.json()).map(([q, r]) => [q, r == null ? { r: null, w: 1 } : { r }])); } catch { /* optional private file */ }
  yHi = Math.max(...A.map(a => a.year)); timeline(); theme();
  const opts = (k, any, abc) => `<option value="">${any}</option>` + [...collect(k, A)].filter(x => x[1].length > 4).sort((p, q) => abc ? nameOf(k, p[0]).localeCompare(nameOf(k, q[0])) : q[1].length - p[1].length).map(([v, l]) => `<option value="${v}">${esc(nameOf(k, v))} (${l.length})</option>`).join("");
  $("genre").innerHTML = opts("genre", "Any", true); $("country").innerHTML = opts("country", "Anywhere");
  const dl = document.createElement("datalist"); dl.id = "names"; dl.innerHTML = A.map(a => `<option value="${esc(a.name)} (${a.year})">`).join(""); document.body.append(dl);
  const h0 = location.hash; $("load").hidden = true; measure(); cam.baseR = Math.min(1, Math.max(.5, Math.min(W, H) / 800)); cam.base = 1; view("map"); if (h0) history.replaceState(null, "", h0);
  new ResizeObserver(() => { measure(); if (st.view === "map" || st.view === "time") paint(); }).observe($("stage"));
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { theme(); draw(); }); document.fonts?.ready.then(draw);
  const fromHash = () => {
    const h = location.hash.slice(1), n = h.indexOf("="); if (!h) return; if (n < 0) { const i = A.findIndex(a => a.q === h); if (i >= 0 && i !== st.sel) go(i); return; }
    const k = h.slice(0, n); let t = h.slice(n + 1); if (k === "degrees") { const u = new URLSearchParams(h), i = s => s ? P.indexOf(s) : -1, f = i(u.get("degrees")), o = i(u.get("to")); if (f >= 0) { dg.from = f; dg.to = o < 0 ? null : o; view("deg"); } return; } if (k === "time" && ["lanes", "all", "share"].includes(t)) { st.tmode = t; view("time"); return; } try { t = decodeURIComponent(t); } catch { return; } if (k === "by") { if (BY[t] && t !== st.by) setBy(t); return; } if (!BY[k] || k === "similar") return;
    const v = BY[k][2] ? D.names[BY[k][2]].indexOf(t) : parseInt(t, 10); if (v >= 0) setBy(k, v);
  };
  addEventListener("hashchange", fromHash); fromHash();
  window.movieMap = { A, D, my, train, predict, use: m => { model = m; } }; // handy for checking the suggestions from the console
})();
}
