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
import { ComponentProps } from 'react';
import { AppSection } from '@superset-ui/core';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from 'spec/helpers/testing-library';
import TimeFilterPlugin from './TimeFilterPlugin';

type TimeFilterPluginProps = ComponentProps<typeof TimeFilterPlugin>;

const createProps = (
  filterValue: string,
  setDataMask = jest.fn(),
): TimeFilterPluginProps =>
  ({
    width: 200,
    height: 32,
    data: [],
    behaviors: [],
    formData: {
      inView: true,
      nativeFilterId: 'time-filter',
    },
    filterState: {
      value: filterValue,
    },
    inputRef: { current: null },
    setDataMask,
    setHoveredFilter: jest.fn(),
    unsetHoveredFilter: jest.fn(),
    setFocusedFilter: jest.fn(),
    unsetFocusedFilter: jest.fn(),
    setFilterActive: jest.fn(),
  }) as unknown as TimeFilterPluginProps;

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

test('does not update data mask when mounting with an existing value', () => {
  const setDataMask = jest.fn();

  render(
    <TimeFilterPlugin
      {...createProps('2026-12-14 : 2026-12-14', setDataMask)}
    />,
    {
      useRedux: true,
    },
  );

  expect(setDataMask).not.toHaveBeenCalled();
});

test('updates data mask when the filter value changes externally', () => {
  const setDataMask = jest.fn();
  const { rerender } = render(
    <TimeFilterPlugin
      {...createProps('2026-12-14 : 2026-12-14', setDataMask)}
    />,
    { useRedux: true },
  );

  rerender(
    <TimeFilterPlugin
      {...createProps('2026-12-15 : 2026-12-15', setDataMask)}
    />,
  );

  expect(setDataMask).toHaveBeenCalledWith({
    extraFormData: {
      time_range: '2026-12-15 : 2026-12-15',
    },
    filterState: {
      value: '2026-12-15 : 2026-12-15',
    },
  });
});

test('stores a relative preset when the filter is edited in config mode', async () => {
  const setDataMask = jest.fn();
  const props = createProps('relative:today', setDataMask);

  render(
    <TimeFilterPlugin
      {...props}
      formData={{
        ...props.formData,
        maxTimeRangeDays: 1,
      }}
      appSection={AppSection.FilterConfigModal}
    />,
    { useRedux: true },
  );

  fireEvent.click(screen.getByText('Today'));
  fireEvent.click(screen.getByText('Last 7 Days'));

  await waitFor(() => {
    expect(setDataMask).toHaveBeenCalledWith({
      extraFormData: {
        time_range: 'relative:last7Days',
      },
      filterState: {
        value: 'relative:last7Days',
      },
    });
  });
});

test('rejects presets exceeding maxTimeRangeDays in dashboard mode', () => {
  const setDataMask = jest.fn();
  const props = createProps('2026-12-14 : 2026-12-14', setDataMask);

  render(
    <TimeFilterPlugin
      {...props}
      formData={{
        ...props.formData,
        maxTimeRangeDays: 5,
      }}
    />,
    { useRedux: true },
  );

  fireEvent.click(screen.getByText('2026-12-14 ~ 2026-12-14'));
  fireEvent.click(screen.getByText('Last 7 Days'));

  expect(setDataMask).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Time range cannot exceed 5 days',
  );
});
