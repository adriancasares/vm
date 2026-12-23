+++
title = "US general elections, 2016–2026"
+++

# County returns and House district portions

Keep this notebook and its results private. Attach `general-elections-2016-2026.csv` to **extract**. The accompanying `sources.json` identifies the source for each contest. The 2016–2025 backfill combines MEDSL, Paul Heideman, Algara and Amlani and supplemental returns. The provisional 2026 snapshot adapts Call the Map, civicAPI and supplemental returns. See the [coverage notes](/docs/data-availability) before comparing contests.

```input id="extract" ref="files/LocalExtract@1"
```

Preserve the string IDs, including special seats. Only **mapped** rows fit the 2024 reporting units. **Historical** and **separate** rows count toward a contest once. **Unassigned** lines have no usable district. A missing count for an unopposed outcome is unknown. The comparison difference repeats across a contest and must never be summed.

```sql id="returns" inputs=["extract"]
SELECT contest, office, year::INTEGER AS year, state, seat, unit, name, kind,
       nullif(dem, '')::INTEGER AS dem, nullif(rep, '')::INTEGER AS rep,
       nullif(other, '')::INTEGER AS other, nullif(total, '')::INTEGER AS total,
       status, nullif(difference, '')::INTEGER AS difference, nullif(winner, '') AS winner
FROM extract
```

```clear id="discard_csv"
```

## Coverage by election

Count distinct contests separately from reporting units. House rows can cover only part of a county. Party totals alone cannot identify every winner.

```sql id="coverage" inputs=["returns"]
SELECT year, office, count(DISTINCT nullif(contest, '')) AS contests,
       count(*) FILTER (WHERE kind = 'mapped') AS mapped_rows,
       count(*) FILTER (WHERE kind = 'historical') AS historical_rows,
       count(*) FILTER (WHERE kind = 'separate') AS separate_rows,
       count(*) FILTER (WHERE kind = 'unassigned') AS unassigned_rows,
       count(DISTINCT contest) FILTER (WHERE kind = 'unopposed') AS unopposed
FROM returns GROUP BY year, office ORDER BY year, office
```
