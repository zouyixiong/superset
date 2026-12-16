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
import { Provider } from 'react-redux';
import { NO_TIME_RANGE } from '@superset-ui/core';
import configureStore from 'redux-mock-store';
import { act, fireEvent, render, screen } from 'spec/helpers/testing-library';
import DateRangeFilterLabel from '../DateRangeFilterLabel';
import { serializeRelativeTimeRangePreset } from '../relativeTimeRange';

const mockStore = configureStore([]);

const renderComponent = (
  props: Partial<ComponentProps<typeof DateRangeFilterLabel>> = {},
) =>
  render(
    <Provider store={mockStore({})}>
      <DateRangeFilterLabel name="time_range" onChange={jest.fn()} {...props} />
    </Provider>,
  );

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

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 15, 10, 30, 0));
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('stores a relative preset when editing a native filter default value', () => {
  const onChange = jest.fn();

  renderComponent({
    value: serializeRelativeTimeRangePreset('today'),
    preserveRelativePresets: true,
    onChange,
  });

  expect(screen.getByText('Today')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Today'));
  fireEvent.click(screen.getByText('Yesterday'));

  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(onChange).toHaveBeenCalledWith(
    serializeRelativeTimeRangePreset('yesterday'),
  );
});

test('resolves a preset to a fixed range in dashboard runtime', () => {
  const onChange = jest.fn();

  renderComponent({
    value: '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
    onChange,
  });

  expect(screen.getByText('2026-12-14 ~ 2026-12-14')).toBeInTheDocument();
  fireEvent.click(screen.getByText('2026-12-14 ~ 2026-12-14'));
  fireEvent.click(screen.getByText('Yesterday'));

  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(onChange).toHaveBeenCalledWith(
    '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
  );
});

test('rejects presets exceeding the maximum time range', () => {
  const onChange = jest.fn();

  renderComponent({
    value: '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
    maxTimeRangeDays: 5,
    onChange,
  });

  fireEvent.click(screen.getByText('2026-12-14 ~ 2026-12-14'));
  fireEvent.click(screen.getByText('Last 7 Days'));

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Time range cannot exceed 5 days',
  );
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText('Today'));

  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(onChange).toHaveBeenCalledWith(
    '2026-12-15 00:00:00.000000 : 2026-12-15 23:59:59.999999',
  );
});

test('updates the displayed range when the controlled value changes', () => {
  const store = mockStore({});
  const renderWithValue = (value: string) => (
    <Provider store={store}>
      <DateRangeFilterLabel
        name="time_range"
        value={value}
        onChange={jest.fn()}
      />
    </Provider>
  );
  const { rerender } = render(
    renderWithValue('2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999'),
  );

  expect(screen.getByText('2026-12-14 ~ 2026-12-14')).toBeInTheDocument();

  rerender(
    renderWithValue('2026-12-15 00:00:00.000000 : 2026-12-15 23:59:59.999999'),
  );

  expect(screen.getByText('2026-12-15 ~ 2026-12-15')).toBeInTheDocument();
});

test('clears the displayed range when the controlled value is cleared', () => {
  const store = mockStore({});
  const renderWithValue = (value?: string) => (
    <Provider store={store}>
      <DateRangeFilterLabel
        name="time_range"
        value={value}
        onChange={jest.fn()}
      />
    </Provider>
  );
  const { rerender } = render(
    renderWithValue('2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999'),
  );

  expect(screen.getByText('2026-12-14 ~ 2026-12-14')).toBeInTheDocument();

  rerender(renderWithValue(NO_TIME_RANGE));

  expect(screen.getByText('Select date range')).toBeInTheDocument();
  expect(screen.queryByText('2026-12-14 ~ 2026-12-14')).not.toBeInTheDocument();

  rerender(
    renderWithValue('2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999'),
  );
  rerender(renderWithValue(undefined));

  expect(screen.getByText('Select date range')).toBeInTheDocument();
});

test('does not emit onChange when initializing with an existing range', () => {
  const onChange = jest.fn();

  renderComponent({
    value: '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999',
    onChange,
  });

  act(() => {
    jest.advanceTimersByTime(1000);
  });

  expect(onChange).not.toHaveBeenCalled();
});
