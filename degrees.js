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
  average(dist) { let s = 0; for (const d of dist.values()) s += d; return s / Math.max(1, dist.size - 1); },
};
