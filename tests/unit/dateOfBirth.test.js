// Unit tests: npm run test:unit
// The date of birth a player enters on the age step (backend ADR 0001), checked before it's sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateOfBirthFrom } from '../../src/utils/dateOfBirth.js';

const TODAY = new Date('2026-12-05T10:00:00Z');
const dob = (day, month, year) => dateOfBirthFrom({ day, month, year }, TODAY);

test('a real date is given as YYYY-MM-DD', () => {
  assert.equal(dob('5', '3', '1990'), '1990-03-05');
  assert.equal(dob('29', '2', '2000'), '2000-02-29');
});

test("a date that doesn't exist is refused", () => {
  assert.equal(dob('31', '2', '1990'), null);
  assert.equal(dob('29', '2', '2001'), null);
  assert.equal(dob('0', '1', '1990'), null);
});

test('a date in the future, or more than 120 years ago, is refused', () => {
  assert.equal(dob('6', '12', '2026'), null);
  assert.equal(dob('1', '1', '1890'), null);
  assert.equal(dob('5', '12', '2026'), '2026-12-05'); // today is a real date; the API judges the age
});

test('a missing part, or a year not given in full, is refused', () => {
  assert.equal(dob('', '3', '1990'), null);
  assert.equal(dob('5', '', '1990'), null);
  assert.equal(dob('5', '3', '90'), null);
});
