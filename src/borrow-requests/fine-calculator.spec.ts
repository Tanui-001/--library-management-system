import { calculateFine } from './fine-calculator.js';

describe('calculateFine', () => {
  it('returns 0 for an on-time or early return', () => {
    const dueDate = new Date('2026-12-10T12:00:00.000Z');

    expect(calculateFine(dueDate, new Date('2026-12-10T12:00:00.000Z'), 2)).toBe(
      0,
    );
    expect(calculateFine(dueDate, new Date('2026-12-08T09:00:00.000Z'), 2)).toBe(
      0,
    );
  });

  it('computes the fine for a late return based on days overdue and ratePerDay', () => {
    const dueDate = new Date('2026-12-10T12:00:00.000Z');
    const returnDate = new Date('2026-12-13T12:00:00.000Z');

    expect(calculateFine(dueDate, returnDate, 1.5)).toBe(4.5);
  });

  it('rounds partial overdue days up and avoids floating-point precision drift', () => {
    const dueDate = new Date('2026-12-10T12:00:00.000Z');
    const returnDate = new Date('2026-12-12T14:00:00.000Z');

    expect(calculateFine(dueDate, returnDate, 0.1)).toBe(0.3);
  });

  it('rejects invalid dates or negative rates', () => {
    const valid = new Date('2026-12-10T12:00:00.000Z');

    expect(() => calculateFine(new Date('invalid'), valid, 1)).toThrow(
      RangeError,
    );
    expect(() => calculateFine(valid, valid, -1)).toThrow(RangeError);
  });
});
