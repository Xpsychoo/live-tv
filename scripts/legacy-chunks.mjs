// Runs after `next build`. Old TV browser engines (e.g. Chrome 66 in Android 9 WebViews) have no
// `globalThis`, and Next places its chunk scripts above the inline polyfill in <head>, so a cached
// chunk can run first and fail. In browser chunks `self` is the same object and exists everywhere,
// so swap it in.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = ".next/static";
const TOKEN = /(?<![.\w$"'`])globalThis(?![\w$"'`:])/g;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (p.endsWith(".js")) yield p;
  }
}

let changed = 0;
for (const f of files(ROOT)) {
  const src = readFileSync(f, "utf8");
  const out = src.replace(TOKEN, "self");
  if (out !== src) {
    writeFileSync(f, out);
    changed++;
  }
}
console.log(`legacy-chunks: replaced globalThis in ${changed} browser chunk(s)`);
