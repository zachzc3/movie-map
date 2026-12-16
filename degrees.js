"use strict";
/* Degrees of any actor: chains of actors who shared a movie. Works on the movies it is given, so the page's filters apply.
   A step is one shared movie. Only the cast listed in each movie's Wikipedia summary box counts. */
const Degrees = {
  graph(films) { // actor -> movies
    const by = new Map(); for (const a of films) for (const p of new Set(a.cast)) { if (!by.has(p)) by.set(p, []); by.get(p).push(a); } return by;
  },
  spread(by, from) { // how many steps every actor and movie is from this one
    const dist = new Map([[from, 0]]), film = new Map(); let edge = [from];
    for (let d = 1; edge.length; d++) { const next = []; for (const p of edge) for (const a of by.get(p) || []) { if (film.has(a)) continue; film.set(a, d); for (const q of a.cast) if (!dist.has(q)) { dist.set(q, d); next.push(q); } } edge = next; }
    return { dist, film };
  },
  // The shortest chain through the best known movies, and how many equally short ones there are. Shuffle picks a different one.
  chain(by, { dist, film }, to, shuffle) {
    if (!dist.has(to)) return null; const memo = new Map();
    const walk = p => {
      if (memo.has(p)) return memo.get(p); const d = dist.get(p); if (!d) return { s: 0, n: 1 }; const out = { s: -1, n: 0 };
      for (const a of by.get(p)) if (film.get(a) === d) for (const q of new Set(a.cast)) if (dist.get(q) === d - 1) { const w = walk(q), s = w.s + Math.log(1 + a.links) * (shuffle ? Math.random() * 3 : 1); out.n += w.n; if (s > out.s) Object.assign(out, { s, a, q }); }
      memo.set(p, out); return out;
    };
    const n = walk(to).n, steps = []; for (let p = to; dist.get(p); p = memo.get(p).q) steps.unshift({ film: memo.get(p).a, actor: p }); return { steps, n };
  },
  tree(by, { dist, film }) { // everyone's best known way back to the center: actor -> { movie, next actor in }
    const back = new Map(), score = p => back.get(p)?.s || 0;
    for (const [a, d] of film) { // movies come nearest first, so the inner ring is always settled
      let q = null; for (const p of a.cast) if (dist.get(p) === d - 1 && (q == null || score(p) > score(q))) q = p;
      const s = score(q) + Math.log(1 + a.links); for (const p of a.cast) if (dist.get(p) === d && !(back.get(p)?.s >= s)) back.set(p, { s, a, q });
    }
    return back;
  },
  // Places everyone on rings inside a circle of radius 1. People sit in the same direction as whoever links them to the center.
  rings(by, spread) {
    const { dist } = spread, back = Degrees.tree(by, spread), level = []; for (const [p, d] of dist) (level[d] ||= []).push(p);
    const far = level.length - 1, kids = new Map(); for (let d = far; d > 1; d--) for (const p of level[d]) { const q = back.get(p).q; kids.set(q, (kids.get(q) || 0) + 1 + (kids.get(p) || 0)); }
    const hub = .075, floor = Math.min(.028, .25 / Math.max(1, far)), want = level.map((l, d) => d ? Math.sqrt(l.length) * (d === 1 ? 2.6 : d === 2 ? 1.3 : 1) : 0), sum = want.reduce((x, y) => x + y, 0) || 1, room = 1 - hub - floor * far;
    const spot = new Map([[level[0][0], { p: level[0][0], d: 0, x: 0, y: 0, r: hub * .6, ang: 0 }]]), bands = []; let r0 = hub;
    for (let d = 1; d <= far; d++) {
      const l = level[d], r1 = r0 + floor + room * want[d] / sum, mid = (r0 + r1) / 2, gap = Math.min(.7, .085 / mid), span = 2 * Math.PI - 2 * gap, at = new Map();
      if (d === 1) { const all = l.reduce((s, p) => s + (kids.get(p) || 0), 0) || 1; let c = 0; for (const p of l.sort((a, b) => a - b)) { const w = .5 / l.length + .5 * (kids.get(p) || 0) / all; at.set(p, c + w / 2); c += w; } }
      else for (const p of l) at.set(p, spot.get(back.get(p).q).ang);
      l.sort((a, b) => at.get(a) - at.get(b) || a - b);
      const cell = Math.sqrt(span * mid * (r1 - r0) * .86 / l.length), rows = Math.max(1, Math.floor((r1 - r0) * .9 / cell)), cols = Math.ceil(l.length / rows), size = Math.min(cell * .42, (r1 - r0) * .36, .022);
      l.forEach((p, i) => { const c = Math.floor(i / rows), row = i % rows, t = (c + .5 + (row % 2 ? .25 : -.25)) / cols, ang = -Math.PI / 2 + gap + span * t, r = r0 + (r1 - r0) * (.05 + .9 * (row + .5) / rows); spot.set(p, { p, d, x: Math.cos(ang) * r, y: Math.sin(ang) * r, r: size * Math.min(1.25, .55 + .13 * Math.sqrt(by.get(p).length)), ang: t }); });
      bands.push({ d, r0, r1, n: l.length }); r0 = r1;
    }
    return { spot, back, bands };
  },
  average(dist) { let s = 0; for (const d of dist.values()) s += d; return s / Math.max(1, dist.size - 1); },
};
