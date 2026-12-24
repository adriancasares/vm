+++
title = "Which way did Texas counties swing?"
+++

# Which way did Texas counties swing?

Compare the 2016 and 2020 presidential elections. Does the answer change if we give more weight to counties that cast more votes?

Use the MIT Election Data and Science Lab county tables (V20, CC0). Each margin is Democratic votes minus Republican votes divided by all reported votes. A positive change means a shift toward Democrats. See [coverage](/docs/data-availability).

```input id="units" ref="datasets/USCounty2024@1"
```

```input id="votes16" ref="datasets/USPres2016Co@1"
```

```input id="votes20" ref="datasets/USPres2020Co@1"
```

Start with the reporting units in Texas (state FIPS 48). Keep counties even if the comparison is missing. The pinned inputs have one row per ID.

```sql id="counties" inputs=["units","votes16","votes20"]
SELECT u.id, u.name, a.total AS votes16, b.total AS votes20,
       CASE WHEN a.total > 0 AND b.total > 0
            THEN 100 * (b.margin - a.margin) END AS swing_pp
FROM units u
LEFT JOIN votes16 a USING (id)
LEFT JOIN votes20 b USING (id)
WHERE u.parent = '48'
ORDER BY u.id
```

Switch **Weight by** from equal counties to 2016 votes. The map shows the same counties each time. Watch what happens to the direction of the average.

```tsx id="swing" inputs=["counties"] src="./swing.tsx"
```

Compare the same counties three ways. Hold each set of weights fixed across both years. Check the number of matched counties before interpreting the averages.

```sql id="comparison" inputs=["counties"]
SELECT count(*) AS expected, count(swing_pp) AS matched,
       round(avg(swing_pp), 2) AS equal_pp,
       round(weighted_avg(swing_pp, votes16), 2) AS weighted_2016_pp,
       round(weighted_avg(swing_pp, votes20), 2) AS weighted_2020_pp
FROM counties
```

All 254 counties match. The average county shifted 3.22 points toward Republicans. Weighting each change by 2016 votes gives a 2.86 point shift toward Democrats. Using 2020 votes gives 3.06 points toward Democrats. These averages answer different questions. Calculating the change in statewide margin would require aggregating votes separately for each year.

## Which counties account for the difference?

Multiply each county's swing by the change in its weight. Contributions add up to the gap between the 2016-weighted and equal averages before rounding.

```sql id="contributions" inputs=["counties"]
SELECT id, name, swing_pp,
       swing_pp * (votes16 / sum(votes16) OVER () - 1.0 / count(*) OVER ()) AS contribution_pp
FROM counties
WHERE swing_pp IS NOT NULL
ORDER BY abs(contribution_pp) DESC, id
```

Try excluding the largest contributor from the counties query. Does the direction still reverse? Update the interpretation when you change the sample. County averages cannot tell us how individual voters switched.
