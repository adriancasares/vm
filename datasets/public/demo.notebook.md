+++
title = "Fictional state election results"
+++

# State swing fixture

These are fictional counts for testing maps. The input gives a made-up Democratic margin in percentage points for each state and DC. Each has 10,000 votes including 200 votes for other parties. The output margin is a fraction.

```input id="margins" ref="datasets/DemoPoints01@1"
```

```sql id="votes" inputs=["margins"]
SELECT id, 4900 + points * 50 AS dem, 4900 - points * 50 AS rep,
       200::DOUBLE AS other, 10000::DOUBLE AS total, points / 100 AS margin
FROM margins
```
