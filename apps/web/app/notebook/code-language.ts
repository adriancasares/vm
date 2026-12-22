import { javascript } from "@codemirror/lang-javascript";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { sql, SQLDialect } from "@codemirror/lang-sql";
import { LanguageSupport } from "@codemirror/language";
import { styleTags, tags as t } from "@lezer/highlight";

// The standard SQL list treats common columns such as state as keywords.
const duckdb = SQLDialect.define({
  keywords: "all alter and anti any as asc asof at begin between by case cast check collate column columns commit copy " +
    "create cross cube current default delete desc describe distinct drop else end escape except exclude exists explain " +
    "fetch filter first following for foreign from full glob group grouping having ilike in inner insert intersect " +
    "interval into is join key last lateral left like limit macro materialized natural not nulls offset on only or order " +
    "outer over partition pivot positional preceding primary qualify range recursive references rename replace returning " +
    "right rollup row rows sample select semi set sets similar some struct summarize table tablesample temp temporary " +
    "then ties to unbounded union unique unpivot update using values view when where window with within",
  types: "bigint bit blob boolean date decimal double float hugeint integer int json list map numeric real smallint " +
    "text time timestamp timestamptz tinyint ubigint uinteger usmallint utinyint uuid varchar",
  builtin: "abs arg_max arg_min avg ceil coalesce concat corr count dense_rank exp first_value floor greatest " +
    "lag last_value lead least length ln log lower max median min mode nullif power quantile_cont rank regexp_matches " +
    "round row_number sqrt stddev string_agg strftime substr sum trim try_cast unnest upper variance",
  doubleDollarQuotedStrings: true,
  operatorChars: "*+-%<>!=&|~^/:",
});

const pythonImports = pythonLanguage.configure({ props: [styleTags({ "from as": t.moduleKeyword })] });

export function languageSupport(language: string) {
  if (language === "sql") return sql({ dialect: duckdb, upperCaseKeywords: true });
  if (language === "python") return new LanguageSupport(pythonImports, python().support);
  return language === "text" ? [] : javascript({ jsx: true, typescript: true });
}
