// Runs after `next build`. Old TV browser engines (e.g. Chrome 66 in Android 9 WebViews) have no
// `globalThis`, and Next places its chunk scripts above the inline polyfill in <head>, so a cached
// chunk can run first and fail. In browser chunks `self` is the same object and exists everywhere,
// so swap it in.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// .next/static for `next start`; on Vercel, Next copies the files into .vercel/output during the build.
const ROOTS = [".next/static", ".vercel/output/static"].filter((r) => existsSync(r));
const TOKEN = /(?<![.\w$"'`])globalThis(?![\w$"'`:])/g;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (p.endsWith(".js")) yield p;
  }
}

for (const root of ROOTS) {
  let changed = 0;
  for (const f of files(root)) {
    const src = readFileSync(f, "utf8");
    const out = src.replace(TOKEN, "self");
    if (out !== src) {
      writeFileSync(f, out);
      changed++;
    }
  }
  console.log(`legacy-chunks: replaced globalThis in ${changed} browser chunk(s) under ${root}`);
}
