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
import { useEffect, useRef, useState } from 'react';
import { NO_TIME_RANGE, fetchTimeRange } from '@superset-ui/core';
import { css, styled } from '@apache-superset/core/theme';
import { Constants } from '@superset-ui/core/components';
import ControlHeader from 'src/explore/components/ControlHeader';
import { useDebouncedEffect } from 'src/explore/exploreUtils';
import { noOp } from 'src/utils/common';
import DateRangePicker, { tDateRange } from './DateRangePicker';
import {
  formatTimeRange,
  getRelativeTimeRangePreset,
  serializeRelativeTimeRangePreset,
  TimeRangePreset,
} from './relativeTimeRange';

import { DateFilterControlProps } from './types';
import { useDefaultTimeFilter } from './utils';
import dayjs from 'dayjs';

const ContentStyleWrapper = styled.div`
  ${({ theme }) => css`
    border: 1px solid ${theme.colorBorder};
    border-radius: 6px;
    line-height: 32px;
    height: 32px;
    padding: 0 8px;
  `}
`;

const getDefaultDateRange = (): tDateRange => {
  const yesterday = dayjs().subtract(1, 'day');
  return [yesterday.startOf('day'), yesterday.endOf('day')];
};

const parseTimeRangeValue = (
  timeRangeValue: string | undefined,
): tDateRange | null => {
  if (!timeRangeValue || timeRangeValue === NO_TIME_RANGE) {
    return null;
  }

  const preset = getRelativeTimeRangePreset(timeRangeValue);
  if (preset) {
    return preset.resolve(dayjs());
  }

  if (timeRangeValue.includes(' : ')) {
    const [start, end] = timeRangeValue.split(' : ');
    const startDate = dayjs(start);
    const endDate = dayjs(end);

    if (startDate.isValid() && endDate.isValid()) {
      return [startDate, endDate];
    }
  }

  return null;
};

export default function DateFilterLabel(props: DateFilterControlProps) {
  const {
    onChange,
    onClosePopover = noOp,
    preserveRelativePresets = false,
    maxTimeRangeDays,
  } = props;
  const defaultTimeFilter = useDefaultTimeFilter();

  const value = props.value ?? defaultTimeFilter;
  const relativePreset = getRelativeTimeRangePreset(value);

  const [timeRangeValue, setTimeRangeValue] = useState<tDateRange | null>(
    () => parseTimeRangeValue(value) ?? getDefaultDateRange(),
  );
  const previousValueRef = useRef(value);

  useEffect(() => {
    const parsedValue = parseTimeRangeValue(value);
    if (parsedValue) {
      setTimeRangeValue(parsedValue);
    } else if (
      previousValueRef.current !== value &&
      previousValueRef.current &&
      previousValueRef.current !== NO_TIME_RANGE
    ) {
      setTimeRangeValue(null);
    }
    previousValueRef.current = value;
  }, [value]);

  useDebouncedEffect(
    () => {
      if (timeRangeValue) {
        const [start, end] = timeRangeValue;
        const newTimeRange = `${start.format('YYYY-MM-DD')} : ${end.format('YYYY-MM-DD')}`;

        fetchTimeRange(newTimeRange);
      }
    },
    Constants.SLOW_DEBOUNCE,
    [timeRangeValue],
  );

  const handleDateRangeChange = (dates: tDateRange | null) => {
    setTimeRangeValue(dates);
    setTimeout(() => {
      if (dates) {
        onChange(formatTimeRange(dates));
      } else {
        onChange(NO_TIME_RANGE);
      }
      onClosePopover();
    }, 0);
  };

  const handlePresetSelect = (preset: TimeRangePreset) => {
    const resolvedPreset = preset.resolve(dayjs());
    setTimeRangeValue(resolvedPreset);
    setTimeout(() => {
      onChange(
        preserveRelativePresets
          ? serializeRelativeTimeRangePreset(preset.key)
          : formatTimeRange(resolvedPreset),
      );
      onClosePopover();
    }, 0);
  };

  return (
    <>
      <ControlHeader {...props} />
      <ContentStyleWrapper>
        <DateRangePicker
          value={timeRangeValue}
          presetLabel={
            preserveRelativePresets ? (relativePreset?.label ?? null) : null
          }
          maxTimeRangeDays={maxTimeRangeDays}
          onChange={handleDateRangeChange}
          onPresetSelect={handlePresetSelect}
        />
      </ContentStyleWrapper>
    </>
  );
}
