+++
title = "County swing clusters"
[inputs]
votes16 = "models/president-2016-county@medsl-v20"
votes20 = "models/president-2020-county@medsl-v20"
votes24 = "models/president-2024-county@medsl-v20"
+++

# Which counties moved together?

Group counties by the change in Democratic minus Republican margin in each presidential cycle. Only reporting units with votes in all three elections enter the comparison.

```sql id="features" src="./features.sql" inputs=["votes16","votes20","votes24"]
```

Each county has equal weight. These clusters describe past results and do not predict the next election.

```python id="clusters" src="./cluster.py" inputs=["features"]
```

```tsx id="map" src="./map.tsx" inputs=["clusters"]
```
