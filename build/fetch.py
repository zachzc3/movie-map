"""Download the open data behind the map into cache/. Safe to re-run: finished pieces are skipped.
   python fetch.py [your ratings workbook.xlsm]   (the workbook only adds its films to the map)"""
import gzip, json, re, sys, time, unicodedata
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
C = Path(__file__).resolve().parent / "cache"; C.mkdir(exist_ok=True)
UA = {"User-Agent": "movie-map-builder/1.0", "Accept-Encoding": "gzip"}
PACE = {"en.wikipedia.org": 6.3, "query.wikidata.org": 1}   # seconds between calls: Wikipedia allows about 10 a minute without a login
last = {}

def get(url, params, tries=8):
    host = url.split("/")[2]
    for n in range(tries):
        time.sleep(max(0, last.get(host, 0) + PACE[host] - time.time())); last[host] = time.time()
        try:
            with urlopen(Request(url, data=urlencode(params).encode(), headers=UA), timeout=90) as r:
                b = r.read(); return json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)
        except Exception as e:
            err = e; time.sleep(float(e.headers.get("Retry-After") or 5) + 1 if isinstance(e, HTTPError) and e.code == 429 else 3 * (n + 1))
    raise err
def cached(name, fn):
    p = C / name
    if p.exists(): return json.loads(p.read_text(encoding="utf-8"))
    d = fn(); p.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8"); return d
def sparql(q):
    out = get("https://query.wikidata.org/sparql", {"query": q, "format": "json"})
    return [{k: v["value"].replace("http://www.wikidata.org/entity/", "") for k, v in b.items()} for b in out["results"]["bindings"]]
def wiki(titles, **params):
    """Every page for these titles, following continuations. Returns {title asked for: page}."""
    pages, alias, cont = {}, {}, {}
    while True:
        r = get("https://en.wikipedia.org/w/api.php", dict(action="query", format="json", formatversion=2, redirects=1, titles="|".join(titles), **params, **cont))
        for k in ("normalized", "redirects"):
            for x in r["query"].get(k, []): alias[x["from"]] = x["to"]
        for p in r["query"].get("pages", []):
            o = pages.setdefault(p["title"], {})
            for k, v in p.items():
                if isinstance(v, list) and k in o: o[k] += v
                elif isinstance(v, dict) and k in o: o[k].update(v)
                else: o[k] = v
        cont = r.get("continue")
        if not cont: break
    def end(t):
        for _ in range(4): t = alias.get(t, t)
        return t
    return {t: pages[end(t)] for t in titles if end(t) in pages and not pages[end(t)].get("missing")}
def batches(name, keys, size, fn):
    """Run fn over keys in batches, saving as it goes."""
    p = C / name; done = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    todo = [k for k in keys if k not in done]
    for n, i in enumerate(range(0, len(todo), size)):
        r = fn(todo[i:i + size])
        for k in todo[i:i + size]: done[k] = r.get(k)
        if n % 5 == 4 or i + size >= len(todo): p.write_text(json.dumps(done, ensure_ascii=False), encoding="utf-8"); print(name, len(done), "of", len(keys), flush=True)
    return done
fold = lambda s: re.sub(r"[^\w]+", "", re.sub(r"^the ", "", "".join(c for c in unicodedata.normalize("NFD", str(s)) if not unicodedata.combining(c)).lower().replace("&", "and")))

TYPES = "wd:Q11424 wd:Q202866 wd:Q29168811 wd:Q24869 wd:Q506240 wd:Q93204 wd:Q20650540 wd:Q229390"
def candidates():
    out = {}
    for lo, hi in ((14, 17), (18, 24), (25, 39), (40, 999)):
        for r in sparql(f"""SELECT DISTINCT ?f ?s ?t WHERE {{ VALUES ?k {{ {TYPES} }} ?f wdt:P31 ?k; wikibase:sitelinks ?s. FILTER(?s>={lo} && ?s<={hi})
            ?a schema:about ?f; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t }}"""): out[r["f"]] = [r["t"], int(r["s"])]
    for r in sparql(f"""SELECT DISTINCT ?f ?s ?t WHERE {{ ?f wdt:P577 ?d. FILTER(?d >= "2023-06-01T00:00:00Z"^^xsd:dateTime) VALUES ?k {{ {TYPES} }} ?f wdt:P31 ?k; wikibase:sitelinks ?s. FILTER(?s>=7 && ?s<14)
            ?a schema:about ?f; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t }}"""): out[r["f"]] = [r["t"], int(r["s"])]
    return out

def infobox(t):
    """The film infobox alone, found by matching its braces."""
    m = re.search(r"\{\{\s*infobox (film|television|movie|animanga/video|anime)\b", t, re.I)
    if not m: return ""
    n, i = 0, m.start()
    while i < len(t):
        if t[i:i + 2] == "{{": n += 1; i += 2
        elif t[i:i + 2] == "}}":
            n -= 1; i += 2
            if not n: break
        else: i += 1
    return t[m.start():i]
def details(part):
    # Whole pages, because their categories are in the text and this way fifty films take one call.
    r = wiki(part, prop="revisions|pageprops", rvprop="content", rvslots="main", ppprop="wikibase_item|disambiguation"); out = {}
    for t, p in r.items():
        x = p["revisions"][0]["slots"]["main"]["content"] if p.get("revisions") else ""
        out[t] = dict(title=p["title"], q=p.get("pageprops", {}).get("wikibase_item"), dis="disambiguation" in p.get("pageprops", {}),
            cats=sorted({c.strip() for c in re.findall(r"\[\[\s*Category\s*:\s*([^\]|]+)", x, re.I)}), text=infobox(x))
    return out
EXTRA = ["Fear Street Part Two: 1978", "Fear Street Part Three: 1666", "The Crossing (2000 film)", "The Crossing (2000 TV film)", "The Crossing (TV film)", "Jackass Presents: Bad Grandpa .5"]   # pages the searches miss
PROPS = {"genre": "P136", "series": "P179", "franchise": "P8345", "based": "P144", "award": "P166"}
def facts(part):
    v = " ".join("wd:" + q for q in part); out = {q: {} for q in part}
    for r in sparql(f"""SELECT ?f ?p ?v ?l WHERE {{ VALUES ?f {{ {v} }} VALUES ?p {{ {" ".join("wdt:" + p for p in PROPS.values())} }} ?f ?p ?v. ?v rdfs:label ?l. FILTER(LANG(?l)="en") }}"""):
        out[r["f"]].setdefault(r["p"].rsplit("/")[-1], []).append([r["v"], r["l"]])
    for r in sparql(f"""SELECT ?f ?p ?v WHERE {{ VALUES ?f {{ {v} }} VALUES ?p {{ wdt:P345 wdt:P577 wdt:P2047 }} ?f ?p ?v }}"""): out[r["f"]].setdefault(r["p"].rsplit("/")[-1], []).append(r["v"])
    for r in sparql(f"""SELECT ?f ?v ?by ?how WHERE {{ VALUES ?f {{ {v} }} ?f p:P444 ?s. ?s ps:P444 ?v. OPTIONAL {{ ?s pq:P447 ?by }} OPTIONAL {{ ?s pq:P459 ?how }} }}"""): out[r["f"]].setdefault("score", []).append([r["v"], r.get("by"), r.get("how")])
    return out
def my_films(path):
    import openpyxl
    ws = openpyxl.load_workbook(path, data_only=True, read_only=True)["All Movies"]
    return [dict(t=str(r[0]).strip(), y=int(r[6]), r=r[3], d=r[9] or "") for r in ws.iter_rows(min_row=2, values_only=True) if r[0] and r[6]]

if __name__ == "__main__":
    cand = cached("candidates.json", candidates); want = [t for t, _ in sorted(cand.values(), key=lambda x: -x[1])[:7200]]
    want += [t for t, s in cand.values() if s < 14]   # recent films, which fewer languages have covered so far
    if len(sys.argv) > 1:   # your own films: titles already known, then the usual ways Wikipedia names a film page
        bare = {}; [bare.setdefault(fold(re.sub(r" \([^)]*\)$", "", t)), []).append(t) for t, _ in cand.values()]
        have = {t for t in want}
        for m in my_films(sys.argv[1]):
            n = re.sub(r" \(\d{4}\)$", "", m["t"]); known = bare.get(fold(n), [])
            want += known if any(t in have for t in known) and len(known) == 1 else known + [f"{n} ({m['y']} film)", f"{n} (film)", n]
    want += EXTRA
    want = list(dict.fromkeys(want)); print("pages", len(want), flush=True)
    d = batches("details.json", want, 50, details)
    batches("facts.json", list(dict.fromkeys(x["q"] for x in d.values() if x and x["q"])), 300, facts); print("done")
