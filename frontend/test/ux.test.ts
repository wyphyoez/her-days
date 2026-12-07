import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
interface UX {
  cycleDay(start: string, today: string): number | null;
  calendarDays(year: number, month: number): { offset: number; days: string[] };
  dateKind(date: string, periods: {start_date: string; end_date?: string}[], prediction: Record<string, unknown> | null): string;
}
const ux = runInNewContext(readFileSync(resolve(process.cwd(), 'frontend/ux.js'), 'utf8') + ';HerDaysUX') as UX;
describe('Cloudflare source presentation — no new prediction formulas', () => {
  it('counts actual cycle days without wrapping a late cycle', () => {
    expect(ux.cycleDay('2026-12-01','2026-12-01')).toBe(1);
    expect(ux.cycleDay('2026-11-01','2026-12-06')).toBe(36);
  });
  it('does not invent a cycle day for missing, invalid or future dates', () => {
    expect(ux.cycleDay('','2026-12-06')).toBeNull();
    expect(ux.cycleDay('2026-02-30','2026-12-06')).toBeNull();
    expect(ux.cycleDay('2026-12-07','2026-12-06')).toBeNull();
  });
  it('does not turn an open-ended record into invented period days', () => {
    const periods = [{start_date:'2026-12-01'}];
    expect(ux.dateKind('2026-12-01', periods, null)).toBe('recorded');
    expect(ux.dateKind('2026-12-02', periods, null)).toBe('');
  });
  it('uses exact Worker prediction dates and no unavailable estimates', () => {
    const prediction = {available:true, nextPeriod:'2026-12-28',ovulation:'2026-12-14',fertileStart:'2026-12-09',fertileEnd:'2026-12-15'};
    expect(ux.dateKind('2026-12-28',[],prediction)).toBe('predicted');
    expect(ux.dateKind('2026-12-14',[],prediction)).toBe('ovulation');
    expect(ux.dateKind('2026-12-09',[],prediction)).toBe('fertile');
    expect(ux.dateKind('2026-12-15',[],prediction)).toBe('fertile');
    expect(ux.dateKind('2026-12-16',[],prediction)).toBe('');
    expect(ux.dateKind('2026-12-14',[],{...prediction,available:false})).toBe('');
  });
  it('recorded days override estimates', () => {
    expect(ux.dateKind('2026-12-14',[{start_date:'2026-12-12',end_date:'2026-12-16'}],{available:true,ovulation:'2026-12-14'})).toBe('recorded');
  });
  it('renders leap February and December with a Monday-first offset', () => {
    expect(ux.calendarDays(2028,1).days).toHaveLength(29);
    expect(ux.calendarDays(2026,11).offset).toBe(1);
    expect(ux.calendarDays(2026,11).days[30]).toBe('2026-12-31');
  });
});
