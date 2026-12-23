+++
title = "Minnesota general elections, 2016–2026"
+++

# Minnesota county returns

Attach `minnesota.csv` to **extract**. Keep the results private. The Minnesota Secretary of State labels the 2026 returns unofficial. Redistribution and certification still need review.

```input id="extract" ref="files/LocalExtract@1"
```

The adapter matches county names to reporting IDs and reconciles candidate totals. DFL counts as Democratic. House rows describe county portions in the election file. Use the full contest ID to distinguish special Senate elections. The source column includes the election date and file URL.

```sql id="returns" inputs=["extract"]
SELECT contest, id, dem::INTEGER AS dem, rep::INTEGER AS rep,
       other::INTEGER AS other, total::INTEGER AS total,
       (dem::INTEGER - rep::INTEGER) / nullif(total::INTEGER, 0) AS margin,
       source, checksum
FROM extract
```
