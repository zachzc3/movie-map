# Movie Map

A map of thousands of movies that you can regroup by almost anything.

- **Map:** colour is the genre family and size is box office. Start from similar movies, or group by genre, director, actor, franchise, decade, subject, setting, time period, studio, writer, composer, source, award, country, critics score or your own rating. A movie appears in every group it belongs to. Click a movie for its poster, summary, cast, similar movies and the chain of actors and directors that links it to any other movie. Click a group, or search for a person, for everything they made.
- **Timeline:** the same movies by year, one lane per genre family.
- **Biggest:** rankings of movies, directors, actors, writers, composers, franchises and studios.
- **Degrees:** six degrees of Kevin Bacon with any actor at the center, drawn as rings with one ring per degree. Shows the shortest chain of shared movies to anyone else, other chains just as short, how far every actor is, and who makes the best center. The filters apply here too.
- **For you:** load a Letterboxd or IMDb export, or rate movies on the site, to get suggestions, a ranked watchlist, your favorite directors and actors, and where you disagree with the critics. Files are read in the browser and never uploaded.

The filters (genre, years, style, country, rated or not) apply to every view.

## Data
- Cast, crew, studio, box office, subjects and settings: [Wikipedia](https://en.wikipedia.org/) infoboxes and categories
- Style, franchise, critics scores and IMDb ids: [Wikidata](https://www.wikidata.org/)
- Posters and summaries: Wikipedia, loaded live

Similarity is worked out from what two movies share (people, franchise, style, subject, setting, source and other categories), with rarer things counting for more. It does not use viewing data.

## Publishing
Raise the `?v=` number on the script and style links in `index.html` whenever those files change, so browsers do not mix old and new copies.

## Rebuild
`build/fetch.py [ratings.xlsm]`, then `build/build.py [ratings.xlsm]`. Needs `numpy`, `scipy`, `igraph` and `openpyxl`. Wikipedia allows about ten calls a minute without a login, so the first fetch takes around twenty minutes; it can be stopped and run again. The workbook is optional: it makes sure your own movies are on the map and writes `mine.json`, a private file that is not committed and marks your ratings when you run the site locally.
