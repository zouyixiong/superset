# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.

from __future__ import annotations

import logging
from typing import Any

from marshmallow import Schema
from marshmallow.exceptions import ValidationError
from sqlalchemy.orm import Session  # noqa: F401
from sqlalchemy.sql import delete, select

from superset import db
from superset.charts.schemas import ImportV1ChartSchema
from superset.commands.chart.importers.v1.utils import import_chart
from superset.commands.dashboard.exceptions import DashboardImportError
from superset.commands.dashboard.importers.v1.utils import (
    EmbeddedDashboardUUIDChange,
    find_chart_uuids,
    find_native_filter_datasets,
    import_dashboard,
    import_embedded_dashboard,
    update_id_refs,
    validate_embedded_dashboard_configs,
)
from superset.commands.database.importers.v1.utils import import_database
from superset.commands.dataset.importers.v1.utils import import_dataset
from superset.commands.importers.v1 import ImportModelsCommand
from superset.commands.importers.v1.utils import import_tag
from superset.commands.theme.import_themes import import_theme
from superset.commands.utils import update_chart_config_dataset
from superset.daos.dashboard import DashboardDAO
from superset.dashboards.schemas import (
    ImportV1DashboardSchema,
    ImportV1EmbeddedDashboardSchema,
)
from superset.databases.schemas import ImportV1DatabaseSchema
from superset.datasets.schemas import ImportV1DatasetSchema
from superset.extensions import feature_flag_manager
from superset.migrations.shared.native_filters import migrate_dashboard
from superset.models.dashboard import Dashboard, dashboard_slices
from superset.themes.schemas import ImportV1ThemeSchema

logger = logging.getLogger(__name__)


class ImportDashboardsCommand(ImportModelsCommand):
    """Import dashboards"""

    dao = DashboardDAO
    model_name = "dashboard"
    prefix = "dashboards/"
    schemas: dict[str, Schema] = {
        "charts/": ImportV1ChartSchema(),
        "dashboards/": ImportV1DashboardSchema(),
        "datasets/": ImportV1DatasetSchema(),
        "databases/": ImportV1DatabaseSchema(),
        "embedded_dashboards/": ImportV1EmbeddedDashboardSchema(),
        "themes/": ImportV1ThemeSchema(),
    }
    import_error = DashboardImportError

    def __init__(self, contents: dict[str, str], *args: Any, **kwargs: Any) -> None:
        super().__init__(contents, *args, **kwargs)
        self.generate_new_embedded_uuid = bool(
            kwargs.get("generate_new_embedded_uuid", False)
        )

    def _get_import_options(self) -> dict[str, Any]:
        return {
            "generate_new_embedded_uuid": self.generate_new_embedded_uuid,
        }

    def _validate_configs(self, exceptions: list[ValidationError]) -> None:
        validate_embedded_dashboard_configs(
            self._configs,
            self.generate_new_embedded_uuid,
            exceptions,
        )

    # TODO (betodealmeida): refactor to use code from other commands
    # pylint: disable=too-many-branches, too-many-locals, too-many-statements
    @staticmethod
    # ruff: noqa: C901
    def _import(
        configs: dict[str, Any],
        overwrite: bool = False,
        contents: dict[str, Any] | None = None,
        generate_new_embedded_uuid: bool = False,
        uuid_changes: list[EmbeddedDashboardUUIDChange] | None = None,
    ) -> list[EmbeddedDashboardUUIDChange]:
        contents = {} if contents is None else contents
        embedded_uuid_changes = uuid_changes if uuid_changes is not None else []
        # discover charts, datasets, and themes associated with dashboards
        chart_uuids: set[str] = set()
        dataset_uuids: set[str] = set()
        theme_uuids: set[str] = set()
        for file_name, config in configs.items():
            if file_name.startswith("dashboards/"):
                chart_uuids.update(find_chart_uuids(config["position"]))
                dataset_uuids.update(
                    find_native_filter_datasets(config.get("metadata", {}))
                )
                # discover theme associated with dashboard
                if config.get("theme_uuid"):
                    theme_uuids.add(config["theme_uuid"])

        # discover datasets associated with charts
        for file_name, config in configs.items():
            if file_name.startswith("charts/") and config["uuid"] in chart_uuids:
                dataset_uuids.add(config["dataset_uuid"])

        # discover databases associated with datasets
        database_uuids: set[str] = set()
        for file_name, config in configs.items():
            if file_name.startswith("datasets/") and config["uuid"] in dataset_uuids:
                database_uuids.add(config["database_uuid"])

        # import related themes
        theme_ids: dict[str, int] = {}
        for file_name, config in configs.items():
            if file_name.startswith("themes/") and config["uuid"] in theme_uuids:
                theme = import_theme(config, overwrite=False)
                if theme:
                    theme_ids[str(theme.uuid)] = theme.id

        # import related databases
        database_ids: dict[str, int] = {}
        for file_name, config in configs.items():
            if file_name.startswith("databases/") and config["uuid"] in database_uuids:
                database = import_database(config, overwrite=False)
                database_ids[str(database.uuid)] = database.id

        # import datasets with the correct parent ref
        dataset_info: dict[str, dict[str, Any]] = {}
        for file_name, config in configs.items():
            if (
                file_name.startswith("datasets/")
                and config["database_uuid"] in database_ids
            ):
                config["database_id"] = database_ids[config["database_uuid"]]
                dataset = import_dataset(config, overwrite=False)
                dataset_info[str(dataset.uuid)] = {
                    "datasource_id": dataset.id,
                    "datasource_type": dataset.datasource_type,
                    "datasource_name": dataset.table_name,
                }

        # import charts with the correct parent ref
        charts = []
        chart_ids: dict[str, int] = {}
        for file_name, config in configs.items():
            if (
                file_name.startswith("charts/")
                and config["dataset_uuid"] in dataset_info
            ):
                # update datasource id, type, and name
                dataset_dict = dataset_info[config["dataset_uuid"]]
                config = update_chart_config_dataset(config, dataset_dict)

                chart = import_chart(config, overwrite=False)
                charts.append(chart)
                chart_ids[str(chart.uuid)] = chart.id

                # Handle tags using import_tag function
                if feature_flag_manager.is_feature_enabled("TAGGING_SYSTEM"):
                    if "tags" in config:
                        target_tag_names = config["tags"]
                        import_tag(
                            target_tag_names, contents, chart.id, "chart", db.session
                        )

        # store the existing relationship between dashboards and charts
        # (only used when overwrite=False to avoid inserting duplicates)
        existing_relationships: set[tuple[int, int]] = set()
        if not overwrite:
            existing_relationships = set(
                db.session.execute(
                    select(dashboard_slices.c.dashboard_id, dashboard_slices.c.slice_id)
                ).fetchall()
            )

        embedded_dashboard_configs = {
            str(config["dashboard_uuid"]): config
            for file_name, config in configs.items()
            if file_name.startswith("embedded_dashboards/")
        }

        # import dashboards
        dashboards: list[Dashboard] = []
        dashboard_chart_ids: list[tuple[int, int]] = []
        for file_name, config in configs.items():
            if file_name.startswith("dashboards/"):
                config = update_id_refs(config, chart_ids, dataset_info)
                # Handle theme UUID to ID mapping
                if "theme_uuid" in config and config["theme_uuid"] in theme_ids:
                    config["theme_id"] = theme_ids[config["theme_uuid"]]
                    del config["theme_uuid"]
                elif "theme_uuid" in config:
                    # Theme not found, set to None for graceful fallback
                    config["theme_id"] = None
                    del config["theme_uuid"]
                dashboard = import_dashboard(config, overwrite=overwrite)
                dashboards.append(dashboard)

                embedded_config = embedded_dashboard_configs.get(str(dashboard.uuid))
                if embedded_config:
                    import_embedded_dashboard(
                        embedded_config,
                        dashboard,
                        generate_new_uuid=generate_new_embedded_uuid,
                        uuid_changes=embedded_uuid_changes,
                    )

                # When overwriting, first delete all existing chart relationships
                # so the dashboard is replaced rather than merged
                if overwrite:
                    db.session.execute(
                        delete(dashboard_slices).where(
                            dashboard_slices.c.dashboard_id == dashboard.id
                        )
                    )

                # Collect chart IDs to associate with this dashboard
                for uuid in find_chart_uuids(config["position"]):
                    if uuid not in chart_ids:
                        continue
                    chart_id = chart_ids[uuid]
                    if (
                        overwrite
                        or (dashboard.id, chart_id) not in existing_relationships
                    ):
                        dashboard_chart_ids.append((dashboard.id, chart_id))

                # Handle tags using import_tag function
                if feature_flag_manager.is_feature_enabled("TAGGING_SYSTEM"):
                    if "tags" in config:
                        target_tag_names = config["tags"]
                        import_tag(
                            target_tag_names,
                            contents,
                            dashboard.id,
                            "dashboard",
                            db.session,
                        )

        # set ref in the dashboard_slices table
        if dashboard_chart_ids:
            values = [
                {"dashboard_id": dashboard_id, "slice_id": chart_id}
                for (dashboard_id, chart_id) in dashboard_chart_ids
            ]
            db.session.execute(dashboard_slices.insert(), values)

        # Migrate any filter-box charts to native dashboard filters.
        for dashboard in dashboards:
            migrate_dashboard(dashboard)

        # Remove all obsolete filter-box charts.
        for chart in charts:
            if chart.viz_type == "filter_box":
                db.session.delete(chart)

        return embedded_uuid_changes
