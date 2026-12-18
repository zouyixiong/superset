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
import { Filter, NativeFilterType } from '@superset-ui/core';
import { NativeFiltersFormItem } from '../types';
import { transformFilterForSave } from './filterTransformer';

const formFilter: NativeFiltersFormItem = {
  scope: {
    rootPath: [],
    excluded: [],
  },
  name: 'Store',
  filterType: 'filter_select',
  dataset: {
    value: 1,
    label: 'Dataset',
  },
  column: 'storeId',
  displayColumn: 'storeName',
  controlValues: {},
  requiredFirst: {},
  defaultValue: null,
  defaultDataMask: {},
  sortMetric: null,
  type: NativeFilterType.NativeFilter,
  description: '',
};

test('persists displayColumn as the target column displayName', () => {
  const result = transformFilterForSave('filter-1', formFilter) as Filter;

  expect(result.targets[0]).toEqual({
    datasetId: 1,
    column: {
      name: 'storeId',
      displayName: 'storeName',
    },
  });
});

test('omits displayName when displayColumn is not configured', () => {
  const result = transformFilterForSave('filter-1', {
    ...formFilter,
    displayColumn: undefined,
  }) as Filter;

  expect(result.targets[0].column).toEqual({
    name: 'storeId',
  });
});
