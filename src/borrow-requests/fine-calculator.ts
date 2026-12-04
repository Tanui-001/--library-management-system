const MS_PER_DAY = 1000 * 60 * 60 * 24;

export const DEFAULT_FINE_RATE_PER_DAY = 1;

/**
 * Computes the overdue fine for a returned book.
 * Returns 0 when returned on or before the due date; charges per started day late.
 */
export function calculateFine(
  dueDate: Date,
  returnDate: Date,
  ratePerDay = DEFAULT_FINE_RATE_PER_DAY,
): number {
  if (Number.isNaN(dueDate.getTime()) || Number.isNaN(returnDate.getTime())) {
    throw new RangeError('dueDate and returnDate must be valid Date instances');
  }
  if (!Number.isFinite(ratePerDay) || ratePerDay < 0) {
    throw new RangeError('ratePerDay must be a non-negative finite number');
  }

  const diffMs = returnDate.getTime() - dueDate.getTime();
  if (diffMs <= 0) {
    return 0;
  }

  const daysLate = Math.ceil(diffMs / MS_PER_DAY);
  return Math.round(daysLate * ratePerDay * 100) / 100;
}
