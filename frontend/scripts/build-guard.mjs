import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JavaScriptObfuscator from "javascript-obfuscator";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const inputPath = resolve(rootDir, "src/security-source/guard-core.js");
const outputPath = resolve(rootDir, "src/generated/guard-obfuscated.ts");

const source = readFileSync(inputPath, "utf8");

const result = JavaScriptObfuscator.obfuscate(source, {
  compact: true,
  controlFlowFlattening: true,
  deadCodeInjection: false,
  stringArray: true,
  stringArrayEncoding: ["base64"],
  selfDefending: false,
  target: "browser",
});

const obfuscated = result.getObfuscatedCode();
const banner = "// File duoc tao tu dong boi scripts/build-guard.mjs - khong sua truc tiep.\n";
const content = `${banner}export const OBFUSCATED_GUARD_SCRIPT = ${JSON.stringify(obfuscated)};\n`;

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, content, "utf8");

console.log(`[build-guard] Generated ${outputPath} (${obfuscated.length} chars)`);
