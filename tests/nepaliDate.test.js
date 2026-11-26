'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const NepaliDate = require('nepali-date-converter');

describe('Nepali Date Wrapper', () => {
  let getTodayBs, formatTodayBs, formatTodayBsDevanagari, toDevanagari, DAY_NAMES_BS;

  before(async () => {
    const mod = require('../src/utils/nepaliDate.js');
    getTodayBs = mod.getTodayBs;
    formatTodayBs = mod.formatTodayBs;
    formatTodayBsDevanagari = mod.formatTodayBsDevanagari;
    toDevanagari = mod.toDevanagari;
    DAY_NAMES_BS = mod.DAY_NAMES_BS;
  });

  it('getTodayBs returns correct shape', () => {
    const result = getTodayBs();
    assert.ok(result.hasOwnProperty('year'), 'has year');
    assert.ok(result.hasOwnProperty('monthName'), 'has monthName');
    assert.ok(result.hasOwnProperty('day'), 'has day');
    assert.ok(result.hasOwnProperty('weekday'), 'has weekday');
    assert.ok(result.hasOwnProperty('yearDev'), 'has yearDev');
    assert.ok(result.hasOwnProperty('monthDev'), 'has monthDev');
    assert.ok(result.hasOwnProperty('dayDev'), 'has dayDev');
    assert.ok(result.hasOwnProperty('weekdayDev'), 'has weekdayDev');
    assert.ok(typeof result.year === 'number', 'year is number');
    assert.ok(typeof result.monthName === 'string' && result.monthName.length > 0, 'monthName is non-empty string');
    assert.ok(typeof result.day === 'number', 'day is number');
    assert.ok(typeof result.weekday === 'string' && result.weekday.length > 0, 'weekday is non-empty string');
  });

  it('2026-04-14 is 2083 Baisakh 1', () => {
    const d = new NepaliDate(new Date(2026, 3, 14));
    const bs = d.getBS();
    assert.equal(bs.year, 2083);
    assert.equal(bs.month, 0);
    assert.equal(bs.date, 1);
  });

  it('2026-04-13 is 2082 Chaitra 30 (year boundary)', () => {
    const d = new NepaliDate(new Date(2026, 3, 13));
    const bs = d.getBS();
    assert.equal(bs.year, 2082);
    assert.equal(bs.month, 11);
    assert.equal(bs.date, 30);
  });

  it('2026-11-24 is 2083 Mangsir 8 (month index 7)', () => {
    const d = new NepaliDate(new Date(2026, 10, 24));
    const bs = d.getBS();
    assert.equal(bs.year, 2083);
    assert.equal(bs.month, 7);
    assert.equal(bs.date, 8);
  });

  it('toDevanagari converts digits correctly', () => {
    assert.equal(toDevanagari(2083), '२०८३');
    assert.equal(toDevanagari(8), '८');
    assert.equal(toDevanagari(0), '०');
  });

  it('formatTodayBsDevanagari returns valid Nepali string', () => {
    const devStr = formatTodayBsDevanagari();
    assert.ok(typeof devStr === 'string' && devStr.length > 0, 'Devanagari string is non-empty');
    // Should contain Devanagari numerals
    assert.match(devStr, /[०-९]/);
  });
});