import type { Language, NoticeItem } from '../types';
import { toLocalDigits } from './format';

/**
 * Seamlessly resolves a notice title across modern (title / titleBn) and
 * legacy (titleEn) Firestore fields with single-language fallback.
 */
export function getNoticeTitle(notice: NoticeItem, lang: Language): string {
  const bn = (notice.titleBn || '').trim();
  const en = (notice.title || notice.titleEn || '').trim();
  return lang === 'bn' ? bn || en : en || bn;
}

/**
 * Seamlessly resolves full notice body text across modern (body / bodyBn)
 * and alternate (detailsEn / detailsBn) fields with clean fallback.
 */
export function getNoticeBody(notice: NoticeItem, lang: Language): string {
  const bn = (notice.bodyBn || notice.detailsBn || '').trim();
  const en = (notice.body || notice.detailsEn || '').trim();
  return lang === 'bn' ? bn || en : en || bn;
}

/**
 * Builds a concise ticker snippet: title + optional short preview of body.
 */
export function getNoticeTickerSnippet(notice: NoticeItem, lang: Language): {
  title: string;
  snippet: string;
} {
  const custom = (notice.tickerText || '').trim();
  const title = custom || getNoticeTitle(notice, lang);
  if (custom) return { title, snippet: '' };
  const rawBody = getNoticeBody(notice, lang).replace(/\s+/g, ' ').trim();
  if (!rawBody || rawBody === title) return { title, snippet: '' };
  const snippet = rawBody.length > 68 ? `${rawBody.slice(0, 68).trim()}…` : rawBody;
  return { title, snippet };
}

/**
 * Returns a compact localized countdown string like "2h left" / "২ ঘ. বাকি".
 */
export function getTickerCountdown(
  expiresAt: string | null | undefined,
  lang: Language,
  nowMs: number
): string {
  if (!expiresAt) return '';
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return '';
  const totalMin = Math.floor(diffMs / 60_000);
  if (totalMin < 1) return lang === 'bn' ? '<১ মি. বাকি' : '<1m left';
  if (totalMin < 60) {
    return lang === 'bn'
      ? `${toLocalDigits(totalMin, lang)} মি. বাকি`
      : `${totalMin}m left`;
  }
  const totalHours = Math.floor(totalMin / 60);
  if (totalHours < 24) {
    return lang === 'bn'
      ? `${toLocalDigits(totalHours, lang)} ঘ. বাকি`
      : `${totalHours}h left`;
  }
  const days = Math.floor(totalHours / 24);
  return lang === 'bn'
    ? `${toLocalDigits(days, lang)} দিন বাকি`
    : `${days}d left`;
}
