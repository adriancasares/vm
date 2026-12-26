#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runNotebook } from "./run.ts";

const usage = `Usage: votermodels run <notebook.md> [options]

  --input alias=file   Supply a dataset or private file as .arrow, .csv or .json. Repeatable.
  --out dir            Write Arrow results here. Default: .models/out/<notebook> beside the notebook.
  --cache dir          Keep raw downloads here. Default: ~/.cache/models/raw
  --check              Compare computed results with expected.json
  --update             Record computed results in expected.json`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      input: { type: "string", multiple: true, default: [] }, out: { type: "string" }, cache: { type: "string" },
      check: { type: "boolean" }, update: { type: "boolean" }, help: { type: "boolean", short: "h" },
    },
  });
  const [command, file, extra] = positionals;
  if (values.help) console.log(usage);
  else {
    if (command !== "run" || !file || extra) throw Error(usage);
    const inputs = Object.fromEntries(values.input.map(value => {
      const at = value.indexOf("=");
      if (at < 1 || at === value.length - 1) throw Error("Expected --input alias=file");
      return [value.slice(0, at), value.slice(at + 1)];
    }));
    const { out, results } = await runNotebook(file, { ...values, inputs });
    for (const [name, { rows, hash, error }] of Object.entries(results)) {
      console.log(`${name}  ${rows} rows  ${hash ?? "not hashed: " + error}`);
    }
    console.log(!out ? "Nothing to run or check. This notebook only has inputs."
      : values.check ? "Matches expected.json" : values.update ? "Updated expected.json" : "Wrote " + out);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
