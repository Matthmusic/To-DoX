import { describe, it, expect } from 'vitest';
import { leaveReminderDue } from './useLeaveReminder';

describe('leaveReminderDue', () => {
  it('pas avant 10h', () => {
    expect(leaveReminderDue(new Date(2027, 0, 11, 9, 59), null)).toBe(false);
  });
  it('à partir de 10h, une fois par jour', () => {
    expect(leaveReminderDue(new Date(2027, 0, 11, 10, 0), null)).toBe(true);
    expect(leaveReminderDue(new Date(2027, 0, 11, 15, 30), '2027-01-10')).toBe(true);
    expect(leaveReminderDue(new Date(2027, 0, 11, 15, 30), '2027-01-11')).toBe(false);
  });
});
