#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const allowLegacyHls = process.argv.includes("--allow-legacy-hls");
const MAX_LINES = 600;
const errors = [];
const warnings = [];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "target") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (st.isFile()) out.push(full);
  }
  return out;
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, "/");
}

function countLines(text) {
  if (text.length === 0) return 0;
  return text.split(/\r?\n/).length;
}

// 1. Cam tai tao monolith cu & /admin ngoai route group
for (const forbidden of [
  path.join(ROOT, "frontend/src/components/admin/AdminPortal.tsx"),
  path.join(ROOT, "frontend/src/app/admin/page.tsx"),
]) {
  if (existsSync(forbidden)) {
    errors.push(`Khong duoc ton tai tep cu: ${rel(forbidden)}`);
  }
}

const cmsPage = path.join(ROOT, "frontend/src/app/cms/page.tsx");
if (!existsSync(cmsPage) || !readFileSync(cmsPage, "utf8").includes("permanentRedirect")) {
  errors.push("frontend/src/app/cms/page.tsx phai dung permanentRedirect('/admin').");
}

// 2. Kiem tra tran cung 600 dong/tep trong tang Admin FE & BE
for (const f of walk(path.join(ROOT, "frontend/src/components/admin"))) {
  if (!/\.(ts|tsx|css)$/.test(f)) continue;
  const lines = countLines(readFileSync(f, "utf8"));
  if (lines > MAX_LINES) {
    errors.push(`Vuot tran ${MAX_LINES} dong (${lines} dong): ${rel(f)}`);
  } else if (lines > 450) {
    warnings.push(`Can nhac tach nho (>450 dong, ${lines} dong): ${rel(f)}`);
  }
}

for (const dir of [
  path.join(ROOT, "backend/src/main/java/com/rapphim/warehouse/service/admin"),
  path.join(ROOT, "backend/src/main/java/com/rapphim/warehouse/web/admin"),
]) {
  for (const f of walk(dir)) {
    if (!f.endsWith(".java")) continue;
    const lines = countLines(readFileSync(f, "utf8"));
    if (lines > MAX_LINES) {
      errors.push(`Vuot tran ${MAX_LINES} dong (${lines} dong): ${rel(f)}`);
    } else if (lines > 450) {
      warnings.push(`Can nhac tach nho (>450 dong, ${lines} dong): ${rel(f)}`);
    }
  }
}

// 3. Cam ghi o dia trong Next.js API routes
for (const f of walk(path.join(ROOT, "frontend/src/app/api"))) {
  if (!/\.(ts|tsx|js|mjs)$/.test(f)) continue;
  const content = readFileSync(f, "utf8");
  const isLegacyHls = rel(f) === "frontend/src/app/api/admin/hls-rules/route.ts";
  if (/(writeFileSync|renameSync|mkdirSync|promises\.writeFile)\s*\(/.test(content)) {
    if (allowLegacyHls && isLegacyHls) {
      warnings.push(`Legacy HLS write tam chap nhan do --allow-legacy-hls: ${rel(f)}`);
    } else {
      errors.push(`Cam ghi file o dia trong frontend/src/app/api/**: ${rel(f)}`);
    }
  }
}

// 4. Cam Jackson 2 (com.fasterxml.jackson.* tru annotation) trong Backend
const jackson2Re = /com\.fasterxml\.jackson\.(?!annotation\.)/;
for (const f of walk(path.join(ROOT, "backend/src"))) {
  if (!f.endsWith(".java")) continue;
  const content = readFileSync(f, "utf8");
  if (jackson2Re.test(content)) {
    errors.push(`Phat hien Jackson 2 bi cam trong ${rel(f)}`);
  }
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`[WARN] ${w}`);
}

if (errors.length > 0) {
  for (const e of errors) console.error(`[FAIL] ${e}`);
  process.exit(1);
}

console.log("[PASS] verify-admin-sync: tat ca quy tac kien truc deu dat.");
