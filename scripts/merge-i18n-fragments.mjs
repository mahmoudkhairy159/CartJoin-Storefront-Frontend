#!/usr/bin/env node
/**
 * Merges `public/i18n/fragments/<area>.<lang>.json` into `public/i18n/<lang>.json`.
 * Feature agents/devs own fragments; the merged catalogues are the artefacts
 * ngx-translate loads. Fails when en/ar leaf sets differ (`--check`).
 *
 *   bun run i18n:merge          # merge
 *   bun run i18n:merge --check  # verify parity only
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/i18n/', import.meta.url));
const fragmentsDir = join(root, 'fragments');
const langs = ['en', 'ar'];
const check = process.argv.includes('--check');

const deepMerge = (target, source) => {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] = deepMerge(target[key] ?? {}, value);
    } else {
      target[key] = value;
    }
  }
  return target;
};

const leaves = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? leaves(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

const merged = {};
for (const lang of langs) {
  const base = JSON.parse(readFileSync(join(root, `${lang}.json`), 'utf8'));
  const fragments = existsSync(fragmentsDir)
    ? readdirSync(fragmentsDir).filter((f) => f.endsWith(`.${lang}.json`)).sort()
    : [];
  for (const file of fragments) {
    deepMerge(base, JSON.parse(readFileSync(join(fragmentsDir, file), 'utf8')));
  }
  merged[lang] = base;
}

const en = new Set(leaves(merged.en));
const ar = new Set(leaves(merged.ar));
const missingAr = [...en].filter((k) => !ar.has(k));
const missingEn = [...ar].filter((k) => !en.has(k));
if (missingAr.length || missingEn.length) {
  console.error('i18n parity failure');
  if (missingAr.length) console.error('  missing in ar:', missingAr.join(', '));
  if (missingEn.length) console.error('  missing in en:', missingEn.join(', '));
  process.exit(1);
}

if (!check) {
  for (const lang of langs) {
    writeFileSync(join(root, `${lang}.json`), JSON.stringify(merged[lang], null, 2) + '\n');
  }
  console.log(`merged ${en.size} keys into en.json / ar.json`);
} else {
  console.log(`i18n parity ok (${en.size} keys)`);
}
