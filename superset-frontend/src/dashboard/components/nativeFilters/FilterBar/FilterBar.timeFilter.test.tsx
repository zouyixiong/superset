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
import { ReactNode } from 'react';
import { act, createStore, render, screen } from 'spec/helpers/testing-library';
import reducerIndex from 'spec/helpers/reducerIndex';
import { stateWithoutNativeFilters } from 'spec/fixtures/mockStore';
import { Preset } from '@superset-ui/core';
import { TimeFilterPlugin } from 'src/filters/components';
import { testWithId } from 'src/utils/testUtils';
import { FilterBarOrientation } from 'src/dashboard/types';
import * as dataMaskActions from 'src/dataMask/actions';
import FilterBar from '.';
import { FILTER_BAR_TEST_ID } from './utils';

jest.mock('react-reverse-portal', () => ({
  createHtmlPortalNode: () => ({}),
  InPortal: ({ children }: { children: ReactNode }) => <>{children}</>,
  OutPortal: () => null,
}));

class MainPreset extends Preset {
  constructor() {
    super({
      name: 'Time filter test',
      plugins: [new TimeFilterPlugin().configure({ key: 'filter_time' })],
    });
  }
}

new MainPreset().register();

const getTestId = testWithId<string>(FILTER_BAR_TEST_ID, true);

test('keeps Apply disabled when a relative time default is hydrated', () => {
  const filterId = 'NATIVE_FILTER-relative-time';
  const resolvedRange =
    '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999';
  const filter = {
    id: filterId,
    name: 'Time',
    filterType: 'filter_time',
    targets: [{}],
    defaultDataMask: {
      filterState: { value: 'relative:yesterday' },
      extraFormData: { time_range: 'relative:yesterday' },
    },
    controlValues: {},
    cascadeParentIds: [],
    requiredFirst: true,
    scope: { rootPath: ['ROOT_ID'], excluded: [] },
    type: 'NATIVE_FILTER',
    description: '',
    chartsInScope: [],
    tabsInScope: [],
  };
  const state = {
    ...stateWithoutNativeFilters,
    dashboardInfo: {
      ...stateWithoutNativeFilters.dashboardInfo,
      id: 1,
      metadata: {
        native_filter_configuration: [filter],
      },
    },
    dashboardState: {
      ...stateWithoutNativeFilters.dashboardState,
      activeTabs: ['ROOT_ID'],
    },
    dataMask: {
      [filterId]: {
        id: filterId,
        filterState: { value: resolvedRange },
        extraFormData: { time_range: resolvedRange },
        ownState: {},
      },
    },
    nativeFilters: {
      filters: { [filterId]: filter },
      filtersState: {},
    },
  };

  render(
    <FilterBar
      orientation={FilterBarOrientation.Vertical}
      verticalConfig={{
        width: 280,
        height: 400,
        offset: 0,
        filtersOpen: true,
        toggleFiltersBar: jest.fn(),
      }}
    />,
    {
      initialState: state,
      useDnd: true,
      useRedux: true,
      useRouter: true,
    },
  );

  expect(screen.getByTestId(getTestId('apply-button'))).toBeDisabled();
});

test('keeps Apply disabled when time filter data arrives after mount', () => {
  const filterId = 'NATIVE_FILTER-relative-time-delayed';
  const resolvedRange =
    '2026-12-14 00:00:00.000000 : 2026-12-14 23:59:59.999999';
  const filter = {
    id: filterId,
    name: 'Time',
    filterType: 'filter_time',
    targets: [{}],
    defaultDataMask: {
      filterState: { value: 'relative:yesterday' },
      extraFormData: { time_range: 'relative:yesterday' },
    },
    controlValues: {},
    cascadeParentIds: [],
    requiredFirst: true,
    scope: { rootPath: ['ROOT_ID'], excluded: [] },
    type: 'NATIVE_FILTER',
    description: '',
    chartsInScope: [],
    tabsInScope: [],
  };
  const state = {
    ...stateWithoutNativeFilters,
    dashboardInfo: {
      ...stateWithoutNativeFilters.dashboardInfo,
      id: 1,
      metadata: {
        native_filter_configuration: [filter],
      },
    },
    dashboardState: {
      ...stateWithoutNativeFilters.dashboardState,
      activeTabs: ['ROOT_ID'],
    },
    dataMask: {},
    nativeFilters: {
      filters: { [filterId]: filter },
      filtersState: {},
    },
  };
  const store = createStore(state, reducerIndex);

  render(
    <FilterBar
      orientation={FilterBarOrientation.Vertical}
      verticalConfig={{
        width: 280,
        height: 400,
        offset: 0,
        filtersOpen: true,
        toggleFiltersBar: jest.fn(),
      }}
    />,
    {
      store,
      useDnd: true,
      useRouter: true,
    },
  );

  act(() => {
    store.dispatch(
      dataMaskActions.updateDataMask(filterId, {
        filterState: { value: resolvedRange },
        extraFormData: { time_range: resolvedRange },
      }),
    );
  });

  expect(screen.getByTestId(getTestId('apply-button'))).toBeDisabled();
});
