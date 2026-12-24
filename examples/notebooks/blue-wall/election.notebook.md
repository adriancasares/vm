+++
title = "The last 44 electoral votes"
+++

# The last 44 electoral votes

In 2024, Donald Trump won Wisconsin, Michigan and Pennsylvania. What would have changed if Kamala Harris had done a little better in every county? Try shifting the Democratic margin by one point, then two. Next, hold the margin fixed and change turnout in each state's five largest voting counties.

## Build the county results

Join the [2024 presidential returns](/p/USPres2024Co) from MIT Election Data and Science Lab (V20, CC0) to the [2024 reporting geography](/p/USCounty2024) by county ID. Rank counties by all votes cast in 2024. Keep this ranking fixed throughout the simulation.

```input id="units" ref="datasets/USCounty2024@1"
```

```input id="votes" ref="datasets/USPres2024Co@1"
```

```sql id="counties" inputs=["units","votes"]
SELECT u.id, u.name, u.parent AS state_id,
       v.dem, v.rep, v.total,
       row_number() OVER (PARTITION BY u.parent ORDER BY v.total DESC, u.id) AS vote_rank
FROM units u
LEFT JOIN votes v ON u.id = v.id
WHERE u.parent IN ('26','42','55')
ORDER BY u.id
```

## Replay the election

The [National Archives electoral count](https://www.archives.gov/electoral-college/2024) gives Harris 226 electoral votes and Trump 312. Hold the other results fixed at 226 and 268. Award Wisconsin's 10 votes, Michigan's 15 and Pennsylvania's 19 to each state's simulated winner. A tie leaves that state's votes unassigned.

```tsx id="replay" inputs=["counties"] src="./replay.tsx"
```

## Check the arithmetic

Each margin is Democratic votes minus Republican votes divided by all votes cast. A one-point shift toward Harris transfers half a percentage point of all votes from Trump to Harris. The turnout control scales all votes in the five largest voting counties of each state equally, preserving their shares. The model keeps fractional votes until display. It assumes the same shift everywhere and does not estimate win probabilities.

```sql id="baseline" inputs=["counties"]
SELECT state_id, count(*) AS counties, count(DISTINCT id) AS distinct_ids,
       count(total) AS matched, sum(dem) AS harris, sum(rep) AS trump, sum(total) AS votes,
       round(100 * sum(dem-rep) / sum(total), 3) AS margin_pp,
       round(100 * sum(CASE WHEN vote_rank <= 5 THEN total ELSE 0 END) / sum(total), 1) AS top_five_pct
FROM counties GROUP BY state_id ORDER BY margin_pp DESC
```

Coverage should be 72 Wisconsin, 83 Michigan and 67 Pennsylvania counties. We use the mapped returns for these states only. No national popular vote is inferred from the partial US county dataset.
