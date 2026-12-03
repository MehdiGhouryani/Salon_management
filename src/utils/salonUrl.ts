export const SALON_PUBLIC_ORIGIN = 'https://nobatara.ir';

export function getSalonPublicPath(slug: string): string {
  const normalized = String(slug || '').trim();
  return normalized ? `/salon/${encodeURIComponent(normalized)}` : '';
}

export function getSalonPublicUrl(slug: string): string {
  const path = getSalonPublicPath(slug);
  return path ? `${SALON_PUBLIC_ORIGIN}${path}` : '';
}
