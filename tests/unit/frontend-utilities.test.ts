import { describe, expect, it } from 'vitest';
import {
  formatNumber,
  isValidMobile,
  normalizePhone,
  shortDate,
  toLatinDigits,
} from '../../src/utils/formatters.ts';
import { SLOTS, timeToMinutes, todayLabelFa } from '../../src/utils/booking.ts';
import { getSalonPublicPath, getSalonPublicUrl } from '../../src/utils/salonUrl.ts';
import { copyTextToClipboard } from '../../src/utils/clipboard.ts';

describe('shared Persian front-end utilities', () => {
  it('normalizes Persian and Arabic digits to Latin digits', () => {
    expect(toLatinDigits('۰۹۱۲۳۴۵۶۷۸۹')).toBe('09123456789');
    expect(toLatinDigits('٠٩١٢٣٤٥٦٧٨٩')).toBe('09123456789');
  });

  it('normalizes and validates Iranian mobile numbers consistently', () => {
    expect(normalizePhone('۰۹۱۲ ۳۴۵-۶۷۸۹')).toBe('09123456789');
    expect(isValidMobile('۰۹۱۲۳۴۵۶۷۸۹')).toBe(true);
    expect(isValidMobile('۰۹۱۲۳۴۵۶۷')).toBe(false);
  });

  it('uses one number formatter for monetary values across the app', () => {
    expect(formatNumber(1200000)).toBe('۱,۲۰۰,۰۰۰');
  });

  it('shortens the existing Persian date-label format', () => {
    expect(shortDate('امروز (پنجشنبه ۸ آبان)')).toBe('امروز');
    expect(shortDate('۱۴۰۵-۰۸-۲۸')).toBe('۱۴۰۵-۰۸-۲۸');
  });

  it('formats the appointment heading in Tehran time across the UTC date boundary', () => {
    const shortlyAfterTehranMidnight = new Date('2026-12-02T20:45:00.000Z');
    expect(todayLabelFa(shortlyAfterTehranMidnight)).toBe('پنجشنبه ۱۲ آذر');
  });

  it('builds one canonical public URL for salon pages and safely encodes slugs', () => {
    expect(getSalonPublicPath('gisara')).toBe('/salon/gisara');
    expect(getSalonPublicUrl('gisara')).toBe('https://nobatara.ir/salon/gisara');
    expect(getSalonPublicPath('')).toBe('');
    expect(getSalonPublicPath('salon one')).toBe('/salon/salon%20one');
  });

  it('parses Persian time digits and shares the same slot presets', () => {
    expect(timeToMinutes('۱۱:۳۰')).toBe(690);
    expect(SLOTS).toContain('۱۱:۳۰');
  });

  it('reports clipboard success only after the browser accepts the write', async () => {
    const copied: string[] = [];
    const result = await copyTextToClipboard('  https://nobatara.ir/salon/gisara  ', {
      writeText: async (text) => { copied.push(text); },
    });

    expect(result).toBe(true);
    expect(copied).toEqual(['https://nobatara.ir/salon/gisara']);
  });

  it('does not report success when clipboard access is unavailable or rejected', async () => {
    await expect(copyTextToClipboard('tracking-code', null)).resolves.toBe(false);
    await expect(copyTextToClipboard('tracking-code', {
      writeText: async () => { throw new Error('clipboard denied'); },
    })).resolves.toBe(false);
    await expect(copyTextToClipboard('   ', null)).resolves.toBe(false);
  });
});
