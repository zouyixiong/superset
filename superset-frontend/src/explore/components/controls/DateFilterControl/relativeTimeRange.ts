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
import { t } from '@apache-superset/core/translation';
import type { DataMask, ExtraFormData } from '@superset-ui/core';
import dayjs, { type Dayjs } from 'dayjs';

export type TimeRange = [Dayjs, Dayjs];

export type TimeRangePresetKey =
  | 'today'
  | 'yesterday'
  | 'dayBeforeYesterday'
  | 'last7Days'
  | 'thisWeek'
  | 'lastWeek'
  | 'thisMonth'
  | 'lastMonth'
  | 'thisQuarter'
  | 'lastQuarter';

export type TimeRangePreset = {
  key: TimeRangePresetKey;
  label: string;
  resolve: (referenceDate?: Dayjs) => TimeRange;
};

type TimeRangePresetDefinition = {
  getLabel: () => string;
  resolve: (referenceDate: Dayjs) => TimeRange;
};

export const RELATIVE_TIME_RANGE_PREFIX = 'relative:';

const startOfMondayWeek = (referenceDate: Dayjs): Dayjs => {
  const daysSinceMonday = (referenceDate.day() + 6) % 7;
  return referenceDate.subtract(daysSinceMonday, 'day').startOf('day');
};

const startOfQuarter = (referenceDate: Dayjs): Dayjs =>
  referenceDate
    .month(Math.floor(referenceDate.month() / 3) * 3)
    .startOf('month');

const PRESET_ORDER: TimeRangePresetKey[] = [
  'today',
  'yesterday',
  'dayBeforeYesterday',
  'last7Days',
  'thisWeek',
  'lastWeek',
  'thisMonth',
  'lastMonth',
  'thisQuarter',
  'lastQuarter',
];

const PRESET_DEFINITIONS: Record<
  TimeRangePresetKey,
  TimeRangePresetDefinition
> = {
  today: {
    getLabel: () => t('Today'),
    resolve: referenceDate => [
      referenceDate.startOf('day'),
      referenceDate.endOf('day'),
    ],
  },
  yesterday: {
    getLabel: () => t('Yesterday'),
    resolve: referenceDate => {
      const targetDate = referenceDate.subtract(1, 'day');
      return [targetDate.startOf('day'), targetDate.endOf('day')];
    },
  },
  dayBeforeYesterday: {
    getLabel: () => t('Day before Yesterday'),
    resolve: referenceDate => {
      const targetDate = referenceDate.subtract(2, 'day');
      return [targetDate.startOf('day'), targetDate.endOf('day')];
    },
  },
  last7Days: {
    getLabel: () => t('Last 7 Days'),
    resolve: referenceDate => [
      referenceDate.subtract(6, 'day').startOf('day'),
      referenceDate.endOf('day'),
    ],
  },
  thisWeek: {
    getLabel: () => t('This week'),
    resolve: referenceDate => [
      startOfMondayWeek(referenceDate),
      referenceDate.endOf('day'),
    ],
  },
  lastWeek: {
    getLabel: () => t('Last week'),
    resolve: referenceDate => {
      const currentWeekStart = startOfMondayWeek(referenceDate);
      return [
        currentWeekStart.subtract(1, 'week'),
        currentWeekStart.subtract(1, 'day').endOf('day'),
      ];
    },
  },
  thisMonth: {
    getLabel: () => t('This month'),
    resolve: referenceDate => [
      referenceDate.startOf('month'),
      referenceDate.endOf('day'),
    ],
  },
  lastMonth: {
    getLabel: () => t('Last month'),
    resolve: referenceDate => {
      const currentMonthStart = referenceDate.startOf('month');
      return [
        currentMonthStart.subtract(1, 'month'),
        currentMonthStart.subtract(1, 'day').endOf('day'),
      ];
    },
  },
  thisQuarter: {
    getLabel: () => t('This quarter'),
    resolve: referenceDate => [
      startOfQuarter(referenceDate),
      referenceDate.endOf('day'),
    ],
  },
  lastQuarter: {
    getLabel: () => t('Last quarter'),
    resolve: referenceDate => {
      const currentQuarterStart = startOfQuarter(referenceDate);
      return [
        currentQuarterStart.subtract(3, 'month'),
        currentQuarterStart.subtract(1, 'day').endOf('day'),
      ];
    },
  },
};

export function formatTimeRange([start, end]: TimeRange): string {
  return `${start.format('YYYY-MM-DD HH:mm:ss.000000')} : ${end.format(
    'YYYY-MM-DD HH:mm:ss.999999',
  )}`;
}

export function getTimeRangeSpanDays([start, end]: TimeRange): number {
  const startDay = start.startOf('day');
  const endDay = end.startOf('day');
  const startUtc = Date.UTC(startDay.year(), startDay.month(), startDay.date());
  const endUtc = Date.UTC(endDay.year(), endDay.month(), endDay.date());
  return Math.floor((endUtc - startUtc) / (24 * 60 * 60 * 1000)) + 1;
}

export function normalizeMaxTimeRangeDays(
  maxTimeRangeDays?: number | null,
): number | undefined {
  if (
    typeof maxTimeRangeDays !== 'number' ||
    !Number.isFinite(maxTimeRangeDays) ||
    maxTimeRangeDays < 1
  ) {
    return undefined;
  }
  return Math.floor(maxTimeRangeDays);
}

export function isTimeRangeWithinMaxDays(
  range: TimeRange,
  maxTimeRangeDays?: number | null,
): boolean {
  const maxDays = normalizeMaxTimeRangeDays(maxTimeRangeDays);
  if (maxDays === undefined) {
    return true;
  }
  const spanDays = getTimeRangeSpanDays(range);
  return spanDays > 0 && spanDays <= maxDays;
}

export function serializeRelativeTimeRangePreset(
  key: TimeRangePresetKey,
): string {
  return `${RELATIVE_TIME_RANGE_PREFIX}${key}`;
}

export function getTimeRangePresetByKey(
  key: string,
): TimeRangePreset | undefined {
  const normalizedKey = key.trim().toLowerCase();
  const presetKey = PRESET_ORDER.find(
    candidate => candidate.toLowerCase() === normalizedKey,
  );

  if (!presetKey) {
    return undefined;
  }

  const definition = PRESET_DEFINITIONS[presetKey];
  return {
    key: presetKey,
    label: definition.getLabel(),
    resolve: (referenceDate = dayjs()) => definition.resolve(referenceDate),
  };
}

export function getTimeRangePresets(): TimeRangePreset[] {
  return PRESET_ORDER.map(key => {
    const definition = PRESET_DEFINITIONS[key];
    return {
      key,
      label: definition.getLabel(),
      resolve: (referenceDate = dayjs()) => definition.resolve(referenceDate),
    };
  });
}

export function getRelativeTimeRangePreset(
  value: unknown,
): TimeRangePreset | undefined {
  if (
    typeof value !== 'string' ||
    !value.startsWith(RELATIVE_TIME_RANGE_PREFIX)
  ) {
    return undefined;
  }

  return getTimeRangePresetByKey(
    value.slice(RELATIVE_TIME_RANGE_PREFIX.length),
  );
}

export function resolveTimeRangePresetKey(
  key: string,
  referenceDate: Dayjs = dayjs(),
): string | null {
  const preset = getTimeRangePresetByKey(key);
  return preset ? formatTimeRange(preset.resolve(referenceDate)) : null;
}

export function resolveRelativeTimeRangeValue(
  value: unknown,
  referenceDate: Dayjs = dayjs(),
): string | null {
  const preset = getRelativeTimeRangePreset(value);
  return preset ? formatTimeRange(preset.resolve(referenceDate)) : null;
}

export function resolveDataMaskRelativeTimeRange<T extends DataMask>(
  dataMask: T,
  referenceDate: Dayjs = dayjs(),
): T {
  const filterValue = dataMask.filterState?.value;

  if (filterValue !== undefined) {
    const filterPreset = getRelativeTimeRangePreset(filterValue);
    if (filterPreset) {
      const resolved = formatTimeRange(filterPreset.resolve(referenceDate));
      return {
        ...dataMask,
        filterState: {
          ...dataMask.filterState,
          value: resolved,
        },
        extraFormData: {
          ...dataMask.extraFormData,
          time_range: resolved,
        },
      } as T;
    }

    if (getRelativeTimeRangePreset(dataMask.extraFormData?.time_range)) {
      const nextExtraFormData = { ...dataMask.extraFormData };
      if (typeof filterValue === 'string') {
        nextExtraFormData.time_range = filterValue;
      } else {
        delete nextExtraFormData.time_range;
      }
      return {
        ...dataMask,
        extraFormData: nextExtraFormData,
      } as T;
    }

    return dataMask;
  }

  const extraPreset = getRelativeTimeRangePreset(
    dataMask.extraFormData?.time_range,
  );
  if (!extraPreset) {
    return dataMask;
  }

  const resolved = formatTimeRange(extraPreset.resolve(referenceDate));
  return {
    ...dataMask,
    filterState: {
      ...dataMask.filterState,
      value: resolved,
    },
    extraFormData: {
      ...dataMask.extraFormData,
      time_range: resolved,
    },
  } as T;
}

export function resolveExtraFormDataRelativeTimeRange(
  extraFormData: ExtraFormData | undefined,
  referenceDate: Dayjs = dayjs(),
): ExtraFormData | undefined {
  const resolved = resolveRelativeTimeRangeValue(
    extraFormData?.time_range,
    referenceDate,
  );

  return resolved
    ? {
        ...extraFormData,
        time_range: resolved,
      }
    : extraFormData;
}
