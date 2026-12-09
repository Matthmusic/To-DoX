import { describe, it, expect } from 'vitest';
import { countLeave, countLeaveDays, frenchHolidays, isLateNotice, slotIndex, SATURDAY_LIMIT } from './leaveDays';

describe('countLeaveDays', () => {
  it('compte les jours ouvrés, week-end exclu', () => {
    // lundi 2026-03-02 -> vendredi 2026-03-06
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-06', 'pm')).toBe(5);
    // vendredi -> lundi : vendredi + samedi (compté) + lundi = 3 ; le dimanche ne compte jamais
    expect(countLeaveDays('2026-03-06', 'am', '2026-03-09', 'pm')).toBe(3);
  });
  it('gère les demi-journées', () => {
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-02', 'am')).toBe(0.5);
    expect(countLeaveDays('2026-03-02', 'pm', '2026-03-02', 'pm')).toBe(0.5);
    expect(countLeaveDays('2026-03-02', 'am', '2026-03-02', 'pm')).toBe(1);
    expect(countLeaveDays('2026-03-02', 'pm', '2026-03-03', 'am')).toBe(1);
  });
  it('exclut les jours fériés', () => {
    // 2026-05-01 (vendredi, férié) et 2026-05-08 (vendredi, férié)
    // jeudi 30/04 + vendredi 1er mai (férié, exclu) + samedi 2 (compté) + lundi 4 = 3
    expect(countLeaveDays('2026-04-30', 'am', '2026-05-04', 'pm')).toBe(3);
    expect(frenchHolidays(2026).has('2026-04-06')).toBe(true); // lundi de Pâques 2026
    expect(frenchHolidays(2026).has('2026-05-14')).toBe(true); // Ascension 2026
    expect(frenchHolidays(2026).has('2026-05-25')).toBe(true); // lundi de Pentecôte 2026
  });
  it('refuse les périodes incohérentes ou vides', () => {
    expect(() => countLeaveDays('2026-03-05', 'am', '2026-03-02', 'pm')).toThrow();
    expect(() => countLeaveDays('2026-03-02', 'pm', '2026-03-02', 'am')).toThrow();
    expect(() => countLeaveDays('2026-03-08', 'am', '2026-03-08', 'pm')).toThrow(); // dimanche seul
    expect(() => countLeaveDays('2026-03-07', 'am', '2026-03-08', 'pm', ['2026-01-03','2026-01-10','2026-01-17','2026-01-24','2026-01-31'])).toThrow(); // quota de samedis épuisé
    expect(() => countLeaveDays('2026-02-30', 'am', '2026-03-02', 'pm')).toThrow();
    expect(() => countLeaveDays('0202-01-11', 'am', '2027-01-16', 'pm')).toThrow(/trop longue/); // année transitoire d'une saisie clavier (0202 en tapant 2027)
    expect(countLeaveDays('2026-01-01', 'am', '2026-12-31', 'pm')).toBeGreaterThan(200); // une année entière reste possible
  });
});

describe('samedis', () => {
  it('compte chaque samedi de la période, 1 jour chacun', () => {
    const r = countLeave('2026-03-02', 'am', '2026-03-14', 'pm'); // deux semaines lundi -> samedi
    expect(r.days).toBe(12);
    expect(r.saturdays).toEqual(['2026-03-07', '2026-03-14']);
  });
  it('plafonne à 5 samedis par an, les suivants valent 0', () => {
    const used = ['2026-01-03', '2026-01-10', '2026-01-17', '2026-01-24']; // 4 déjà décomptés en 2026
    const r = countLeave('2026-03-02', 'am', '2026-03-14', 'pm', used);
    expect(r.saturdays).toEqual(['2026-03-07']); // un seul samedi encore disponible
    expect(r.days).toBe(11);
    expect(SATURDAY_LIMIT).toBe(5);
  });
  it('le quota est annuel', () => {
    const used = ['2026-01-03', '2026-01-10', '2026-01-17', '2026-01-24', '2026-01-31'];
    expect(countLeave('2027-01-04', 'am', '2027-01-09', 'pm', used).saturdays).toEqual(['2027-01-09']);
  });
  it('un samedi férié ne compte pas comme samedi', () => {
    // 2026-05-01 est un vendredi ; 2022-01-01 est un samedi férié
    expect(countLeave('2021-12-31', 'am', '2022-01-03', 'pm').saturdays).toEqual([]);
  });
  it('demi-journée sur un samedi de début ou de fin', () => {
    expect(countLeave('2026-03-07', 'pm', '2026-03-07', 'pm').days).toBe(0.5);
    expect(countLeave('2026-03-06', 'am', '2026-03-07', 'am').days).toBe(1.5);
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
