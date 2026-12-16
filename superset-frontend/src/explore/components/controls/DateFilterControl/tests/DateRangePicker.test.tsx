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
import { fireEvent, render, screen } from 'spec/helpers/testing-library';
import DateRangePicker from '../DateRangePicker';

jest.mock('@superset-ui/core/components/DatePicker', () => {
  const mockDayjs = jest.requireActual('dayjs');

  return {
    RangePicker: ({
      onChange,
    }: {
      onChange: (
        dates:
          | [ReturnType<typeof mockDayjs>, ReturnType<typeof mockDayjs>]
          | null,
      ) => void;
    }) => (
      <>
        <button
          type="button"
          onClick={() =>
            onChange([mockDayjs('2026-12-01'), mockDayjs('2026-12-05')])
          }
        >
          Valid range
        </button>
        <button
          type="button"
          onClick={() =>
            onChange([mockDayjs('2026-12-01'), mockDayjs('2026-12-10')])
          }
        >
          Invalid range
        </button>
      </>
    ),
  };
});

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation(query => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
});

test('rejects custom ranges exceeding maxTimeRangeDays', () => {
  const onChange = jest.fn();

  render(
    <DateRangePicker
      value={[
        dayjs('2026-12-01').startOf('day'),
        dayjs('2026-12-01').endOf('day'),
      ]}
      maxTimeRangeDays={5}
      onChange={onChange}
    />,
  );

  fireEvent.click(screen.getByText('2026-12-01 ~ 2026-12-01'));
  fireEvent.click(screen.getByText('Invalid range'));

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Time range cannot exceed 5 days',
  );
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText('Valid range'));

  const appliedRange = onChange.mock.calls[0][0];
  expect(appliedRange[0].format('YYYY-MM-DD')).toBe('2026-12-01');
  expect(appliedRange[1].format('YYYY-MM-DD')).toBe('2026-12-05');
});
