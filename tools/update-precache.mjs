// Обновляет список PRECACHE в sw.js по реальным файлам проекта: `npm run sw`.
// Запускайте после добавления новых модулей/файлов. Версию кэша (CACHE) менять нужно только при
// удалении файлов — иначе старые записи останутся в памяти устройства.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');

async function walk(dir, out = []) {
  for (const e of await readdir(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) await walk(rel, out);
    else out.push(`./${rel}`);
  }
  return out;
}

const files = [
  './', './index.html', './manifest.webmanifest',
  ...(await walk('css')), ...(await walk('js')), ...(await walk('icons')),
].filter((f) => !f.endsWith('.map'));

const sw = await readFile(join(root, 'sw.js'), 'utf8');
const list = files.map((f) => `  '${f}',`).join('\n');
const next = sw.replace(/const PRECACHE = \[[\s\S]*?\n\];/, `const PRECACHE = [\n${list}\n];`);
await writeFile(join(root, 'sw.js'), next);
console.log(`sw.js: ${files.length} файлов в PRECACHE`);
