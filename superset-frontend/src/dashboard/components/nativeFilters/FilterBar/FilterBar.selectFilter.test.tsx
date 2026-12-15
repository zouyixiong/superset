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
import { act, render, screen, userEvent } from 'spec/helpers/testing-library';
import { stateWithoutNativeFilters } from 'spec/fixtures/mockStore';
import { Preset } from '@superset-ui/core';
import fetchMock from 'fetch-mock';
import { SelectFilterPlugin } from 'src/filters/components';
import { testWithId } from 'src/utils/testUtils';
import { FilterBarOrientation } from 'src/dashboard/types';
import * as dataMaskActions from 'src/dataMask/actions';
import FilterBar from '.';
import { FILTER_BAR_TEST_ID } from './utils';

jest.useFakeTimers();

class MainPreset extends Preset {
  constructor() {
    super({
      name: 'Select filter test',
      plugins: [new SelectFilterPlugin().configure({ key: 'filter_select' })],
    });
  }
}

new MainPreset().register();

const getTestId = testWithId<string>(FILTER_BAR_TEST_ID, true);

test('keeps Apply disabled when defaultToFirstItem uses display and bind columns', async () => {
  const filterId = 'NATIVE_FILTER-select-display-bind';
  const updateDataMaskSpy = jest.spyOn(dataMaskActions, 'updateDataMask');
  fetchMock.post('glob:*/api/v1/chart/data', {
    result: [
      {
        data: [
          {
            storeName: '七台河桃山米华新玛特体验店',
            storeId: '6af13d8e8711da86563bea03',
          },
          {
            storeName: '另一家门店',
            storeId: 'another-store-id',
          },
        ],
      },
    ],
  });
  const filter = {
    id: filterId,
    name: '门店',
    filterType: 'filter_select',
    targets: [
      {
        datasetId: 1,
        column: { name: 'storeId', displayName: 'storeName' },
      },
    ],
    defaultDataMask: {
      filterState: { value: undefined },
      extraFormData: {},
    },
    controlValues: {
      enableEmptyFilter: true,
      defaultToFirstItem: true,
      creatable: false,
      multiSelect: false,
      searchAllOptions: true,
      inverseSelection: false,
    },
    cascadeParentIds: [],
    scope: { rootPath: ['ROOT_ID'], excluded: [] },
    type: 'NATIVE_FILTER',
    description: '',
    chartsInScope: [],
    tabsInScope: [],
    requiredFirst: true,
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
        filterState: {},
        extraFormData: {},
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

  await act(async () => {
    jest.advanceTimersByTime(0);
  });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });

  expect(screen.getByRole('combobox')).toBeInTheDocument();
  expect(screen.getByTestId(getTestId('apply-button'))).toBeDisabled();
  expect(updateDataMaskSpy).toHaveBeenCalledWith(
    filterId,
    expect.objectContaining({
      extraFormData: {
        filters: [
          {
            col: 'storeName',
            op: 'IN',
            val: ['七台河桃山米华新玛特体验店'],
          },
        ],
      },
      filterState: expect.objectContaining({
        value: ['七台河桃山米华新玛特体验店'],
      }),
    }),
  );
  updateDataMaskSpy.mockRestore();
});

test('Clear All does not clear the applied value of a requiredFirst select', async () => {
  const filterId = 'NATIVE_FILTER-select-required-first-clear';
  const updateDataMaskSpy = jest.spyOn(dataMaskActions, 'updateDataMask');
  fetchMock.post('glob:*/api/v1/chart/data', {
    result: [
      {
        data: [
          {
            storeName: '七台河桃山米华新玛特体验店',
            storeId: '6af13d8e8711da86563bea03',
          },
          {
            storeName: '另一家门店',
            storeId: 'another-store-id',
          },
        ],
      },
    ],
  });
  const filter = {
    id: filterId,
    name: '门店',
    filterType: 'filter_select',
    targets: [
      {
        datasetId: 1,
        column: { name: 'storeId', displayName: 'storeName' },
      },
    ],
    defaultDataMask: {
      filterState: { value: undefined },
      extraFormData: {},
    },
    controlValues: {
      enableEmptyFilter: true,
      defaultToFirstItem: true,
      creatable: false,
      multiSelect: false,
      searchAllOptions: true,
      inverseSelection: false,
    },
    cascadeParentIds: [],
    scope: { rootPath: ['ROOT_ID'], excluded: [] },
    type: 'NATIVE_FILTER',
    description: '',
    chartsInScope: [],
    tabsInScope: [],
    requiredFirst: true,
  };
  const appliedValue = ['另一家门店'];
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
        filterState: { value: appliedValue },
        extraFormData: {
          filters: [
            {
              col: 'storeName',
              op: 'IN',
              val: appliedValue,
            },
          ],
        },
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

  await act(async () => {
    jest.advanceTimersByTime(0);
  });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });

  const clearBtn = screen.getByTestId(getTestId('clear-button'));
  expect(clearBtn).not.toBeDisabled();
  userEvent.click(clearBtn);

  await act(async () => {
    jest.advanceTimersByTime(1000);
  });

  expect(updateDataMaskSpy).not.toHaveBeenCalledWith(filterId, {
    filterState: { value: undefined },
    extraFormData: {},
  });
  updateDataMaskSpy.mockRestore();
});
