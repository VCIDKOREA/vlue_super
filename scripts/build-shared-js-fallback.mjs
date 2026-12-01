/** Fallback: emit key shared JS into dist when tsc is slow on USB */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/shared");
const src = path.join(root, "src");
const dist = path.join(root, "dist");

function stripTs(code) {
  return code
    .replace(/^import type .+$/gm, "")
    .replace(/\bexport type [^=]+=\s*[^;]+;/gm, "")
    .replace(/\bexport type \{[^}]+\}\s*from\s*[^;]+;/gm, "")
    .replace(/\btype [A-Za-z0-9_]+ =[\s\S]*?;(?=\n(?:export |const |function |\/\*|\/\/|$))/g, "")
    .replace(/:\s*[A-Za-z0-9_<>|'\"\[\]\s|&{},.?]+(?=\s*[=),;])/g, "")
    .replace(/ as const/g, "")
    .replace(/ satisfies [A-Za-z0-9_<>|]+/g, "");
}

const files = [
  "membership/vlueLaunchPricingPolicy.ts",
  "membership/vluePricingPolicy2026.ts",
  "membership/membershipBmConstants.ts",
  "pricing/pricingConfigTypes.ts"
];

for (const rel of files) {
  const inPath = path.join(src, rel);
  const outPath = path.join(dist, rel.replace(/\.ts$/, ".js"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const raw = fs.readFileSync(inPath, "utf8");
  fs.writeFileSync(outPath, stripTs(raw), "utf8");
  console.log("wrote", outPath);
}

const indexTs = fs.readFileSync(path.join(src, "index.ts"), "utf8");
fs.writeFileSync(path.join(dist, "index.js"), stripTs(indexTs), "utf8");
console.log("done");
