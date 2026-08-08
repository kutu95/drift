import path from 'node:path';

export function resolveImagePath(file: string, assetsDir: string) {
  if (!file) return '';
  if (/^[a-zA-Z]:\\/.test(file) || file.startsWith('/')) return file;
  if (file.startsWith('file://')) return file.replace('file://', '');
  if (file.startsWith('http://') || file.startsWith('https://') || file.startsWith('data:')) return '';
  return path.join(assetsDir, file);
}

export function mimeFromPath(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'image/jpeg';
}
