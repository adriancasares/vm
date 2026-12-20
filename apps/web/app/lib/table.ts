import Papa from "papaparse";

export type Cell = string | number | boolean | null;
export interface TableInput {
  columns: string[];
  rows: Record<string, Cell>[];
  total: number;
}

function checkHeaders(columns: string[]) {
  if (!columns.length || columns.some(key => !key.trim()) || new Set(columns).size !== columns.length) {
    throw Error("Use unique, nonempty column names.");
  }
}

// Validate the whole file even when collecting only a preview. Preserve CSV
// strings verbatim, especially geographic identifiers with leading zeroes.
export function parseTable(name: string, bytes: ArrayBuffer, limit = Infinity): TableInput {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("Save the file as UTF-8 text.");
  }
  if (text.includes("\0")) throw Error("Upload a text file without binary data.");
  const table: TableInput = { columns: [], rows: [], total: 0 };
  if (/\.json$/i.test(name)) {
    let rows: unknown;
    try { rows = JSON.parse(text); } catch { throw Error("Invalid JSON file."); }
    if (!Array.isArray(rows)) throw Error("Use a JSON array of records.");
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) throw Error("Every row must be a JSON object.");
      if (!table.total) {
        table.columns = Object.keys(row);
        checkHeaders(table.columns);
      }
      if (Object.keys(row).length !== table.columns.length || table.columns.some(key =>
        !Object.hasOwn(row, key) || (row[key] !== null && typeof row[key] === "object") ||
        (typeof row[key] === "number" && !Number.isFinite(row[key])))) {
        throw Error("Use the same columns in each row and only text, numbers, booleans or null.");
      }
      if (++table.total <= limit) table.rows.push(row);
    }
  } else {
    Papa.parse<string[]>(text, {
      delimiter: ",", skipEmptyLines: true,
      step({ data, errors }) {
        if (errors.length) throw Error("Check the quoting in your CSV file.");
        if (!table.columns.length) {
          table.columns = data;
          checkHeaders(data);
        } else {
          if (data.length !== table.columns.length) throw Error("Wrong column count in data row " + (table.total + 1) + ".");
          if (++table.total <= limit) table.rows.push(Object.fromEntries(table.columns.map((key, i) => [key, data[i]])));
        }
      },
    });
  }
  if (!table.total) throw Error("Include at least one row of data.");
  return table;
}
