import { parse, type Literal } from "acorn";
import { simple } from "acorn-walk";
import { transform } from "sucrase";
import type { Compile, Diagnostic } from "./index.ts";

const modules = new Set(["react", "react/jsx-runtime", "@models/map", "@models/data", "@models/ui"]);

/** Import diagnostics are author feedback. Only the iframe sandbox isolates execution. */
function checkModule(code: string) {
  let hasDefault = false;
  const used = new Set<string>();
  function check(source: Literal) {
    const specifier = String(source.value);
    if (!modules.has(specifier)) {
      throw new Error(`Unsupported import "${specifier}". Use React, @models/map, @models/ui or @models/data.`);
    }
    return specifier;
  }
  simple(parse(code, { ecmaVersion: "latest", sourceType: "module" }), {
    ImportDeclaration(node) {
      const specifier = check(node.source);
      if (!specifier.startsWith("@models/")) return;
      for (const item of node.specifiers) {
        if (item.type !== "ImportSpecifier") throw new Error(`Use named imports from ${specifier}.`);
        const name = item.imported;
        used.add(specifier + "/" + (name.type === "Identifier" ? name.name : name.value));
      }
    },
    ExportAllDeclaration(node) { check(node.source); },
    ExportDefaultDeclaration() { hasDefault = true; },
    ExportNamedDeclaration(node) {
      if (node.source) check(node.source);
      hasDefault ||= node.specifiers.some(({ exported }) =>
        (exported.type === "Identifier" ? exported.name : exported.value) === "default");
    },
    ImportExpression() { throw new Error("Use static imports in the playground."); },
  });
  // Only the sandbox can check that the exported value is a component.
  if (!hasDefault) throw new Error("Export a React component as the default export.");
  return [...used].sort();
}

export const compile: Compile = async (files, { entry }) => {
  const fail = (message: string, position?: { line: number; column: number }) => {
    const diagnostic: Diagnostic = { message, file: entry };
    if (position) Object.assign(diagnostic, { line: position.line, column: position.column + 1 });
    return { ok: false as const, diagnostics: [diagnostic] };
  };
  if (!Object.hasOwn(files, entry) || Object.keys(files).length !== 1 || !/^[\w-]+\.[jt]sx?$/.test(entry)) {
    return fail("Preview needs a single .tsx, .ts, .jsx or .js entry file.");
  }
  try {
    // Read one static binding from the first line. Model code never chooses
    // an outbound request at runtime, even when evaluating a private file.
    const header = files[entry].split(/\r?\n/, 1)[0].trim();
    let market;
    if (/^\/\/\s*@market\b/.test(header)) {
      const match = /^\/\/\s*@market\s+([A-Za-z][\w-]{0,39})\s+polymarket\s+([1-9]\d{0,77})$/.exec(header);
      if (!match || BigInt(match[2]) >= 2n ** 256n) {
        return fail("Expected // @market name polymarket <outcome token ID> on line 1.", { line: 1, column: 0 });
      }
      market = { name: match[1], tokenId: match[2] };
    }
    const { code } = transform(files[entry], {
      transforms: ["typescript", "jsx"], jsxRuntime: "automatic", production: true,
      keepUnusedImports: true, disableESTransforms: true,
    });
    const usedExports = checkModule(code);
    const output = entry.replace(/\.[jt]sx?$/, ".js");
    const bytes = new TextEncoder().encode(JSON.stringify([[output, code]]));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const codeHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    return { ok: true, draft: { entry: output, files: { [output]: code }, ...(market && { market }) }, codeHash, usedExports };
  } catch (error) {
    const { message, loc } = error as Error & { loc?: { line: number; column: number } };
    return fail(message, loc);
  }
};
