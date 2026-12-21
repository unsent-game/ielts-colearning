#!/usr/bin/env node
// Assemble www/ for Capacitor native packaging (Android APK / iOS IPA).
// Allowlist only — same whitelist as the GitHub Pages workflow. private/
// (progress snapshot, Space exports), tools/, tests/, supabase/ and any
// keystore/secret must NEVER enter the native bundle.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const www = join(root, "www");

const FILES = ["index.html", "manifest.json", "sw.js", "privacy.html", "terms.html"];
const DIRS = ["assets", "content", "icons"];

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const f of FILES) cpSync(join(root, f), join(www, f));
for (const d of DIRS) cpSync(join(root, d), join(www, d), { recursive: true });

// Privacy gate: fail loudly if anything personal slipped in.
const FORBIDDEN = [/initial-data/, /space-export/, /\.keystore$/, /\.jks$/, /service_role/];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const rel = relative(www, p);
      for (const re of FORBIDDEN) {
        if (re.test(rel)) throw new Error(`Forbidden file in www bundle: ${rel}`);
      }
      if (/\.(html|js|json|css)$/.test(name)) {
        const text = readFileSync(p, "utf8");
        if (/initial-data|space-export/.test(text)) {
          throw new Error(`Personal-data reference in www bundle: ${rel}`);
        }
      }
    }
  }
}
walk(www);
if (existsSync(join(www, "private"))) throw new Error("private/ leaked into www bundle");

const count = [];
(function list(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) list(p);
    else count.push(relative(www, p));
  }
})(www);
console.log(`www assembled: ${count.length} files, allowlist only, no private data`);
for (const f of count.sort()) console.log("  " + f);
