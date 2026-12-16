#!/usr/bin/env node
// Applies drafts exported from HYBRD Staff › Code (Drafts › "Drafts (.json)") to this source folder — the step BEFORE a
// normal, owner-approved build + deploy. Dry run by default.
//   node tools/apply-code-drafts.mjs hybrd-code-drafts-….json            # check: what would change, any conflicts
//   node tools/apply-code-drafts.mjs hybrd-code-drafts-….json --write    # write the files (refuses conflicts)
//   … --write --force                                                     # also overwrite files that changed since the draft
// Then: npm run build, tests, previews → Jose approves → deploy → in the Supabase SQL editor:
//   select public.code_drafts_mark_deployed(array['<draft id>', …]::uuid[]);
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { excludedByName } from './source-bundle.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const write = args.includes('--write'), force = args.includes('--force');
if (!file) { console.error('usage: node tools/apply-code-drafts.mjs <export.json> [--write] [--force]'); process.exit(2); }
const ex = JSON.parse(readFileSync(file, 'utf8'));
if (ex.format !== 'hybrd-code-drafts' || ex.v !== 1 || !Array.isArray(ex.files)) { console.error('Not a HYBRD Code drafts export.'); process.exit(2); }
const sha = (s) => createHash('sha256').update(s).digest('hex');
const ROOTS = /^(src|supabase|public|tools)\//;
const ROOT_FILES = new Set(['index.html', 'package.json', 'vite.config.ts', 'tsconfig.json', 'README.md', 'SETUP.md']);
let problems = 0, changes = 0;
const plan = [];
for (const f of ex.files) {
  const p = String(f.path || '');
  const bad = !/^[A-Za-z0-9_@+-][A-Za-z0-9._@+/ -]*$/.test(p) || /(^|\/)\.\.?(\/|$)/.test(p) || p.includes('//') || (!ROOTS.test(p) && !ROOT_FILES.has(p)) || excludedByName(p);
  if (bad) { console.log('REFUSED   ' + p + '  (' + (excludedByName(p) || 'path not allowed') + ')'); problems++; continue; }
  if (sha(f.content) !== f.contentSha) { console.log('CORRUPT   ' + p + '  (content does not match its checksum)'); problems++; continue; }
  const abs = join(root, p);
  const cur = existsSync(abs) ? readFileSync(abs) : null;
  const curSha = cur ? sha(cur) : null;
  if (curSha === f.contentSha) { console.log('SAME      ' + p); continue; }
  const conflict = f.baseSha && curSha !== f.baseSha;
  if (conflict && !force) { console.log('CONFLICT  ' + p + '  (the file changed since the draft was made; review, then use --force)'); problems++; continue; }
  console.log((cur ? 'UPDATE    ' : 'NEW       ') + p + (conflict ? '  (overwriting newer changes: --force)' : '') + '  · draft ' + f.draftId + (f.savedBy ? ' by ' + f.savedBy : '') + ' ' + f.savedAt);
  plan.push({ abs, f }); changes++;
}
console.log('\n' + changes + ' file(s) to write, ' + problems + ' problem(s). Source build of the export: ' + ex.sourceBuild);
if (!write) { console.log('Dry run: nothing written. Add --write to apply.'); process.exit(problems ? 1 : 0); }
if (problems && !force) { console.log('Not writing anything until the problems above are fixed.'); process.exit(1); }
for (const { abs, f } of plan) writeFileSync(abs, f.content);
console.log('Wrote ' + plan.length + ' file(s). Nothing is live: build, test, preview, and deploy only after Jose approves.');
console.log("After the deploy, mark them in the Supabase SQL editor:\n  select public.code_drafts_mark_deployed(array[" + plan.map(({ f }) => "'" + f.draftId + "'").join(', ') + ']::uuid[]);');
