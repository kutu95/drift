import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const htmlPath = join(process.cwd(), 'dist', 'index.html');
let html = readFileSync(htmlPath, 'utf8');
const next = html.replace(/\s+crossorigin/g, '');
if (next === html) {
  console.log('strip-crossorigin: nothing to change');
} else {
  writeFileSync(htmlPath, next);
  console.log('strip-crossorigin: removed crossorigin attrs from dist/index.html');
}
