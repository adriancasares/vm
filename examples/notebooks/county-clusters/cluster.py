from sklearn.cluster import KMeans

counties = inputs["features"].to_pandas()
model = KMeans(n_clusters=6, random_state=42, n_init=10)
counties["cluster"] = model.fit_predict(counties[["swing20", "swing24"]])
output(counties)
