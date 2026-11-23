import type { BsPeriodOption } from '../types/hmis';

export const BS_MONTH_NAMES = [
  'Baisakh',
  'Jestha',
  'Asar',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Paush',
  'Magh',
  'Falgun',
  'Chaitra',
] as const;

/**
 * Verified Bikram Sambat (BS) month lengths for BS 2070 through BS 2090.
 * Reference epoch: 2070-01-01 BS = 2013-04-14 AD (UTC).
 */
const BS_MONTH_DAYS: Record<number, readonly number[]> = {
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2082: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2083: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2084: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2085: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2086: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2087: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2088: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2089: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2090: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
};

export const BS_MIN_YEAR = 2070;
export const BS_MAX_YEAR = 2090;

const EPOCH_AD_UTC = Date.UTC(2013, 3, 14); // 2013-04-14 AD == 2070-01-01 BS
const MS_PER_DAY = 86_400_000;

export interface BsDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..32
}

export function getDaysInBsMonth(year: number, month: number): number {
  const row = BS_MONTH_DAYS[year];
  if (!row || month < 1 || month > 12) return 30;
  return row[month - 1];
}

export function formatIsoDateUtc(utcMs: number): string {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function bsToAd(year: number, month: number, day: number): string {
  let offsetDays = 0;
  for (let y = BS_MIN_YEAR; y < year; y++) {
    const months = BS_MONTH_DAYS[y];
    if (!months) break;
    for (let i = 0; i < 12; i++) {
      offsetDays += months[i];
    }
  }
  const currentYearMonths = BS_MONTH_DAYS[year];
  if (currentYearMonths) {
    for (let m = 1; m < month; m++) {
      offsetDays += currentYearMonths[m - 1];
    }
  }
  offsetDays += day - 1;
  return formatIsoDateUtc(EPOCH_AD_UTC + offsetDays * MS_PER_DAY);
}

export function adToBs(date: Date = new Date()): BsDate {
  const targetUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  let remainingDays = Math.floor((targetUtc - EPOCH_AD_UTC) / MS_PER_DAY);

  if (remainingDays < 0) {
    return { year: BS_MIN_YEAR, month: 1, day: 1 };
  }

  for (let y = BS_MIN_YEAR; y <= BS_MAX_YEAR; y++) {
    const months = BS_MONTH_DAYS[y];
    for (let m = 0; m < 12; m++) {
      const daysInMonth = months[m];
      if (remainingDays < daysInMonth) {
        return { year: y, month: m + 1, day: remainingDays + 1 };
      }
      remainingDays -= daysInMonth;
    }
  }

  return { year: BS_MAX_YEAR, month: 12, day: 30 };
}

export function getCurrentBsDate(): BsDate {
  return adToBs(new Date());
}

export function formatBsPeriodCode(year: number, month: number): string {
  return `${year}${String(month).padStart(2, '0')}`;
}

export function getAdStartEndForBsMonth(periodCode: string): {
  startDate: string;
  endDate: string;
} {
  const year = Number(periodCode.slice(0, 4));
  const month = Number(periodCode.slice(4, 6));
  const lastDay = getDaysInBsMonth(year, month);
  return {
    startDate: bsToAd(year, month, 1),
    endDate: bsToAd(year, month, lastDay),
  };
}

/**
 * Generates BS month options for a given BS year.
 * Unlike the legacy app (which excluded the current month), this explicitly
 * includes the current BS month so users can verify in-progress monthly data.
 */
export function getBsPeriodOptionsForYear(
  year: number,
  currentBs: BsDate = getCurrentBsDate()
): BsPeriodOption[] {
  const clampedYear = Math.min(Math.max(year, BS_MIN_YEAR), currentBs.year);
  const maxMonth = clampedYear === currentBs.year ? currentBs.month : 12;
  const options: BsPeriodOption[] = [];

  for (let m = maxMonth; m >= 1; m--) {
    const value = formatBsPeriodCode(clampedYear, m);
    const { startDate, endDate } = getAdStartEndForBsMonth(value);
    const isCurrent = clampedYear === currentBs.year && m === currentBs.month;
    options.push({
      value,
      year: clampedYear,
      month: m,
      monthName: BS_MONTH_NAMES[m - 1],
      label: `${BS_MONTH_NAMES[m - 1]} ${clampedYear}`,
      isCurrent,
      adStartDate: startDate,
      adEndDate: endDate,
    });
  }

  return options;
}
