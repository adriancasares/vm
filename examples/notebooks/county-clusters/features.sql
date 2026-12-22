SELECT id, 100 * (votes20.margin - votes16.margin) AS swing20,
           100 * (votes24.margin - votes20.margin) AS swing24
FROM votes16 JOIN votes20 USING (id) JOIN votes24 USING (id)
WHERE votes16.total > 0 AND votes20.total > 0 AND votes24.total > 0
ORDER BY id
