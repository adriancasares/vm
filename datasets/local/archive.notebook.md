+++
title = "Archived presidential and Senate returns, 2008–2024"
+++

# Historical snapshot

Attach `archive.csv` to **extract**. Keep this research archive private. Redistribution rights are unverified. The snapshot at Git commit `6e6b7bc` contains presidential results for five cycles and selected Senate races from 2016 onward. See its `data/manifest.json` for omitted races, source corrections and reporting geography.

```input id="extract" ref="files/LocalExtract@1"
```

Use state rows for statewide totals. The county level omits some statewide ballots, incompatible units and states without reliable detail. Never sum the two levels together. The archived Senate series includes only one qualifying race per state. A negative count in New Mexico in 2020 needs investigation.

```sql id="audit" inputs=["extract"]
WITH counts AS (
  SELECT office, year::INTEGER AS year, level, id, dem::INTEGER AS dem, rep::INTEGER AS rep,
         other::INTEGER AS other, total::INTEGER AS total, source
  FROM extract
)
SELECT *, least(dem, rep, other, total) < 0 OR dem + rep + other <> total AS suspect
FROM counts
```

Inspect flagged rows separately. Passing the arithmetic check says nothing about certification or comparability across years.

```sql id="exceptions" inputs=["audit"]
SELECT * FROM audit WHERE suspect
```

```sql id="returns" inputs=["audit"]
SELECT * EXCLUDE (suspect), (dem - rep) / nullif(total, 0) AS margin
FROM audit WHERE NOT suspect
```

```clear id="discard_intermediates"
```
