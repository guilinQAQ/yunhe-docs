import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const rootPath = join(dirname(fileURLToPath(import.meta.url)), "..");

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "cloudflare:workers") {
    return { shortCircuit: true, url: "data:text/javascript,export const env = {};" };
  }
  if (specifier === "next/headers" || specifier === "next/navigation") {
    return {
      shortCircuit: true,
      url: "data:text/javascript,export const headers = async () => new Headers(); export const cookies = async () => ({ get: () => undefined }); export const redirect = () => {};",
    };
  }
  if (specifier.startsWith("@/")) {
    const candidateBase = join(rootPath, specifier.slice(2));
    for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
      if (existsSync(candidateBase + ext)) {
        return { shortCircuit: true, url: pathToFileURL(candidateBase + ext).href };
      }
    }
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parentDir = dirname(fileURLToPath(context.parentURL));
    const candidateBase = join(parentDir, specifier);
    if (!existsSync(candidateBase)) {
      for (const ext of [".ts", ".tsx", ".mjs", ".js"]) {
        if (existsSync(candidateBase + ext)) {
          return { shortCircuit: true, url: pathToFileURL(candidateBase + ext).href };
        }
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith("file:") && (url.endsWith(".ts") || url.endsWith(".tsx"))) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    const output = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    return { shortCircuit: true, format: "module", source: output };
  }
  return nextLoad(url, context);
}
