+++
title = "County swing clusters"
+++

# Which counties moved together?

Group counties by the change in Democratic minus Republican margin in each presidential cycle. Only reporting units with votes in all three elections enter the comparison.

```input id="votes16" ref="datasets/USPres2016Co@1"
```

```input id="votes20" ref="datasets/USPres2020Co@1"
```

```input id="votes24" ref="datasets/USPres2024Co@1"
```

```sql id="features" src="./features.sql" inputs=["votes16","votes20","votes24"]
```

Each county has equal weight. These clusters describe past results and do not predict the next election.

```python id="clusters" src="./cluster.py" inputs=["features"]
```

```tsx id="map" src="./map.tsx" inputs=["clusters"]
```
