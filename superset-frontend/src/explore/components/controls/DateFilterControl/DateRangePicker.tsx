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
import { RangePicker } from '@superset-ui/core/components/DatePicker';
import { t } from '@apache-superset/core/translation';
import { css, styled } from '@apache-superset/core/theme';
import dayjs from 'dayjs';
import { useState, useEffect } from 'react';
import {
  getTimeRangePresets,
  isTimeRangeWithinMaxDays,
  normalizeMaxTimeRangeDays,
  TimeRange,
  TimeRangePreset,
  resolveTimeRangePresetKey,
} from './relativeTimeRange';

const ContentStyleWrapper = styled.div`
  ${({ theme }) => css`
    .pop-div {
      position: relative;
      top: 100%;
      left: 0;
      z-index: 1100;
      // min-width: 300px;
      background-color: ${theme.colorBgBase};
      border-radius: 4px;
      // padding: 8px 12px;
      border-color: ${theme.colorSuccessBorderHover};
    }
    .preset-shortcuts {
      margin-bottom: 12px;
    }
    .preset-shortcut {
      padding: 2px 10px;
      cursor: pointer;
      border-radius: 2px;
      // margin: 4px 0;
      background-color: ${theme.colorBgBase};
      border: 1px solid transparent;

      :hover {
        border-color: ${theme.colorPrimaryBorderHover};
        border-radius: 4px;
        border-width: 2px;
      }

      &.disabled {
        color: ${theme.colorTextDisabled};
        cursor: not-allowed;
        opacity: 0.65;

        :hover {
          border-color: transparent;
        }
      }
    }
    .custom-picker {
    }
    .time-range-error {
      color: ${theme.colorError};
      font-size: ${theme.fontSizeSM}px;
      margin-top: 8px;
      max-width: 280px;
      white-space: normal;
    }
  `}
`;

export type tDateRange = TimeRange;

type DateRangePickerProps = {
  value?: tDateRange | null;
  presetLabel?: string | null;
  maxTimeRangeDays?: number | null;
  onChange?: (dates: tDateRange | null) => void;
  onPresetSelect?: (preset: TimeRangePreset) => void;
};

export function getTimeRangeByKey(key: string = '') {
  return key ? resolveTimeRangePresetKey(key) : null;
}

export default function DateRangePicker({
  value,
  presetLabel,
  maxTimeRangeDays,
  onChange,
  onPresetSelect,
}: DateRangePickerProps) {
  const [isMobile, setIsMobile] = useState(false);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [tempValue, setTempValue] = useState<tDateRange | undefined>(
    value ? [...value] : undefined,
  );
  const maxDays = normalizeMaxTimeRangeDays(maxTimeRangeDays);

  const getLimitError = (range: tDateRange): string | null => {
    if (maxDays === undefined || isTimeRangeWithinMaxDays(range, maxDays)) {
      return null;
    }
    return t('Time range cannot exceed %(maxDays)s days', {
      maxDays,
    });
  };

  useEffect(() => {
    setTempValue(value ? [...value] : undefined);
    setValidationError(null);
  }, [value, maxTimeRangeDays]);

  // 检测是否为移动端
  useEffect(() => {
    const checkIfMobile = () => {
      const widthMatch = window.matchMedia('(max-width: 768px)').matches;
      const userAgent = navigator.userAgent.toLowerCase();
      const isMobile = /mobile|android|iphone|ipad|phone/i.test(userAgent);
      setIsMobile(widthMatch || isMobile);
    };

    checkIfMobile();
    window.addEventListener('resize', checkIfMobile);

    return () => {
      window.removeEventListener('resize', checkIfMobile);
    };
  }, []);

  const handlePresetSelect = (preset: TimeRangePreset) => {
    const resolvedPreset = preset.resolve(dayjs());
    const limitError = getLimitError(resolvedPreset);
    if (limitError) {
      setValidationError(limitError);
      return;
    }
    setValidationError(null);
    setTempValue(resolvedPreset);
    if (onPresetSelect) {
      onPresetSelect(preset);
    } else {
      onChange?.(resolvedPreset);
    }
    setShowCustomPicker(false);
  };

  // 处理自定义日期选择
  const handleCustomChange = (dates: tDateRange | null) => {
    if (dates) {
      const normalizedRange: tDateRange = [
        dates[0].startOf('day'),
        dates[1].endOf('day'),
      ];
      const limitError = getLimitError(normalizedRange);
      if (limitError) {
        setValidationError(limitError);
        return;
      }
      setValidationError(null);
      setTempValue(normalizedRange);
      onChange?.(normalizedRange);
    } else {
      setValidationError(null);
      setTempValue(undefined);
      onChange?.(null);
    }
    setShowCustomPicker(false);
  };

  const handleToggle = () => {
    setValidationError(null);
    setShowCustomPicker(!showCustomPicker);
  };

  const displayValue =
    presetLabel ||
    (value
      ? `${value[0].format('YYYY-MM-DD')} ~ ${value[1].format('YYYY-MM-DD')}`
      : t('Select date range'));

  return (
    <ContentStyleWrapper>
      <div
        // direction="vertical"
        // size="middle"
        onClick={handleToggle}
      >
        <span>{displayValue}</span>

        {showCustomPicker && (
          <div className="pop-div">
            <div className="preset-shortcuts">
              {getTimeRangePresets().map(shortcut => {
                const limitError = getLimitError(shortcut.resolve(dayjs()));
                const isDisabled = limitError !== null;
                return (
                  <div
                    className={`preset-shortcut${isDisabled ? ' disabled' : ''}`}
                    key={shortcut.key}
                    aria-disabled={isDisabled}
                    title={limitError ?? undefined}
                    onClick={event => {
                      event.stopPropagation();
                      if (isDisabled) {
                        setValidationError(limitError);
                        return;
                      }
                      handlePresetSelect(shortcut);
                    }}
                  >
                    {shortcut.label}
                  </div>
                );
              })}
            </div>

            {!isMobile && (
              <div className="custom-picker" onClick={e => e.stopPropagation()}>
                <RangePicker
                  allowClear={false}
                  value={tempValue}
                  onChange={handleCustomChange}
                />
              </div>
            )}
            {validationError && (
              <div className="time-range-error" role="alert">
                {validationError}
              </div>
            )}
          </div>
        )}
      </div>
    </ContentStyleWrapper>
  );
}
