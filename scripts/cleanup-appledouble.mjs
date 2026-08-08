import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';

async function removeAppleDoubleFiles(rootDir) {
  let removed = 0;

  async function walk(currentDir) {
    let entries = [];
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (entry.isFile() && entry.name.startsWith('._')) {
        try {
          await rm(fullPath, { force: true });
          removed += 1;
        } catch {
          // ignore files that cannot be removed
        }
      }
    }
  }

  await walk(rootDir);
  return removed;
}

const target = process.argv[2] ?? 'node_modules';
const removed = await removeAppleDoubleFiles(target);
if (removed > 0) {
  console.log(`[cleanup-appledouble] Removed ${removed} macOS AppleDouble file(s) from ${target}.`);
}
