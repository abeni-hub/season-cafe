export interface EthiopianDate {
  year: number;
  month: number; // 1..13 (Meskerem..Pagumen)
  day: number; // 1..30 (or 1..5/6 in Pagumen)
  monthNameEn: string;
  monthNameAm: string;
}

export const ETHIOPIAN_MONTHS: { month: number; en: string; am: string }[] = [
  { month: 1, en: 'Meskerem', am: 'መስከረም' },
  { month: 2, en: 'Tikimt', am: 'ጥቅምት' },
  { month: 3, en: 'Hidar', am: 'ኅዳር' },
  { month: 4, en: 'Tahsas', am: 'ታኅሣሥ' },
  { month: 5, en: 'Tir', am: 'ጥር' },
  { month: 6, en: 'Yekatit', am: 'የካቲት' },
  { month: 7, en: 'Megabit', am: 'መጋቢት' },
  { month: 8, en: 'Miyazia', am: 'ሚያዝያ' },
  { month: 9, en: 'Ginbot', am: 'ግንቦት' },
  { month: 10, en: 'Sene', am: 'ሰኔ' },
  { month: 11, en: 'Hamle', am: 'ሐምሌ' },
  { month: 12, en: 'Nehase', am: 'ነሐሴ' },
  { month: 13, en: 'Pagumen', am: 'ጳጉሜን' },
];

const JD_ETHIOPIAN_OFFSET = 1723856;

export function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function jdnToGregorianIso(jdn: number): string {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function toEthiopianDate(dateInput: Date | string = new Date()): EthiopianDate {
  const d =
    typeof dateInput === 'string'
      ? new Date(dateInput.length <= 10 ? `${dateInput}T12:00:00` : dateInput)
      : dateInput;
  const jdn = gregorianToJdn(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const r = (((jdn - JD_ETHIOPIAN_OFFSET) % 1461) + 1461) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - JD_ETHIOPIAN_OFFSET) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.min(13, Math.floor(n / 30) + 1);
  const day = (n % 30) + 1;
  const meta = ETHIOPIAN_MONTHS[month - 1] ?? ETHIOPIAN_MONTHS[0];
  return {
    year,
    month,
    day,
    monthNameEn: meta.en,
    monthNameAm: meta.am,
  };
}

export function ethiopianToGregorianIso(ethYear: number, ethMonth: number, ethDay: number): string {
  const clampedMonth = Math.max(1, Math.min(13, ethMonth));
  const maxDay = clampedMonth === 13 ? (ethYear % 4 === 3 ? 6 : 5) : 30;
  const clampedDay = Math.max(1, Math.min(maxDay, ethDay));
  const jdn =
    JD_ETHIOPIAN_OFFSET +
    365 +
    365 * (ethYear - 1) +
    Math.floor(ethYear / 4) +
    30 * clampedMonth +
    clampedDay -
    31;
  return jdnToGregorianIso(jdn);
}

export type CalendarFormat = 'ethiopian' | 'gregorian';

export function formatEthiopianDate(dateInput: Date | string, lang: 'en' | 'am' = 'en'): string {
  const eth = toEthiopianDate(dateInput);
  return lang === 'am'
    ? `${eth.monthNameAm} ${eth.day}፣ ${eth.year} ዓ.ም`
    : `${eth.monthNameEn} ${eth.day}, ${eth.year} E.C.`;
}

function parseCalendarDate(dateInput: Date | string): Date {
  return typeof dateInput === 'string'
    ? new Date(dateInput.length <= 10 ? `${dateInput}T12:00:00` : dateInput)
    : dateInput;
}

export function formatCalendarDate(
  dateInput: Date | string,
  format: CalendarFormat = 'ethiopian',
  lang: 'en' | 'am' = 'en'
): string {
  const parsed = parseCalendarDate(dateInput);
  if (Number.isNaN(parsed.getTime())) return String(dateInput);
  if (format === 'ethiopian') return formatEthiopianDate(parsed, lang);
  return new Intl.DateTimeFormat(lang === 'am' ? 'am-ET' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function formatShortCalendarDate(
  dateInput: Date | string,
  format: CalendarFormat = 'ethiopian',
  lang: 'en' | 'am' = 'en'
): string {
  const parsed = parseCalendarDate(dateInput);
  if (Number.isNaN(parsed.getTime())) return String(dateInput);
  if (format === 'ethiopian') {
    const eth = toEthiopianDate(parsed);
    const monthLabel = lang === 'am' ? eth.monthNameAm : eth.monthNameEn.slice(0, 3);
    return `${monthLabel} ${eth.day}`;
  }
  return new Intl.DateTimeFormat(lang === 'am' ? 'am-ET' : 'en-US', {
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export interface ComplianceDueInfo {
  nextDueGregorianIso: string;
  nextDueLabelEn: string;
  nextDueLabelAm: string;
  daysUntilDue: number;
  periodKey: string;
}

export function computeReminderDue(params: {
  cadence: 'monthly' | 'quarterly' | 'yearly' | 'once';
  calendarType: 'ethiopian' | 'gregorian';
  dueDay: number;
  dueMonth?: number;
  oneTimeDate?: string;
  completedPeriodKeys?: string[];
  now?: Date;
}): ComplianceDueInfo {
  const now = params.now ?? new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayMs = new Date(`${todayIso}T00:00:00`).getTime();
  const completed = new Set(params.completedPeriodKeys ?? []);

  const diffDays = (targetIso: string) =>
    Math.round((new Date(`${targetIso}T00:00:00`).getTime() - todayMs) / 86_400_000);

  if (params.cadence === 'once') {
    const iso = params.oneTimeDate || todayIso;
    const eth = toEthiopianDate(iso);
    return {
      nextDueGregorianIso: iso,
      nextDueLabelEn:
        params.calendarType === 'ethiopian'
          ? `${eth.monthNameEn} ${eth.day}, ${eth.year} E.C.`
          : iso,
      nextDueLabelAm:
        params.calendarType === 'ethiopian'
          ? `${eth.monthNameAm} ${eth.day}፣ ${eth.year} ዓ.ም`
          : iso,
      daysUntilDue: diffDays(iso),
      periodKey: `once-${iso}`,
    };
  }

  if (params.calendarType === 'ethiopian') {
    const ethNow = toEthiopianDate(now);
    const monthsToCheck: { y: number; m: number }[] = [];
    for (let offset = -1; offset <= 12; offset += 1) {
      let m = ethNow.month + offset;
      let y = ethNow.year;
      while (m <= 0) {
        m += 13;
        y -= 1;
      }
      while (m > 13) {
        m -= 13;
        y += 1;
      }
      if (m === 13 && params.cadence !== 'yearly') {
        // Pagumen has only 5-6 days; skip Pagumen for monthly/quarterly regular deadlines
        continue;
      }
      if (params.cadence === 'quarterly') {
        const anchor = Math.max(1, Math.min(12, params.dueMonth ?? 3));
        if (((m - anchor) % 3 + 3) % 3 !== 0) continue;
      }
      if (params.cadence === 'yearly') {
        const anchor = Math.max(1, Math.min(13, params.dueMonth ?? 1));
        if (m !== anchor) continue;
      }
      monthsToCheck.push({ y, m });
    }

    for (const candidate of monthsToCheck) {
      const periodKey = `eth-${candidate.y}-${String(candidate.m).padStart(2, '0')}`;
      if (completed.has(periodKey)) continue;
      const dueIso = ethiopianToGregorianIso(candidate.y, candidate.m, params.dueDay);
      const ethDue = toEthiopianDate(dueIso);
      const days = diffDays(dueIso);
      // Keep overdue unfiled cycles up to 90 days visible as critical overdue instead of silently skipping at 30 days
      if (days < -90) continue;
      return {
        nextDueGregorianIso: dueIso,
        nextDueLabelEn: `${ethDue.monthNameEn} ${ethDue.day}, ${ethDue.year} E.C.`,
        nextDueLabelAm: `${ethDue.monthNameAm} ${ethDue.day}፣ ${ethDue.year} ዓ.ም`,
        daysUntilDue: days,
        periodKey,
      };
    }

    const fallbackIso = ethiopianToGregorianIso(ethNow.year, ethNow.month, params.dueDay);
    const ethFb = toEthiopianDate(fallbackIso);
    return {
      nextDueGregorianIso: fallbackIso,
      nextDueLabelEn: `${ethFb.monthNameEn} ${ethFb.day}, ${ethFb.year} E.C.`,
      nextDueLabelAm: `${ethFb.monthNameAm} ${ethFb.day}፣ ${ethFb.year} ዓ.ም`,
      daysUntilDue: diffDays(fallbackIso),
      periodKey: `eth-${ethFb.year}-${String(ethFb.month).padStart(2, '0')}`,
    };
  }

  // Gregorian calendar
  const baseY = now.getFullYear();
  const baseM = now.getMonth() + 1;
  for (let offset = -1; offset <= 12; offset += 1) {
    let m = baseM + offset;
    let y = baseY;
    while (m <= 0) {
      m += 12;
      y -= 1;
    }
    while (m > 12) {
      m -= 12;
      y += 1;
    }
    if (params.cadence === 'quarterly') {
      const anchor = Math.max(1, Math.min(12, params.dueMonth ?? 3));
      if (((m - anchor) % 3 + 3) % 3 !== 0) continue;
    }
    if (params.cadence === 'yearly') {
      const anchor = Math.max(1, Math.min(12, params.dueMonth ?? 1));
      if (m !== anchor) continue;
    }
    const maxDay = new Date(y, m, 0).getDate();
    const safeDay = Math.max(1, Math.min(maxDay, params.dueDay));
    const dueIso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    const periodKey = `greg-${y}-${String(m).padStart(2, '0')}`;
    if (completed.has(periodKey)) continue;
    const days = diffDays(dueIso);
    if (days < -90) continue;
    return {
      nextDueGregorianIso: dueIso,
      nextDueLabelEn: dueIso,
      nextDueLabelAm: dueIso,
      daysUntilDue: days,
      periodKey,
    };
  }

  return {
    nextDueGregorianIso: todayIso,
    nextDueLabelEn: todayIso,
    nextDueLabelAm: todayIso,
    daysUntilDue: 0,
    periodKey: `greg-${todayIso.slice(0, 7)}`,
  };
}
