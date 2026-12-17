// ============================================================================
// Values in the document's language.
//
// One place answers "how is this number written here": the decimal and grouping
// separators come from `Intl`, never from a hand-written table, so every
// language the platform knows is covered. The date is a serial number with
// LibreOffice's own epoch (1899-12-30, the day zero EdenText uses too); the
// language decides how it looks, never what it is.
//
// The language in force is set once at start from the preference (resolved
// "system" included) and again whenever the preference changes. Nothing here
// reads the document: the caller that knows the cell and the document passes the
// tag down, so this module stays usable from the editor without preferences.
// ============================================================================

/**
 * The language a value is written in, right now: a resolved BCP-47 tag such as
 * `it` or `en-GB`, never the word `system`.
 */
let language = "en";

/** Resolve the stored intention: `system` reads the machine at every start. */
export function resolveLanguage(preference: string | null | undefined): string {
  const wanted = (preference ?? "").trim();
  if (!wanted || wanted === "system") {
    const system = typeof navigator !== "undefined" ? navigator.language : "";
    return system || "en";
  }
  return wanted;
}

/** Set the language values are written in; called at start and on a change. */
export function setValuesLanguage(tag: string): void {
  language = resolveLanguage(tag);
}

/** The language values are written in. */
export function valuesLanguage(): string {
  return language;
}

/** The locale a value is written in: the caller's tag, or English when empty. */
function valueLocale(lang: string): string {
  return lang || "en";
}

/** Digit text with a single decimal point: grouping removed, decimal normalized. */
function normalizeNumberText(body: string): string {
  const hasDot = body.includes(".");
  const hasComma = body.includes(",");
  if (hasDot && hasComma) {
    const decimal = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ",";
    const group = decimal === "." ? "," : ".";
    return body.split(group).join("").replace(decimal, ".");
  }
  if (hasComma) {
    return /^[-+]?\d{1,3}(?:,\d{3})+$/.test(body) ? body.split(",").join("") : body.replace(",", ".");
  }
  if (hasDot) {
    return /^[-+]?\d{1,3}(?:\.\d{3}){2,}$/.test(body) ? body.split(".").join("") : body;
  }
  return body;
}

/**
 * A cell's text as a number, or null when it is text. The reading does not
 * depend on the language in force: a number typed in another convention is still
 * a number (LibreOffice behaves the same way), so `3,5` and `3.5` both read.
 * Spaces (including the no-break and narrow ones) and the grouping separator are
 * noise; beyond one sign and one decimal separator it is text.
 */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[-+]?[\p{Sc}\d.,\s]*(?:%|\p{Sc})?$/u.test(trimmed) || !/\d/.test(trimmed)) return null;
  const percent = trimmed.includes("%");
  const body = normalizeNumberText(trimmed.replace(/[\s%\p{Sc}]/gu, ""));
  const value = Number(body);
  if (!Number.isFinite(value)) return null;
  return percent ? value / 100 : value;
}

/** The editor's own rendering: no grouping, the language's decimals and digits. */
export function formatGeneral(value: number, lang: string): string {
  const rounded = Math.round(value * 1e10) / 1e10;
  return new Intl.NumberFormat(valueLocale(lang), {
    useGrouping: false,
    maximumFractionDigits: 10,
  }).format(rounded);
}

/** A number with a fixed number of decimals, and grouping if asked. */
export function formatDecimal(
  value: number,
  decimals: number,
  grouping: boolean,
  lang: string,
): string {
  return new Intl.NumberFormat(valueLocale(lang), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: grouping,
  }).format(value);
}

// The currency a language spends. `Intl` formats a currency but does not say
// which one a language uses; the region of the locale picks it, with the
// everyday currency of the places that speak it.
const CURRENCY_BY_REGION: Record<string, string> = {
  US: "USD", GB: "GBP", CH: "CHF", RU: "RUB", UA: "UAH", BY: "BYN",
  CN: "CNY", TW: "TWD", HK: "HKD", MO: "MOP", SG: "SGD", JP: "JPY", KR: "KRW",
  IN: "INR", ID: "IDR", MY: "MYR", TH: "THB", VN: "VND", PH: "PHP",
  AU: "AUD", NZ: "NZD", CA: "CAD", MX: "MXN", BR: "BRL", AR: "ARS",
  CL: "CLP", CO: "COP", PE: "PEN", TR: "TRY", IL: "ILS", SA: "SAR",
  AE: "AED", EG: "EGP", ZA: "ZAR", PL: "PLN", SE: "SEK", NO: "NOK",
  DK: "DKK", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN",
  // The euro area, including the languages that are spoken in it.
  DE: "EUR", AT: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", PT: "EUR",
  NL: "EUR", BE: "EUR", IE: "EUR", FI: "EUR", GR: "EUR", SK: "EUR",
  SI: "EUR", EE: "EUR", LV: "EUR", LT: "EUR", LU: "EUR", MT: "EUR", CY: "EUR",
};

export function localeCurrency(lang: string): string {
  try {
    const region = new Intl.Locale(valueLocale(lang)).maximize().region ?? "US";
    return CURRENCY_BY_REGION[region] ?? "USD";
  } catch {
    return "USD";
  }
}

/** A value written with the language's currency symbol and its position. */
export function formatCurrency(value: number, lang: string): string {
  return new Intl.NumberFormat(valueLocale(lang), {
    style: "currency",
    currency: localeCurrency(lang),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  }).format(value);
}

/** A percentage: the number already multiplied by a hundred, plus the sign. */
export function formatPercent(value: number, lang: string, decimals = 2, grouping = true): string {
  return `${formatDecimal(value * 100, decimals, grouping, lang)}%`;
}

// LibreOffice's day zero, the same epoch EdenText uses (probed: serial 45000 is
// 15 March 2023). A value outside the calendar stays a number.
const DATE_EPOCH = Date.UTC(1899, 11, 30);

export function serialToDate(serial: number): Date | null {
  const date = new Date(DATE_EPOCH + Math.round(serial) * 86400000);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The language's short date format, read in UTC so a serial is a day. */
function shortDateFormat(lang: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(valueLocale(lang), { dateStyle: "short", timeZone: "UTC" });
}

/** A serial number as the language's short date; null when it is no date. */
export function formatDateSerial(serial: number, lang: string): string | null {
  const date = serialToDate(serial);
  if (!date) return null;
  return shortDateFormat(lang).format(date);
}

/**
 * The order of day, month and year in the language's short date, read from
 * Intl on a reference day whose day and month are distinct (22 and 11).
 */
function dateFieldOrder(lang: string): string[] {
  const reference = new Date(Date.UTC(2003, 10, 22)); // 22 and 11 are distinct
  return shortDateFormat(lang)
    .formatToParts(reference)
    .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
    .map((part) => part.type);
}

/** A calendar date as a serial number, or null when the date does not exist. */
function serialFromDate(year: number, month: number, day: number): number | null {
  if (year < 100) year += year < 70 ? 2000 : 1900;
  if (!(day >= 1 && day <= 31) || !(month >= 1 && month <= 12)) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return (date.getTime() - DATE_EPOCH) / 86400000;
}

/**
 * A date typed by hand, read in the language in force and returned as a serial,
 * so the cell can keep the number and not the words. The order of the three
 * numbers comes from `Intl` (day-first, month-first, year-first), not from a
 * table; a text that is not a date in that language stays text (`null`).
 */
export function parseDateSerial(text: string, lang: string): number | null {
  const numbers = text.trim().match(/\d+/g);
  if (!numbers || numbers.length !== 3) return null;
  const order = dateFieldOrder(lang);
  if (order.length !== 3) return null;
  const values: Record<string, number> = {};
  order.forEach((kind, index) => {
    values[kind] = Number(numbers[index]);
  });
  return serialFromDate(values.year, values.month, values.day);
}
