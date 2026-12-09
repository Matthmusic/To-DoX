import { describe, it, expect } from 'vitest';
import { countLeaveDays, frenchHolidays, isLateNotice, slotIndex } from './leaveDays';

describe('countLeaveDays', () => {
  it('compte les jours ouvrés, week-end exclu', () => {
    // lundi 2026-03-02 -> vendredi 2026-03-06
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-06', 'pm')).toBe(5);
    // vendredi -> lundi : 2 jours ouvrés
    expect(countLeaveDays('2026-03-06', 'am', '2026-03-09', 'pm')).toBe(2);
  });
  it('gère les demi-journées', () => {
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-02', 'am')).toBe(0.5);
    expect(countLeaveDays('2026-03-02', 'pm', '2026-03-02', 'pm')).toBe(0.5);
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-02', 'pm')).toBe(1);
    expect(countLeaveDays('2026-03-02', 'pm', '2026-03-03', 'am')).toBe(1);
  });
  it('exclut les jours fériés', () => {
    // 2026-05-01 (vendredi, férié) et 2026-05-08 (vendredi, férié)
    expect(countLeaveDays('2026-04-30', 'am', '2026-05-04', 'pm')).toBe(2);
    expect(frenchHolidays(2026).has('2026-04-06')).toBe(true); // lundi de Pâques 2026
    expect(frenchHolidays(2026).has('2026-05-14')).toBe(true); // Ascension 2026
    expect(frenchHolidays(2026).has('2026-05-25')).toBe(true); // lundi de Pentecôte 2026
  });
  it('refuse les périodes incohérentes ou vides', () => {
    expect(() => countLeaveDays('2026-03-05', 'am', '2026-03-02', 'pm')).toThrow();
    expect(() => countLeaveDays('2026-03-02', 'pm', '2026-03-02', 'am')).toThrow();
    expect(() => countLeaveDays('2026-03-07', 'am', '2026-03-08', 'pm')).toThrow(); // samedi-dimanche
    expect(() => countLeaveDays('2026-02-30', 'am', '2026-03-02', 'pm')).toThrow();
  });
});

describe('isLateNotice', () => {
  it('signale un départ à moins d\'un mois', () => {
    expect(isLateNotice('2026-03-10', new Date('2026-03-01T10:00:00Z'))).toBe(true);
    expect(isLateNotice('2026-04-01', new Date('2026-03-01T10:00:00Z'))).toBe(false);
    expect(isLateNotice('2026-03-31', new Date('2026-03-01T10:00:00Z'))).toBe(true);
  });
});

describe('slotIndex', () => {
  it('ordonne les demi-journées', () => {
    expect(slotIndex('2026-03-02', 'pm')).toBe(slotIndex('2026-03-02', 'am') + 1);
    expect(slotIndex('2026-03-03', 'am')).toBe(slotIndex('2026-03-02', 'pm') + 1);
  });
});
