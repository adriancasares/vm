import initSqlJs from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import { rows } from "./example";

// Each run has a fresh in-memory database and no host credentials or API.
self.onmessage = async ({ data: sql }) => {
  try {
    const SQL = await initSqlJs({ locateFile: () => wasm });
    const db = new SQL.Database();
    db.run("CREATE TABLE bike_share (date TEXT, day_type TEXT, rider TEXT, rides INTEGER)");
    for (const row of rows) db.run("INSERT INTO bike_share VALUES (?,?,?,?)", row);
    db.run("PRAGMA query_only = ON");
    const query = db.prepare(sql);
    const columns = query.getColumnNames();
    if (!columns.length) throw Error("Enter a SELECT query.");
    const values = [];
    while (query.step()) {
      if (values.length >= 500) throw Error("Too many rows. Add LIMIT 500 or group the results.");
      values.push(query.get().map(value => value instanceof Uint8Array ? "[binary]" : value));
    }
    self.postMessage({ columns, values });
  } catch (error) {
    self.postMessage({ error: (error as Error).message });
  }
};
