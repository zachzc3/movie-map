"""Turn cache/ into data.json. Run fetch.py first.
   python build.py [your ratings workbook.xlsm]   (also writes mine.json, which stays private)"""
import datetime, html, json, math, random, re, sys
from collections import Counter, defaultdict
from pathlib import Path
import igraph as ig, numpy as np
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree
from fetch import fold, my_films
B = Path(__file__).resolve().parent; C = B / "cache"; OUT = B.parent; KEEP = 5000
L = lambda n: json.loads((C / n).read_text(encoding="utf-8"))
random.seed(7); np.random.seed(7)
FAMS = ["Action and adventure", "Comedy", "Drama", "Horror", "Sci-fi and fantasy", "Crime and thriller", "Animation", "Romance and musicals", "War, history, westerns, docs"]
# Style, family, pattern. Looked for in Wikipedia categories and Wikidata genres.
TAGS = [("Superhero", 0, r"superhero"), ("Martial arts", 0, r"martial arts|kung fu|wuxia|samurai|karate"), ("Spy", 0, r"\bspy\b|espionage"), ("Disaster", 0, r"disaster film|disaster movie"), ("Swashbuckler", 0, r"swashbuckler|pirate films"), ("Action", 0, r"\baction\b(?! and animation)"), ("Adventure", 0, r"adventure"),
 ("Romantic comedy", 1, r"romantic comedy(?!.drama)|romantic comedies"), ("Black comedy", 1, r"black comedy"), ("Parody", 1, r"parody|spoof"), ("Slapstick", 1, r"slapstick"), ("Satire", 1, r"satir"), ("Buddy", 1, r"buddy"), ("Teen", 1, r"\bteen\b|high school films"), ("Christmas", 1, r"christmas"), ("Comedy drama", 1, r"comedy.drama|tragicomedy"), ("Comedy", 1, r"comedy(?!.drama)"),
 ("Coming-of-age", 2, r"coming-of-age"), ("Biographical", 2, r"biographical"), ("Courtroom", 2, r"courtroom|legal drama"), ("Sports", 2, r"sports|\bboxing|football films|baseball"), ("Drama", 2, r"(?<!comedy.)\bdrama"),
 ("Slasher", 3, r"slasher"), ("Zombie", 3, r"zombie"), ("Vampire", 3, r"vampire"), ("Supernatural horror", 3, r"supernatural horror|ghost films"), ("Found footage", 3, r"found footage"), ("Psychological horror", 3, r"psychological horror"), ("Monster", 3, r"monster|kaiju"), ("Horror", 3, r"horror"),
 ("Space", 4, r"space (adventure|opera)|set in outer space"), ("Time travel", 4, r"time travel|time loop"), ("Dystopian", 4, r"dystopi"), ("Post-apocalyptic", 4, r"post-apocalyptic"), ("Cyberpunk", 4, r"cyberpunk"), ("Science fiction", 4, r"science fiction|science fantasy"), ("Fantasy", 4, r"(?<!science )fantasy|magical realism"),
 ("Heist", 5, r"heist"), ("Gangster", 5, r"gangster|mafia|organized crime|yakuza"), ("Film noir", 5, r"film noir"), ("Neo-noir", 5, r"neo-noir"), ("Serial killer", 5, r"serial killer"), ("Detective", 5, r"detective|whodunit"), ("Psychological thriller", 5, r"psychological thriller"), ("Political thriller", 5, r"political thriller"), ("Mystery", 5, r"mystery"), ("Crime", 5, r"\bcrime"), ("Thriller", 5, r"thriller"),
 ("Anime", 6, r"\banime\b"), ("Stop-motion", 6, r"stop-motion"), ("Computer animation", 6, r"computer-animated"), ("Animation", 6, r"\banimated|animation"),
 ("Romantic drama", 7, r"romantic drama|romance drama"), ("Musical", 7, r"musical(?!s? or comedy)"), ("Romance", 7, r"romance|romantic(?! comedy| drama)"),
 ("War", 8, r"\bwar\b(?!ner)(?! and weapons)(?! crimes)"), ("Western", 8, r"\bwestern(?!s? (australia|europe))"), ("Epic", 8, r"\bepic\b"), ("Historical", 8, r"historical|period film|costume drama"), ("Documentary", 8, r"documentar"), ("Family", 1, r"children's|family film")]
TAGS = [(n, f, re.compile(p)) for n, f, p in TAGS]; FAMOF = {n: f for n, f, _ in TAGS}
NOGENRE = re.compile(r"award|winn|controvers|films (about|set|shot|based|produced|directed|scored|with|whose|featuring|that)|inspired|adapted|studios?\b|pictures|entertainment|articles|redirect|productions")
NAT = r"(?:American|British|English|Scottish|Irish|Welsh|French|German|West German|Italian|Spanish|Japanese|Chinese|Hong Kong|Taiwanese|South Korean|Korean|Indian|Canadian|Australian|New Zealand|Mexican|Brazilian|Argentine|Russian|Soviet|Polish|Czech|Czechoslovak|Hungarian|Austrian|Swiss|Dutch|Belgian|Danish|Swedish|Norwegian|Finnish|Icelandic|Iranian|Turkish|Israeli|Egyptian|South African|Thai|Indonesian|Philippine|Greek|Portuguese|Romanian|Yugoslav|Ukrainian|Emirati|Luxembourgian|Maltese|Moroccan|Bulgarian|Bosnia and Herzegovina|Serbian|Croatian|European|Asian)"
strip_nat = lambda c: re.sub(r"^(?:\d{4}s? |\d{4}$)?(?:" + NAT + r" )*(?:[\w-]+-language )?(?:\d{4}s? )?", "", c).strip()
cap = lambda s: s[:1].upper() + s[1:]

# ---------- reading an infobox
def field(box, *names):
    for n in names:
        m = re.search(r"\n\s*\|\s*" + n + r"\s*=(.*?)(?=\n\s*\|\s*[\w ]+\s*=|\n?\}\}\s*$)", box, re.S | re.I)
        if m and m[1].strip(): return m[1]
    return ""
def clean(s):
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S); s = re.sub(r"<ref[^>]*/>", "", s); s = re.sub(r"<ref.*?</ref>", "", s, flags=re.S | re.I)
    for _ in range(3): s = re.sub(r"\{\{\s*(?:efn|refn|sfn|cite|cn|citation needed|r\||sup|small\|\()[^{}]*\}\}", "", s, flags=re.I)
    return html.unescape(s)
def linked(s):
    """[(page, shown)] in order. Plain text entries come back with page None."""
    s = clean(s); s = re.sub(r"\[\[\s*(?:file|image):[^\]]*\]\]", "", s, flags=re.I)
    tok = []
    def keep(page, shown): tok.append((page.split("#")[0].strip().replace("_", " "), shown.strip())); return f"\x01{len(tok) - 1}\x02"
    s = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]*))?\]\]", lambda m: keep(m[1], m[2] or m[1]), s)
    s = re.sub(r"\{\{\s*(?:ill|interlanguage link|link-interwiki)\s*\|([^|{}]+)[^{}]*\}\}", lambda m: keep(m[1], re.sub(r" \(.*", "", m[1])), s, flags=re.I)
    s = re.sub(r"\{\{\s*[\w -]+\s*(?=\||\})", "\n", s); s = re.sub(r"\}\}|\{\{|\||<br[^>]*>|\*|•|·|</?(?:li|ul|div|p|small|span)[^>]*>", "\n", s, flags=re.I); out = []
    for line in s.split("\n"):
        ids = re.findall(r"\x01(\d+)\x02", line)
        if ids: out += [tok[int(i)] for i in ids]; continue
        line = re.sub(r"\([^)]*\)|'''?|<[^>]*>", "", line).strip(" ,;:&")
        for x in re.split(r", | and | & ", line):
            x = x.strip(" ,;:")
            if 1 < len(x.split()) < 5 and len(x) < 36 and x[0].isupper() and not re.search(r"\d|=|:|\b(by|story|screenplay|written|uncredited|the|of|characters|score|songs?|based|studios?|pictures)\b", x, re.I): out.append((None, x))
    return out
def money(s):
    """Gross in millions of dollars."""
    s = re.sub(r"\{\{\s*(?:US\$|USD|\$)\s*\|([^{}|]*)[^{}]*\}\}", r"$\1", clean(s)); s = re.sub(r"\{\{(?:nowrap|nbsp|nbs)\|?|\}\}|&nbsp;|\xa0", " ", s)
    m = re.search(r"(?<![A-Z]{2})(?:US)?\$\s*([\d,]+(?:\.\d+)?)(?:\s*(?:million|billion)?\s*(?:–|-|—|to)\s*\$?\s*([\d,]+(?:\.\d+)?))?\s*(million|billion)?", s)
    if not m: return None
    v = [float(x.replace(",", "")) for x in (m[1], m[2]) if x and x.strip(",")]
    if not v: return None
    v = sum(v) / len(v) * {"million": 1, "billion": 1000, None: 1e-6}[m[3]]
    return round(v, 3) if .0005 < v < 3500 else None

# ---------- films
cand, details, facts = L("candidates.json"), L("details.json"), L("facts.json")
films = {}
for d in details.values():
    if not d or not d["q"] or d["dis"] or d["q"] in films or not d["text"]: continue
    years = [int(m[1]) for c in d["cats"] if (m := re.match(r"(\d{4}) (?:[\w-]+ )*films$", c))]
    if not years or re.search(r"\((?:film )?series|franchise\)|\(soundtrack", d["title"]): continue
    if any(re.search(r"pornographic films|sexploitation films|\b(film series|trilogies)$", c, re.I) for c in d["cats"]): continue
    f = facts.get(d["q"]) or {}; box = d["text"]; run = re.search(r"(\d{2,3})\s*(?:\[\[)?min", clean(field(box, "runtime")))
    run = int(run[1]) if run else next((int(float(x)) for x in f.get("P2047", []) if 5 < float(x) < 700), None)
    if any(re.search(r"short films", c) for c in d["cats"]) and (run or 0) < 40: continue
    films[d["q"]] = dict(q=d["q"], wiki=d["title"], name=re.sub(r" \([^)]*(film|movie|\d{4})[^)]*\)$", "", d["title"]), year=Counter(years).most_common(1)[0][0] if len(set(years)) < 3 else min(years), run=run, links=cand.get(d["q"], [0, 8])[1], cats=d["cats"], box=box, f=f)
# ---------- your films
def director_in(m, x): return any(fold(n) in fold(clean(field(x["box"], "director"))) for n in m["d"].split(",") if n.strip())
mine, misses, guessed = {}, [], []
if len(sys.argv) > 1:
    ix = defaultdict(list)
    for x in films.values():
        for n in {x["name"], x["wiki"], re.sub(r"^(Star Wars: )?Episode \w+ [–-] ", "", x["name"])}: ix[fold(n)].append(x)
    flat = list(films.values())
    for m in my_films(sys.argv[1]):
        n = re.sub(r" \(\d{4}\)$", "", m["t"]); near = [x for x in ix[fold(n)] if abs(x["year"] - m["y"]) <= 2 and (abs(x["year"] - m["y"]) < 2 or director_in(m, x))]
        near = sorted(near, key=lambda x: (not director_in(m, x), abs(x["year"] - m["y"])))
        if not near:   # a different spelling of the title: same director and year, sharing most of its words
            w = set(re.findall(r"\w{3,}", n.lower())) - {"the", "and", "movie", "film", "episode"}
            near = sorted((x for x in flat if abs(x["year"] - m["y"]) <= 1 and w & set(re.findall(r"\w{3,}", x["name"].lower())) and director_in(m, x) and set(re.findall(r"\d+", n)) <= set(re.findall(r"\d+", x["name"] + " 3"))), key=lambda x: -len(w & set(re.findall(r"\w{3,}", x["name"].lower()))))
            if near: guessed.append(f"{m['t']} = {near[0]['wiki']}")
        if not near:   # a foreign or restyled title: the only film that director released that year
            near = [x for x in flat if x["year"] == m["y"] and director_in(m, x) and not re.search(r"\d{4}|\.5", n)]; near = near if len(near) == 1 else []
            if near: guessed.append(f"{m['t']} = {near[0]['wiki']}")
        if near and near[0]["q"] in mine: print("two rows on one film:", m["t"], near[0]["wiki"])
        if near: mine[near[0]["q"]] = round(m["r"], 2) if m["r"] is not None else mine.get(near[0]["q"])
        else: misses.append(f"{m['t']} ({m['y']})")
fame = lambda x: math.log(x["links"]) + .16 * math.log(1 + (money(field(x["box"], "gross")) or 0))   # how many languages write about it, helped by box office
top = {x["q"] for x in sorted(films.values(), key=fame, reverse=True)[:KEEP]} | set(mine)
F = [x for x in sorted(films.values(), key=fame, reverse=True) if x["q"] in top]
# ---------- people: a plain name means the linked page that shows the same name elsewhere
ROLES = dict(dir=("director",), cast=("starring",), writer=("screenplay", "writer", "story"), music=("music",), dp=("cinematography",))
shown = defaultdict(Counter)
for x in F:
    x["p"] = {r: linked(field(x["box"], *n)) for r, n in ROLES.items()}
    if not x["p"]["cast"]: x["p"]["cast"] = linked(field(x["box"], "narrator"))
    for l in x["p"].values():
        for p, s in l:
            if p: shown[s][p] += 1
NOTP = re.compile(r"^(list of|.*\((band|company|film|album|novel|tv series)\)|screenplay|film score|.*(pictures|studios|orchestra)$)", re.I)
def who(l, n):
    out = []
    for p, s in l:
        p = p or (shown[s].most_common(1)[0][0] if s in shown else s)
        if p and not NOTP.search(p) and p not in out: out.append(p[0].upper() + p[1:])
    return out[:n]
STUDIO = {"Pixar Animation Studios": "Pixar", "Walt Disney Feature Animation": "Walt Disney Animation Studios", "Walt Disney Productions": "Walt Disney Pictures", "The Walt Disney Company": "Walt Disney Pictures", "Universal Studios": "Universal Pictures", "20th Century Fox": "20th Century Studios", "20th Century-Fox": "20th Century Studios", "Warner Bros.": "Warner Bros. Pictures", "Warner Bros": "Warner Bros. Pictures", "Metro-Goldwyn-Mayer": "MGM", "Metro-Goldwyn-Mayer Pictures": "MGM", "RKO Radio Pictures": "RKO Pictures", "Amblin Entertainment": "Amblin", "Lionsgate": "Lionsgate Films", "Summit Entertainment": "Summit", "Touchstone Pictures": "Touchstone", "Illumination (company)": "Illumination", "Paramount Pictures Corporation": "Paramount Pictures", "New Line Cinema Corporation": "New Line Cinema", "Walt Disney Studios (division)": "Walt Disney Pictures", "Lucasfilm Ltd.": "Lucasfilm", "Orion Pictures Corporation": "Orion Pictures"}
def studios(x):
    l = linked(field(x["box"], "production_companies", "production_company", "production companies", "studio", "studios")) or linked(field(x["box"], "distributor", "distributors"))
    out = []
    for p, s in l:
        n = p or s; n = STUDIO.get(n, re.sub(r" \([^)]*\)$", "", n)); n = STUDIO.get(n, n)
        if not re.match(r"(United States|North America|United Kingdom|Worldwide)$", n) and n not in out: out.append(n)
    return out[:6]
COUNTRY = {"United States of America": "United States", "USA": "United States", "US": "United States", "UK": "United Kingdom", "American": "United States", "British": "United Kingdom"}
NATC = {"American": "United States", "British": "United Kingdom", "French": "France", "German": "Germany", "West German": "Germany", "Italian": "Italy", "Spanish": "Spain", "Japanese": "Japan", "Chinese": "China", "Hong Kong": "Hong Kong", "Taiwanese": "Taiwan", "South Korean": "South Korea", "Indian": "India", "Canadian": "Canada", "Australian": "Australia", "New Zealand": "New Zealand", "Mexican": "Mexico", "Brazilian": "Brazil", "Argentine": "Argentina", "Russian": "Russia", "Soviet": "Soviet Union", "Polish": "Poland", "Czech": "Czech Republic", "Czechoslovak": "Czechoslovakia", "Hungarian": "Hungary", "Austrian": "Austria", "Swiss": "Switzerland", "Dutch": "Netherlands", "Belgian": "Belgium", "Danish": "Denmark", "Swedish": "Sweden", "Norwegian": "Norway", "Finnish": "Finland", "Irish": "Ireland", "Icelandic": "Iceland", "Iranian": "Iran", "Turkish": "Turkey", "Israeli": "Israel", "South African": "South Africa", "Thai": "Thailand", "Indonesian": "Indonesia", "Greek": "Greece", "Portuguese": "Portugal", "Romanian": "Romania"}
NATRX = re.compile(r"^(?:\d{4}s? )?(" + "|".join(sorted(NATC, key=len, reverse=True)) + r") films$")
def countries(x):
    box = re.sub(r"[\[\]{}*|]", " ", clean(field(x["box"], "country", "countries"))); cats = {NATC[m[1]] for c in x["cats"] if (m := NATRX.match(c))}
    hit = sorted((box.find(n), n) for n in set(NATC.values()) if n in box); out = [n for _, n in hit]
    return (out + sorted(cats - set(out)))[:4] if out else sorted(cats)[:4]
SKIPTHEME = re.compile(r"^(\d|real people|controvers)")
def subjects(x):
    th, pl, era, src, aw = [], [], [], [], []
    for c in x["cats"]:
        if m := re.search(r"\b(?:films|comedies|thrillers|works) about (.+)$", c, re.I):
            t = re.sub(r" in the (United States|United Kingdom)$", "", m[1])
            if not SKIPTHEME.match(t): th.append(cap(t))
        elif m := re.search(r"\bfilms set (?:in|on|at) (?:the )?(\d{3,4}s?)\b", c, re.I): era.append(m[1][:3] + "0s")
        elif m := re.search(r"\bfilms set (in|on|at|during|around) (.+)$", c, re.I):
            t = re.sub(r"\bthe (?=United States|United Kingdom|Las Vegas)", "", m[2])
            if not re.match(r"\d|the \d", t): (era if re.search(r"century|^the future|middle ages|ancient|victorian|\bBC\b|prehistoric", t, re.I) else pl).append(cap(t if m[1] == "in" else (t if m[1] != "during" else t)))
        elif m := re.search(r"\b(?:films|works) based on (.+)$", c, re.I):
            t = m[1]; a = re.match(r"(?:novels|works|short stories|short fiction|books|plays|comics|children's books)(?: and [\w ]+)? by (.+)$", t)
            t = re.sub(r" \([^)]*\)$", "", a[1]) if a else re.sub("^" + NAT + " ", "", t)
            src.append(cap({"actual events": "true stories", "works": ""}.get(t, t)))
        elif "cademy Award" in c or re.search(r"Palme d'Or|Golden Lion winners|Golden Bear winners|National Film Registry|Razzie|Golden Raspberry|Best Film BAFTA|Best (Drama|Musical or Comedy) Picture Golden Globe|Grand Jury Prize|People's Choice Award winners$|Best Film Independent", c):
            t = re.sub(r"^.*?\b[Ff]ilms (that|whose|featuring)( [\w ]+?)?( won)? (a |the |an )", "", c); t = re.sub(r"[ –-]winning performance$| winners$| films inducted in \d+$|^United States ", "", t)
            t = re.sub(r"^designer won the |^won the ", "", t); t = re.sub(r"(Best )?(.*?) ?Academy Award$", r"Oscar: \2", t); t = re.sub(r"Academy Award for (Best )?(.*)", r"Oscar: \2", t)
            t = t.replace("Oscar: Picture", "Oscar: Best Picture").replace("Worst Picture Golden Raspberry Award", "Razzie: Worst Picture").replace("Golden Raspberry Award–winning films", "Razzie winners").replace("Best Drama Picture Golden Globe", "Golden Globe: Best Drama").replace("Best Musical or Comedy Picture Golden Globe", "Golden Globe: Best Musical or Comedy").replace("Best Film BAFTA Award", "BAFTA: Best Film").replace("Best Film Independent Spirit Award", "Independent Spirit: Best Film")
            if "Honorary" not in t: aw.append(cap(t))
    u = lambda l: [v for v in dict.fromkeys(l) if v]
    return u(th), u(pl), u(era), u(src), u(aw)
BADSER = re.compile(r"greatest|best |\blist\b|criterion|registry|top \d|\d+ films|classics|sight|awards?|palme|video nast|disney(?:'s)? (animated|princess)|canon|animated features|great movies|movies you|vatican|catalog|cinema of|anthology of|collection$|\bfeature films?$|animated films$|phase (one|two|three|four|five|six)|infinity saga|multiverse saga|\bfilms in\b|\bfilms? of\b", re.I)
def series(f):
    out = []
    for v, l in f.get("P8345", []) + f.get("P179", []):
        if BADSER.search(l) or re.match(r"Q\d", l): continue
        n = re.sub(r"\s*\b(film series|media franchise|franchise|film trilogy|films|film|series|trilogy|movies|saga|original|prequel|sequel)\b|\s*\([^)]*\)", "", l, flags=re.I).strip(" :,-")
        n = {"The Twilight": "Twilight", "Eon James Bond": "James Bond", "Peter Jackson's Middle-earth": "Middle-earth"}.get(re.sub(r" in$", "", n), re.sub(r" in$", "", n))
        if n and fold(n) not in [fold(o) for o in out]: out.append(cap(n))
    return out
ORG = {"Q105584": "rt", "Q150248": "mc"}
for x in F:
    low = [strip_nat(c).lower() for c in x["cats"]]; gl = [g.lower() for _, g in x["f"].get("P136", [])]; hy = any("live action and animation" in c.lower() or "live-action/animated" in c for c in x["cats"])
    pool = [c for c in dict.fromkeys(low) if not NOGENRE.search(c)]; sc = Counter()
    for n, fam, rx in TAGS:
        if fam == 6 and hy: continue
        sc[n] = sum(1 for c in pool if rx.search(c)) + 1.6 * any(rx.search(g) for g in gl) + (1.2 if n in ("Time travel", "Zombie", "Vampire", "Space", "Serial killer", "Christmas") and any(rx.search(c) for c in low) else 0)
    sc = Counter({n: v for n, v in sc.items() if v > .5}); fs = Counter()
    for n, v in sc.items(): fs[FAMOF[n]] += v * {"Drama": .75, "Family": .5, "Historical": .7, "Epic": .5, "Teen": .6, "Adventure": .8, "Christmas": .7}.get(n, 1)
    if any(sc[n] >= 2 for n in ("Animation", "Computer animation", "Anime", "Stop-motion")): fs[6] += 99
    if sc["Western"] > 1.5: fs[8] += 6
    if sc["Documentary"] > 1.5: fs[8] += 50
    if sc["Horror"] >= 2: fs[3] += 2
    x["fam"] = fs.most_common(1)[0][0] if fs else 2
    specific = lambda n: n not in ("Drama", "Comedy", "Action", "Adventure", "Thriller", "Animation", "Family", "Romance", "Crime", "Historical", "Fantasy", "Horror")
    x["tags"] = [n for n, v in sorted(sc.items(), key=lambda t: -t[1] * (1.25 if specific(t[0]) else 1)) if v >= 1.5 or specific(n) or len(sc) < 4][:6]; x["sc"] = sc
    x["people"] = {r: who(x["p"][r], n) for r, n in dict(dir=4, cast=14, writer=5, music=3, dp=2).items()}
    x["studio"] = studios(x); x["country"] = countries(x); x["theme"], x["place"], x["era"], x["source"], x["award"] = subjects(x); x["series"] = series(x["f"])
    x["gross"] = money(field(x["box"], "gross")); x["budget"] = money(field(x["box"], "budget"))
    s = {}
    for v, by, how in x["f"].get("score", []):
        if by == "Q105584" and (how in (None, "Q108403393")) and (m := re.fullmatch(r"(\d{1,3})\s?%", v)): s["rt"] = int(m[1])
        if by == "Q150248" and (m := re.fullmatch(r"(\d{1,3})(/100)?", v)): s["mc"] = int(m[1])
    x["rt"], x["mc"] = s.get("rt"), s.get("mc")
ser = Counter(s for x in F for s in x["series"])
for x in F: x["series"] = [s for s in x["series"] if ser[s] > 1][:3]
# ---------- similarity: what two films share, rarer things counting for more
feat = []
for x in F:
    v = {}; add = lambda k, w: v.__setitem__(k, max(v.get(k, 0), w))
    for p in x["people"]["dir"]: add(("p", p), 2.4)
    for n, p in enumerate(x["people"]["cast"][:8]): add(("p", p), 1.3 - .08 * n)
    for p in x["people"]["writer"]: add(("p", p), 1.3)
    for p in x["people"]["music"]: add(("p", p), .5)
    for s in x["series"]: add(("s", s), 2.6)
    for n, t in enumerate(x["tags"]): add(("t", t), 2.3 - .15 * n)
    for t in x["theme"]: add(("h", t), 1.2)
    for t in x["place"]: add(("l", t), .6)
    for t in x["source"]: add(("b", t), .8)
    for t in x["studio"][:3]: add(("o", t), .35)
    for t in x["country"][:2]: add(("c", t), .5)
    add(("d", x["year"] // 10), .9); add(("f", x["fam"]), 1.6)
    for c in {strip_nat(c).lower() for c in x["cats"]}:
        if not re.search(r"^films (directed|scored|produced|shot|set|based|about|with screenplays)|award|winn|language|^films$|controvers|articles|imax|3d films|4dx|screenx|dolby|pictures films|studios films|film registry|edited|whose|by ", c) and len(c) > 5: add(("k", c), .8)
    feat.append(v)
df = Counter(k for v in feat for k in v); N = len(F); ki = {k: n for n, k in enumerate(k for k, c in df.items() if c > 1)}
r, c, w = [], [], []
for i, v in enumerate(feat):
    for k, a in v.items():
        if k in ki: r.append(i); c.append(ki[k]); w.append(a * math.log(1 + N / df[k]))
M = csr_matrix((w, (r, c)), shape=(N, len(ki))); M = csr_matrix(M.multiply(1 / np.sqrt(M.multiply(M).sum(1)))); S = (M @ M.T).tocsr(); S.setdiag(0); S.eliminate_zeros()
sim = []
for i in range(N):
    a, b = S.indptr[i], S.indptr[i + 1]; o = np.argsort(-S.data[a:b])[:14]; sim.append([(int(S.indices[a + j]), float(S.data[a + j])) for j in o])
# ---------- layout
E = {}
for i, l in enumerate(sim):
    for j, s in l[:9]: E[min(i, j), max(i, j)] = s
G = ig.Graph(n=N, edges=list(E)); w = np.array(list(E.values())); G.es["weight"] = ((w / w.mean()) ** 1.5).clip(.1, 5).tolist()
big = sorted(max(G.connected_components(), key=len)); sub = G.induced_subgraph(big); ig.set_random_number_generator(random)
print("layout", N, "films", len(E), "lines", flush=True)
lay = np.array(sub.layout_fruchterman_reingold(weights="weight", niter=900, grid=False).coords)
lay -= np.median(lay, 0); lay = lay @ np.linalg.svd(lay, full_matrices=False)[2].T; lay /= np.percentile(np.hypot(*lay.T), 90)
P = np.zeros((N, 2)); P[big] = lay
for n, i in enumerate(i for i in range(N) if i not in set(big)): P[i] = [math.cos(n * 2.399) * 1.25, math.sin(n * 2.399) * 1.25]
P *= 560; h = np.hypot(*P.T); P *= np.where(h > 585, (585 + (h - 585) * .12) / np.maximum(h, 1), 1)[:, None]; P[:, 0] *= 1.45
R = np.array([1.6 + 15 * math.sqrt((x["gross"] or 0) / 2923) for x in F]) * 1 + .8
for _ in range(220):
    q = cKDTree(P).query_pairs(2 * R.max(), output_type="ndarray"); d = P[q[:, 0]] - P[q[:, 1]]; L2 = np.hypot(*d.T) + 1e-6; o = R[q[:, 0]] + R[q[:, 1]] - L2; k = o > 0
    if not k.any() or o.max() < .3: break
    m = d[k] / L2[k, None] * (o[k] * .4)[:, None]; np.add.at(P, q[k, 0], m); np.add.at(P, q[k, 1], -m)
com = sub.community_leiden(objective_function="modularity", weights="weight", resolution=2.4, n_iterations=10)
allc = Counter(t for x in F for t in x["tags"][:4] + x["theme"]); grp = [[big[j] for j in m] for m in com if len(m) >= 45]; opts = []
for g, ids in enumerate(grp):
    c = Counter(t for i in ids for t in F[i]["tags"][:4] + F[i]["theme"])
    opts += [(n / len(ids) * math.log(1 + n / len(ids) / (allc[t] / N)) * len(ids) ** .25 * (1 if t in FAMOF else .8), g, t) for t, n in c.items() if n >= 6]
REG, done, used = [], set(), set()
for s, g, t in sorted(opts, reverse=True):
    if g in done or t in used: continue
    done.add(g); used.add(t); md = np.median(P[grp[g]], 0); REG.append([t, round(float(md[0]), 1), round(float(md[1]), 1), len(grp[g])])
REG.sort(key=lambda r: -r[3])
# ---------- output
tab = {}
def ids(kind, l):
    t = tab.setdefault(kind, {}); return [t.setdefault(v, len(t)) for v in l]
count = {k: Counter(v for x in F for v in x[k]) for k in ("studio", "theme", "place", "era", "source", "award", "country")}
pc = Counter(p for x in F for p in {p for l in x["people"].values() for p in l})
cols = ["q", "name", "year", "fam", "run", "gross", "budget", "rt", "mc", "links", "imdb", "wiki", "x", "y", "sim", "genre", "dir", "cast", "writer", "music", "dp", "series", "studio", "theme", "place", "era", "source", "award", "country"]; rows = []
for i, x in enumerate(F):
    l = lambda k, n=2: ids(k, [v for v in x[k] if count[k][v] >= n])
    rows.append([x["q"], x["name"], x["year"], x["fam"], x["run"], x["gross"], x["budget"], x["rt"], x["mc"], x["links"], (x["f"].get("P345") or [None])[0], x["wiki"] if x["wiki"] != x["name"] else 0, round(float(P[i][0]), 1), round(float(P[i][1]), 1), [[j, min(99, round(100 * s ** .5))] for j, s in sim[i]],
        ids("genre", x["tags"]), *[ids("people", x["people"][r]) for r in ("dir", "cast", "writer", "music", "dp")], ids("series", x["series"]), l("studio"), l("theme", 3), l("place", 3), l("era", 3), l("source", 3), l("award"), l("country", 1)])
# Minneapolis Fed CPI-U yearly averages, so old grosses can be shown in 2025 dollars.
CPI = [17.1,17.1,17.3,15,12.9,13.4,13.7,13.9,14.4,14.1,13.9,14,14.7,16.3,17.3,17.6,18,19.5,22.3,24,23.8,24.1,26,26.6,26.8,26.9,26.8,27.2,28.1,28.9,29.2,29.6,29.9,30.3,30.6,31,31.5,32.5,33.4,34.8,36.7,38.8,40.5,41.8,44.4,49.3,53.8,56.9,60.6,65.2,72.6,82.4,90.9,96.5,99.6,103.9,107.6,109.6,113.6,118.3,124,130.7,136.2,140.3,144.5,148.2,152.4,156.9,160.5,163,166.6,172.2,177.1,179.9,184,188.9,195.3,201.6,207.3,215.3,214.5,218.1,224.9,229.6,233,236.7,237,240,245.1,251.1,255.7,258.8,271,292.7,304.7,313.7,322.2]  # 1929 to 2025
asof = datetime.date.fromtimestamp((C / "details.json").stat().st_mtime)
json.dump(dict(asof=f"{asof:%B} {asof.day}, {asof.year}", cols=cols, names={k: list(v) for k, v in tab.items()}, regions=REG, cpi=[1929, CPI], films=rows), (OUT / "data.json").open("w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
if mine: (OUT / "mine.json").write_text(json.dumps(mine), encoding="utf-8")
has = lambda k: f"{k} {sum(bool(x[k]) for x in F)}"
print("films", N, Counter(FAMS[x["fam"]] for x in F)); print(*[has(k) for k in ("gross", "rt", "mc", "run", "tags", "series", "studio", "theme", "place", "era", "source", "award", "country")]); print("no director", [x["wiki"] for x in F if not x["people"]["dir"]][:15], "no cast", sum(not x["people"]["cast"] for x in F))
print([(r[0], r[3]) for r in REG]); print("mine", len(mine), "rated", sum(v is not None for v in mine.values()), "missing", misses, "guessed", guessed)
for k in count: print(k, count[k].most_common(45))
print("genre", Counter(t for x in F for t in x["tags"]).most_common()); print("series", ser.most_common(50))
for k in ROLES: print(k, Counter(p for x in F for p in x["people"][k]).most_common(25))
