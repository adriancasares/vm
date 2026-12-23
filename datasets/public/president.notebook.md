+++
title = "US presidential elections by county"
+++

# How the reporting units line up

[MIT Election Data and Science Lab](https://doi.org/10.7910/DVN/VOQCHQ), Harvard Dataverse V20, CC0. The Election Data mirror snapshot is `2026-10-26.a942e8daa5`. The extract keeps major-party votes and the reported total. Other votes are the remainder. Margin is Democratic minus Republican votes divided by the total.

```input id="counts" ref="datasets/MEDSLV20Data@1"
```

```input id="units" ref="datasets/USCounty2024@1"
```

Combine Kansas City with Jackson County before calculating the margin. Keep only units matching the 2024 map. Former Connecticut counties, earlier Alaska districts, statewide ballots and a few unmatched reporting units fall out. The 3,104 units shared across years support comparisons. Only 2024 includes the 40 Alaska House districts. [Coverage is partial](/docs/data-availability). Do not derive national totals.

```python id="returns" inputs=["counts","units"] outputs=["y2016","y2020","y2024"]
import pyarrow as pa
from collections import defaultdict

for year in ("2016", "2020", "2024"):
    votes = defaultdict(lambda: [0, 0, 0])
    for row in inputs["counts"].to_pylist():
        if row["year"] != year:
            continue
        unit = row["unit_id"]
        if year == "2024":
            unit = unit.replace("AK-DISTRICT-", "02-HD")
        if unit == "MO-KANSAS-CITY":
            unit = "29095"
        for i, party in enumerate(("dem", "rep", "total")):
            votes[unit][i] += float(row[party])

    rows = []
    for unit in inputs["units"]["id"].to_pylist():
        if unit in votes:
            d, r, total = votes[unit]
            rows.append(dict(id=unit, dem=d, rep=r, other=total-d-r,
                             total=total, margin=(d-r)/total if total else None))
    assert len(rows) == (3144 if year == "2024" else 3104)
    output(pa.Table.from_pylist(rows), "y" + year)
```
