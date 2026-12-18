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

import logging
from typing import Any, TypedDict
from uuid import UUID, uuid4

from marshmallow.exceptions import ValidationError

from superset import db, security_manager
from superset.commands.dashboard.embedded.exceptions import (
    EmbeddedDashboardAccessDeniedError,
)
from superset.commands.exceptions import ImportFailedError
from superset.models.dashboard import Dashboard
from superset.models.embedded_dashboard import EmbeddedDashboard
from superset.utils import json
from superset.utils.core import get_user

logger = logging.getLogger(__name__)


JSON_KEYS = {"position": "position_json", "metadata": "json_metadata"}


class EmbeddedDashboardUUIDChange(TypedDict):
    dashboard_id: int
    uuid_old: str
    uuid_new: str


def find_chart_uuids(position: dict[str, Any]) -> set[str]:
    return set(build_uuid_to_id_map(position))


def find_native_filter_datasets(metadata: dict[str, Any]) -> set[str]:
    uuids: set[str] = set()
    for native_filter in metadata.get("native_filter_configuration", []):
        targets = native_filter.get("targets", [])
        for target in targets:
            dataset_uuid = target.get("datasetUuid")
            if dataset_uuid:
                uuids.add(dataset_uuid)
    return uuids


def build_uuid_to_id_map(position: dict[str, Any]) -> dict[str, int]:
    return {
        child["meta"]["uuid"]: child["meta"]["chartId"]
        for child in position.values()
        if (
            isinstance(child, dict)
            and child["type"] == "CHART"
            and "uuid" in child["meta"]
        )
    }


def update_id_refs(  # pylint: disable=too-many-locals  # noqa: C901
    config: dict[str, Any],
    chart_ids: dict[str, int],
    dataset_info: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Update dashboard metadata to use new IDs"""
    fixed = config.copy()

    # build map old_id => new_id
    old_ids = build_uuid_to_id_map(fixed["position"])
    id_map = {
        old_id: chart_ids[uuid] for uuid, old_id in old_ids.items() if uuid in chart_ids
    }

    # fix metadata
    metadata = fixed.get("metadata", {})
    if "timed_refresh_immune_slices" in metadata:
        metadata["timed_refresh_immune_slices"] = [
            id_map[old_id] for old_id in metadata["timed_refresh_immune_slices"]
        ]

    if "filter_scopes" in metadata:
        # in filter_scopes the key is the chart ID as a string; we need to update
        # them to be the new ID as a string:
        metadata["filter_scopes"] = {
            str(id_map[int(old_id)]): columns
            for old_id, columns in metadata["filter_scopes"].items()
            if int(old_id) in id_map
        }

        # now update columns to use new IDs:
        for columns in metadata["filter_scopes"].values():
            for attributes in columns.values():
                attributes["immune"] = [
                    id_map[old_id]
                    for old_id in attributes["immune"]
                    if old_id in id_map
                ]

    if "expanded_slices" in metadata:
        metadata["expanded_slices"] = {
            str(id_map[int(old_id)]): value
            for old_id, value in metadata["expanded_slices"].items()
        }

    if "default_filters" in metadata:
        default_filters = json.loads(metadata["default_filters"])
        metadata["default_filters"] = json.dumps(
            {
                str(id_map[int(old_id)]): value
                for old_id, value in default_filters.items()
                if int(old_id) in id_map
            }
        )

    # fix position
    position = fixed.get("position", {})
    for child in position.values():
        if (
            isinstance(child, dict)
            and child["type"] == "CHART"
            and "uuid" in child["meta"]
            and child["meta"]["uuid"] in chart_ids
        ):
            child["meta"]["chartId"] = chart_ids[child["meta"]["uuid"]]

    # fix native filter references
    native_filter_configuration = fixed.get("metadata", {}).get(
        "native_filter_configuration", []
    )
    for native_filter in native_filter_configuration:
        targets = native_filter.get("targets", [])
        for target in targets:
            dataset_uuid = target.pop("datasetUuid", None)
            if dataset_uuid:
                target["datasetId"] = dataset_info[dataset_uuid]["datasource_id"]

        scope_excluded = native_filter.get("scope", {}).get("excluded", [])
        if scope_excluded:
            native_filter["scope"]["excluded"] = [
                id_map[old_id] for old_id in scope_excluded if old_id in id_map
            ]
    fixed = update_cross_filter_scoping(fixed, id_map)
    return fixed


def update_cross_filter_scoping(
    config: dict[str, Any], id_map: dict[int, int]
) -> dict[str, Any]:
    # fix cross filter references
    fixed = config.copy()

    cross_filter_global_config = fixed.get("metadata", {}).get(
        "global_chart_configuration", {}
    )
    scope_excluded = cross_filter_global_config.get("scope", {}).get("excluded", [])
    if scope_excluded:
        cross_filter_global_config["scope"]["excluded"] = [
            id_map[old_id] for old_id in scope_excluded if old_id in id_map
        ]

    if "chart_configuration" in (metadata := fixed.get("metadata", {})):
        # Build remapped configuration in a single pass for clarity/readability.
        new_chart_configuration: dict[str, Any] = {}
        for old_id_str, chart_config in metadata["chart_configuration"].items():
            try:
                old_id_int = int(old_id_str)
            except (TypeError, ValueError):
                continue

            new_id = id_map.get(old_id_int)
            if new_id is None:
                continue

            if isinstance(chart_config, dict):
                chart_config["id"] = new_id

                # Update cross filter scope excluded ids
                scope = chart_config.get("crossFilters", {}).get("scope", {})
                if isinstance(scope, dict):
                    excluded_scope = scope.get("excluded", [])
                    if excluded_scope:
                        chart_config["crossFilters"]["scope"]["excluded"] = [
                            id_map[old_id]
                            for old_id in excluded_scope
                            if old_id in id_map
                        ]

            new_chart_configuration[str(new_id)] = chart_config

        metadata["chart_configuration"] = new_chart_configuration
    return fixed


def import_dashboard(  # noqa: C901
    config: dict[str, Any],
    overwrite: bool = False,
    ignore_permissions: bool = False,
) -> Dashboard:
    can_write = ignore_permissions or security_manager.can_access(
        "can_write",
        "Dashboard",
    )
    existing = db.session.query(Dashboard).filter_by(uuid=config["uuid"]).first()
    user = get_user()
    if existing:
        if overwrite and can_write and user:
            if not security_manager.can_access_dashboard(existing) or (
                user not in existing.owners and not security_manager.is_admin()
            ):
                raise ImportFailedError(
                    "A dashboard already exists and user doesn't "
                    "have permissions to overwrite it"
                )
        elif not overwrite or not can_write:
            return existing
        config["id"] = existing.id
    elif not can_write:
        raise ImportFailedError(
            "Dashboard doesn't exist and user doesn't "
            "have permission to create dashboards"
        )

    # TODO (betodealmeida): move this logic to import_from_dict
    config = config.copy()

    # removed in https://github.com/apache/superset/pull/23228
    if "metadata" in config and "show_native_filters" in config["metadata"]:
        del config["metadata"]["show_native_filters"]

    # Note: theme_id handling moved to higher level import logic

    for key, new_name in JSON_KEYS.items():
        if config.get(key) is not None:
            value = config.pop(key)
            try:
                config[new_name] = json.dumps(value)
            except TypeError:
                logger.info("Unable to encode `%s` field: %s", key, value)

    dashboard = Dashboard.import_from_dict(config, recursive=False)
    if dashboard.id is None:
        db.session.flush()

    if (user := get_user()) and user not in dashboard.owners:
        dashboard.owners.append(user)

    return dashboard


def _require_set_embedded_permission() -> None:
    if not security_manager.can_access("can_set_embedded", "Dashboard"):
        raise EmbeddedDashboardAccessDeniedError()


def _disable_embedded_dashboard(dashboard: Dashboard) -> None:
    for embedded in list(dashboard.embedded):
        db.session.delete(embedded)
    dashboard.embedded = []


def _get_embedded_config_values(
    config: dict[str, Any],
) -> tuple[UUID, list[str]]:
    source_uuid_value = config.get("uuid")
    if not source_uuid_value:
        raise ImportFailedError(
            "Embedded dashboard UUID is required when embedded is enabled."
        )
    allowed_domains = config.get("allowed_domains")
    if allowed_domains is None:
        raise ImportFailedError(
            "Embedded dashboard allowed_domains is required when embedded is enabled."
        )
    return UUID(str(source_uuid_value)), allowed_domains


def _generate_unique_embedded_uuid() -> UUID:
    embedded_uuid = uuid4()
    while db.session.query(EmbeddedDashboard).filter_by(uuid=embedded_uuid).first():
        embedded_uuid = uuid4()
    return embedded_uuid


def _find_embedded_by_uuid(embedded_uuid: UUID) -> EmbeddedDashboard | None:
    return (
        db.session.query(EmbeddedDashboard).filter_by(uuid=embedded_uuid).one_or_none()
    )


def import_embedded_dashboard(
    config: dict[str, Any],
    dashboard: Dashboard,
    generate_new_uuid: bool = False,
    uuid_changes: list[EmbeddedDashboardUUIDChange] | None = None,
) -> EmbeddedDashboard | None:
    """Import an embedded dashboard config for an imported dashboard."""
    if not _is_embedded_enabled(config):
        if dashboard.embedded:
            _require_set_embedded_permission()
            _disable_embedded_dashboard(dashboard)
        return None

    _require_set_embedded_permission()
    source_uuid, allowed_domains = _get_embedded_config_values(config)
    embedded = _find_embedded_by_uuid(source_uuid)

    if embedded and embedded.dashboard_id != dashboard.id:
        if not generate_new_uuid:
            raise ImportFailedError(
                f"Embedded dashboard UUID {source_uuid} already exists on another "
                "dashboard. Re-import with `generate_new_embedded_uuid=true` to "
                "generate a new UUID."
            )
        embedded_uuid = _generate_unique_embedded_uuid()
        if uuid_changes is not None:
            uuid_changes.append(
                {
                    "dashboard_id": dashboard.id,
                    "uuid_old": str(source_uuid),
                    "uuid_new": str(embedded_uuid),
                }
            )
        embedded = dashboard.embedded[0] if dashboard.embedded else None
    else:
        embedded_uuid = source_uuid
        if embedded is None and dashboard.embedded:
            embedded = dashboard.embedded[0]

    if embedded is None:
        embedded = EmbeddedDashboard(uuid=embedded_uuid)
        dashboard.embedded.append(embedded)
    elif embedded.uuid != embedded_uuid:
        embedded.uuid = embedded_uuid

    embedded.allow_domain_list = ",".join(allowed_domains)
    return embedded


def _is_embedded_enabled(config: dict[str, Any]) -> bool:
    enabled = config.get("enabled", True)
    if isinstance(enabled, str):
        return enabled.lower() == "true"
    return bool(enabled)


def validate_embedded_dashboard_configs(
    configs: dict[str, Any],
    generate_new_uuid: bool,
    exceptions: list[ValidationError],
) -> None:
    """Validate embedded dashboard configs against existing database records."""
    for file_name, config in configs.items():
        if not file_name.startswith("embedded_dashboards/"):
            continue
        if not _is_embedded_enabled(config):
            continue

        embedded_uuid_value = config.get("uuid")
        if not embedded_uuid_value:
            exceptions.append(
                ValidationError(
                    {file_name: "Embedded dashboard UUID is required when enabled"}
                )
            )
            continue
        if generate_new_uuid:
            continue

        embedded_uuid = UUID(str(embedded_uuid_value))
        existing = (
            db.session.query(EmbeddedDashboard)
            .filter_by(uuid=embedded_uuid)
            .one_or_none()
        )
        if not existing:
            continue

        existing_dashboard_uuid = (
            str(existing.dashboard.uuid) if existing.dashboard else None
        )
        if existing_dashboard_uuid != str(config.get("dashboard_uuid")):
            exceptions.append(
                ValidationError(
                    {
                        file_name: (
                            f"Embedded dashboard UUID {embedded_uuid} already exists "
                            "on another dashboard. Use "
                            "`generate_new_embedded_uuid=true` to generate a new UUID."
                        )
                    }
                )
            )
