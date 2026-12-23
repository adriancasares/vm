export function csvRow(values: (string | number | null)[]) {
  return values.map(value => {
    const s = String(value ?? "");
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  }).join(",");
}
