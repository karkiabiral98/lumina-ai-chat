// Thin wrapper around the nepali-date-converter package.
// Uses Asia/Kathmandu timezone for "today" — the package uses the
// Nepal Sambat / Bikram Sambat calendar (B.S.).

const NepaliDate = require('nepali-date-converter');

// Month names for Nepali (BS) calendar — 0-indexed (0=Baisakh ... 11=Chaitra)
const NEPALI_MONTHS = [
  'Baisakh',
  'Jestha',
  'Asar',
  'Shrawan',
  'Bhadra',
  'Aswin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra'
];

// Day names in English
const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
];

// Get the current date as seen in Asia/Kathmandu (year, month, day numbers).
function kathmanduDateParts() {
  const parts = new Date()
    .toLocaleString('en-US', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    .split('/');
  return {
    year: Number(parts[2]),
    month: Number(parts[0]),
    day: Number(parts[1]),
  };
}

/**
 * Get today's date in Asia/Kathmandu timezone, formatted as BS date.
 * Returns { year, monthName, day, weekday }.
 */
function getTodayBs() {
  const { year, month, day } = kathmanduDateParts();
  const bs = new NepaliDate(new Date(year, month - 1, day)).getBS();

  return {
    year: bs.year,
    monthName: NEPALI_MONTHS[bs.month] || '',
    day: bs.date,
    weekday: DAY_NAMES[bs.day]
  };
}

/**
 * Format a BS date string: "Year MonthName Day, Weekday"
 * e.g. "2082 Asar 17, Tuesday"
 */
function formatTodayBs() {
  const { year, monthName, day, weekday } = getTodayBs();
  return `${year} ${monthName} ${day}, ${weekday}`;
}

module.exports = {
  getTodayBs,
  formatTodayBs,
  NepaliDate,
  NEPALI_MONTHS,
  DAY_NAMES,
  kathmanduDateParts,
};
