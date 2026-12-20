// Only public dataset IDs may be embedded in a saved artifact.
export function tableStarter(publicId?: string) {
  const method = publicId ? "publicTable" : "selectedTable";
  return `import { ${method} } from "@models/data";

const table = await ${method}(${publicId ? JSON.stringify(publicId) : ""});

export default function Model() {
  if (!table) return <p>Sign in and choose a dataset under My input to run this model.</p>;
  const { columns, rows, total } = table;
  return (
    <main style={{ padding: "5%" }}>
      <h1>{total} rows · {columns.length} columns</h1>
      <table cellPadding={8} style={{ textAlign: "left" }}>
        <thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{rows.slice(0, 20).map((row, i) =>
          <tr key={i}>{columns.map(c => <td key={c}>{String(row[c] ?? "—")}</td>)}</tr>
        )}</tbody>
      </table>
    </main>
  );
}
`;
}
