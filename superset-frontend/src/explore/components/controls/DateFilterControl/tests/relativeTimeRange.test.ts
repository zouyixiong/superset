/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import dayjs from 'dayjs';
import {
  formatTimeRange,
  getRelativeTimeRangePreset,
  getTimeRangeSpanDays,
  getTimeRangePresetByKey,
  isTimeRangeWithinMaxDays,
  resolveRelativeTimeRangeValue,
  resolveTimeRangePresetKey,
  serializeRelativeTimeRangePreset,
  TimeRange,
} from '../relativeTimeRange';

const referenceDate = dayjs('2026-12-15T10:30:00');

test.each([
  ['today', '2026-12-15 00:00:00.000000 : 2026-12-15 23:59:59.999999'],
  ['yesterday', '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999'],
  [
    'dayBeforeYesterday',
    '2026-12-13 00:00:00.000000 : 2026-12-13 23:59:59.999999',
  ],
  ['last7Days', '2026-12-09 00:00:00.000000 : 2026-12-15 23:59:59.999999'],
  ['thisWeek', '2026-12-14 00:00:00.000000 : 2026-12-15 23:59:59.999999'],
  ['lastWeek', '2026-12-07 00:00:00.000000 : 2026-12-13 23:59:59.999999'],
  ['thisMonth', '2026-12-01 00:00:00.000000 : 2026-12-15 23:59:59.999999'],
  ['lastMonth', '2026-11-01 00:00:00.000000 : 2026-11-30 23:59:59.999999'],
  ['thisQuarter', '2026-10-01 00:00:00.000000 : 2026-12-15 23:59:59.999999'],
  ['lastQuarter', '2026-07-01 00:00:00.000000 : 2026-09-30 23:59:59.999999'],
])('resolves %s relative range', (key, expected) => {
  const preset = getTimeRangePresetByKey(key);

  expect(preset).toBeDefined();
  expect(formatTimeRange(preset!.resolve(referenceDate))).toBe(expected);
});

test('weeks start on Monday when the reference date is Sunday', () => {
  const sunday = dayjs('2026-12-20T10:30:00');

  expect(
    formatTimeRange(getTimeRangePresetByKey('thisWeek')!.resolve(sunday)),
  ).toBe('2026-12-14 00:00:00.000000 : 2026-12-20 23:59:59.999999');
  expect(
    formatTimeRange(getTimeRangePresetByKey('lastWeek')!.resolve(sunday)),
  ).toBe('2026-12-07 00:00:00.000000 : 2026-12-13 23:59:59.999999');
});

test('serializes and resolves relative preset values', () => {
  const serialized = serializeRelativeTimeRangePreset('yesterday');

  expect(serialized).toBe('relative:yesterday');
  expect(getRelativeTimeRangePreset(serialized)?.key).toBe('yesterday');
  expect(resolveRelativeTimeRangeValue(serialized, referenceDate)).toBe(
    '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
  );
});

test('resolves URL time range preset keys case-insensitively', () => {
  expect(resolveTimeRangePresetKey('Yesterday', referenceDate)).toBe(
    '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
  );
  expect(resolveTimeRangePresetKey('unknown', referenceDate)).toBeNull();
});

test('does not treat fixed time ranges as relative presets', () => {
  expect(getRelativeTimeRangePreset('2026-12-14 : 2026-12-15')).toBeUndefined();
  expect(
    resolveRelativeTimeRangeValue('2026-12-14 : 2026-12-15', referenceDate),
  ).toBeNull();
});

test('validates inclusive calendar day spans against the maximum', () => {
  const thirtyDayRange = [
    dayjs('2026-12-01'),
    dayjs('2026-12-30').endOf('day'),
  ] as TimeRange;
  const thirtyOneDayRange = [
    dayjs('2026-12-01'),
    dayjs('2026-12-31').endOf('day'),
  ] as TimeRange;

  expect(getTimeRangeSpanDays(thirtyDayRange)).toBe(30);
  expect(isTimeRangeWithinMaxDays(thirtyDayRange, 30)).toBe(true);
  expect(isTimeRangeWithinMaxDays(thirtyOneDayRange, 30)).toBe(false);
  expect(isTimeRangeWithinMaxDays(thirtyDayRange)).toBe(true);
  expect(isTimeRangeWithinMaxDays(thirtyDayRange, null)).toBe(true);
});
