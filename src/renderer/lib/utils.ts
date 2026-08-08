export const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
export const slugify = (text: string) => text.toLowerCase().trim().replace(/[^a-z0-9_]+/g, '_');
export const nowIso = () => new Date().toISOString();
