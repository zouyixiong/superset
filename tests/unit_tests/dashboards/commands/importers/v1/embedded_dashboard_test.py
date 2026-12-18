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

import copy
import uuid
from typing import Any

import pytest
import yaml
from pytest_mock import MockerFixture
from sqlalchemy.orm.session import Session

from superset.commands.dashboard.embedded.exceptions import (
    EmbeddedDashboardAccessDeniedError,
)
from superset.commands.dashboard.export import ExportDashboardsCommand
from superset.commands.dashboard.importers.v1 import ImportDashboardsCommand
from superset.commands.dashboard.importers.v1.utils import (
    EmbeddedDashboardUUIDChange,
    import_embedded_dashboard,
)
from superset.commands.exceptions import CommandInvalidError, ImportFailedError
from superset.commands.importers.v1.assets import ImportAssetsCommand
from superset.dashboards.schemas import ImportV1EmbeddedDashboardSchema
from superset.models.dashboard import Dashboard
from superset.models.embedded_dashboard import EmbeddedDashboard
from superset.models.slice import Slice
from tests.unit_tests.fixtures.assets_configs import (
    charts_config_1,
    dashboards_config_1,
    databases_config,
    datasets_config,
)


def _embedded_config(
    dashboard_uuid: str,
    embedded_uuid: str | None,
    allowed_domains: list[str],
    *,
    enabled: bool = True,
) -> dict[str, Any]:
    return {
        "dashboard_uuid": dashboard_uuid,
        "enabled": enabled,
        "uuid": embedded_uuid if enabled else None,
        "allowed_domains": allowed_domains if enabled else [],
        "version": "1.0.0",
    }


def test_export_dashboard_includes_embedded_config() -> None:
    dashboard_uuid = uuid.uuid4()
    embedded_uuid = uuid.uuid4()
    dashboard = Dashboard(
        id=1,
        dashboard_title="Embedded dashboard",
        uuid=dashboard_uuid,
    )
    dashboard.embedded = [
        EmbeddedDashboard(
            uuid=embedded_uuid,
            allow_domain_list="app.example.com,admin.example.com",
        )
    ]

    exported = list(ExportDashboardsCommand._export(dashboard, export_related=False))
    embedded_export = next(
        (
            (file_name, content)
            for file_name, content in exported
            if file_name.startswith("embedded_dashboards/")
        ),
        None,
    )

    assert embedded_export is not None
    file_name, content = embedded_export
    assert file_name == f"embedded_dashboards/{dashboard_uuid}.yaml"
    payload = yaml.safe_load(content())
    assert payload == {
        "dashboard_uuid": str(dashboard_uuid),
        "enabled": True,
        "uuid": str(embedded_uuid),
        "allowed_domains": ["app.example.com", "admin.example.com"],
        "version": "1.0.0",
    }
    ImportV1EmbeddedDashboardSchema().load(payload)


def test_export_dashboard_includes_disabled_embedded_config() -> None:
    dashboard_uuid = uuid.uuid4()
    dashboard = Dashboard(
        id=1,
        dashboard_title="Plain dashboard",
        uuid=dashboard_uuid,
    )

    exported = list(ExportDashboardsCommand._export(dashboard, export_related=False))

    embedded_export = next(
        (
            (file_name, content)
            for file_name, content in exported
            if file_name.startswith("embedded_dashboards/")
        ),
        None,
    )
    assert embedded_export is not None
    file_name, content = embedded_export
    assert file_name == f"embedded_dashboards/{dashboard_uuid}.yaml"
    payload = yaml.safe_load(content())
    assert payload == {
        "dashboard_uuid": str(dashboard_uuid),
        "enabled": False,
        "uuid": None,
        "allowed_domains": [],
        "version": "1.0.0",
    }
    ImportV1EmbeddedDashboardSchema().load(payload)


def test_import_dashboard_restores_embedded_config(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)
    engine = db.session.get_bind()
    Slice.metadata.create_all(engine)  # pylint: disable=no-member

    dashboard_uuid = dashboards_config_1["dashboards/Video_Game_Sales_11.yaml"]["uuid"]
    embedded_uuid = str(uuid.uuid4())
    embedded_config = _embedded_config(
        dashboard_uuid,
        embedded_uuid,
        ["app.example.com", "admin.example.com"],
    )
    configs = {
        **copy.deepcopy(databases_config),
        **copy.deepcopy(datasets_config),
        **copy.deepcopy(charts_config_1),
        **copy.deepcopy(dashboards_config_1),
        f"embedded_dashboards/{dashboard_uuid}.yaml": embedded_config,
    }

    ImportDashboardsCommand._import(configs, overwrite=True)

    dashboard = (
        db.session.query(Dashboard).filter_by(uuid=uuid.UUID(dashboard_uuid)).one()
    )
    assert len(dashboard.embedded) == 1
    assert str(dashboard.embedded[0].uuid) == embedded_uuid
    assert dashboard.embedded[0].allowed_domains == [
        "app.example.com",
        "admin.example.com",
    ]


def test_import_assets_restores_embedded_config(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)
    engine = db.session.get_bind()
    Slice.metadata.create_all(engine)  # pylint: disable=no-member

    dashboard_uuid = dashboards_config_1["dashboards/Video_Game_Sales_11.yaml"]["uuid"]
    embedded_uuid = str(uuid.uuid4())
    configs = {
        **copy.deepcopy(databases_config),
        **copy.deepcopy(datasets_config),
        **copy.deepcopy(charts_config_1),
        **copy.deepcopy(dashboards_config_1),
        f"embedded_dashboards/{dashboard_uuid}.yaml": _embedded_config(
            dashboard_uuid,
            embedded_uuid,
            ["app.example.com"],
        ),
    }

    ImportAssetsCommand._import(configs)

    dashboard = (
        db.session.query(Dashboard).filter_by(uuid=uuid.UUID(dashboard_uuid)).one()
    )
    assert len(dashboard.embedded) == 1
    assert str(dashboard.embedded[0].uuid) == embedded_uuid
    assert dashboard.embedded[0].allowed_domains == ["app.example.com"]


def test_import_embedded_dashboard_updates_existing_embedded_uuid(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)

    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard = Dashboard(
        dashboard_title="Dashboard",
        uuid=uuid.uuid4(),
    )
    db.session.add(dashboard)
    db.session.flush()

    old_uuid = uuid.uuid4()
    dashboard.embedded = [
        EmbeddedDashboard(
            uuid=old_uuid,
            allow_domain_list="old.example.com",
        )
    ]
    db.session.flush()

    source_uuid = str(uuid.uuid4())
    embedded = import_embedded_dashboard(
        _embedded_config(
            str(dashboard.uuid),
            source_uuid,
            ["new.example.com"],
        ),
        dashboard,
    )
    db.session.flush()

    assert embedded is not None
    assert str(embedded.uuid) == source_uuid
    assert len(dashboard.embedded) == 1
    assert dashboard.embedded[0].allowed_domains == ["new.example.com"]


def test_import_embedded_dashboard_preserves_uuid_and_rejects_collision(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)

    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard_1 = Dashboard(
        dashboard_title="Dashboard 1",
        uuid=uuid.uuid4(),
    )
    dashboard_2 = Dashboard(
        dashboard_title="Dashboard 2",
        uuid=uuid.uuid4(),
    )
    db.session.add_all([dashboard_1, dashboard_2])
    db.session.flush()

    embedded_uuid = str(uuid.uuid4())
    config = _embedded_config(
        str(dashboard_1.uuid),
        embedded_uuid,
        ["app.example.com"],
    )

    first = import_embedded_dashboard(config, dashboard_1)
    db.session.flush()

    assert first is not None
    assert str(first.uuid) == embedded_uuid
    assert dashboard_1.embedded[0].allowed_domains == ["app.example.com"]

    with pytest.raises(ImportFailedError, match="already exists on another dashboard"):
        import_embedded_dashboard(config, dashboard_2)


def test_import_embedded_dashboard_generates_new_uuid_on_collision(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)

    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard_1 = Dashboard(
        dashboard_title="Dashboard 1",
        uuid=uuid.uuid4(),
    )
    dashboard_2 = Dashboard(
        dashboard_title="Dashboard 2",
        uuid=uuid.uuid4(),
    )
    db.session.add_all([dashboard_1, dashboard_2])
    db.session.flush()

    embedded_uuid = str(uuid.uuid4())
    config = _embedded_config(
        str(dashboard_2.uuid),
        embedded_uuid,
        ["app.example.com"],
    )
    first = import_embedded_dashboard(config, dashboard_1)
    db.session.flush()
    uuid_changes: list[EmbeddedDashboardUUIDChange] = []

    imported = import_embedded_dashboard(
        config,
        dashboard_2,
        generate_new_uuid=True,
        uuid_changes=uuid_changes,
    )
    db.session.flush()

    assert first is not None
    assert imported is not None
    assert str(imported.uuid) != embedded_uuid
    assert str(first.uuid) == embedded_uuid
    assert imported.allowed_domains == ["app.example.com"]
    assert dashboard_2.embedded[0] == imported
    assert uuid_changes == [
        {
            "dashboard_id": dashboard_2.id,
            "uuid_old": embedded_uuid,
            "uuid_new": str(imported.uuid),
        }
    ]


def test_import_embedded_dashboard_keeps_uuid_without_collision(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)
    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard = Dashboard(
        dashboard_title="Dashboard",
        uuid=uuid.uuid4(),
    )
    db.session.add(dashboard)
    db.session.flush()

    source_uuid = str(uuid.uuid4())
    uuid_changes: list[EmbeddedDashboardUUIDChange] = []
    embedded = import_embedded_dashboard(
        _embedded_config(
            str(dashboard.uuid),
            source_uuid,
            ["app.example.com"],
        ),
        dashboard,
        generate_new_uuid=True,
        uuid_changes=uuid_changes,
    )
    db.session.flush()

    assert embedded is not None
    assert str(embedded.uuid) == source_uuid
    assert uuid_changes == []


def test_import_embedded_dashboard_requires_set_embedded_permission(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    can_access = mocker.patch.object(
        security_manager,
        "can_access",
        return_value=False,
    )
    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard = Dashboard(
        dashboard_title="Dashboard",
        uuid=uuid.uuid4(),
    )
    db.session.add(dashboard)
    db.session.flush()

    with pytest.raises(EmbeddedDashboardAccessDeniedError):
        import_embedded_dashboard(
            _embedded_config(
                str(dashboard.uuid),
                str(uuid.uuid4()),
                ["app.example.com"],
            ),
            dashboard,
        )

    can_access.assert_called_once_with("can_set_embedded", "Dashboard")
    assert not dashboard.embedded


def test_import_embedded_dashboard_disables_existing_config(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)
    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard = Dashboard(
        dashboard_title="Dashboard",
        uuid=uuid.uuid4(),
    )
    dashboard.embedded = [
        EmbeddedDashboard(
            uuid=uuid.uuid4(),
            allow_domain_list="old.example.com",
        )
    ]
    db.session.add(dashboard)
    db.session.flush()

    result = import_embedded_dashboard(
        _embedded_config(
            str(dashboard.uuid),
            None,
            [],
            enabled=False,
        ),
        dashboard,
    )
    db.session.flush()

    assert result is None
    assert dashboard.embedded == []
    assert db.session.query(EmbeddedDashboard).count() == 0


def test_import_disabled_embedded_config_skips_permission_without_existing_config(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    can_access = mocker.patch.object(
        security_manager,
        "can_access",
        return_value=False,
    )
    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    dashboard = Dashboard(
        dashboard_title="Dashboard",
        uuid=uuid.uuid4(),
    )

    result = import_embedded_dashboard(
        _embedded_config(
            str(dashboard.uuid),
            None,
            [],
            enabled=False,
        ),
        dashboard,
    )

    assert result is None
    can_access.assert_not_called()


def test_import_dashboard_validation_rejects_embedded_uuid_collision(
    session: Session,
) -> None:
    from superset import db

    engine = db.session.get_bind()
    Dashboard.metadata.create_all(engine)  # pylint: disable=no-member
    other_dashboard = Dashboard(
        dashboard_title="Other dashboard",
        uuid=uuid.uuid4(),
    )
    embedded_uuid = uuid.uuid4()
    other_dashboard.embedded = [
        EmbeddedDashboard(
            uuid=embedded_uuid,
            allow_domain_list="other.example.com",
        )
    ]
    db.session.add(other_dashboard)
    db.session.flush()

    dashboard_uuid = dashboards_config_1["dashboards/Video_Game_Sales_11.yaml"]["uuid"]
    contents = {
        "metadata.yaml": yaml.safe_dump(
            {
                "version": "1.0.0",
                "type": "Dashboard",
            }
        ),
        "dashboards/Video_Game_Sales_11.yaml": yaml.safe_dump(
            copy.deepcopy(dashboards_config_1["dashboards/Video_Game_Sales_11.yaml"])
        ),
        f"embedded_dashboards/{dashboard_uuid}.yaml": yaml.safe_dump(
            _embedded_config(
                dashboard_uuid,
                str(embedded_uuid),
                ["app.example.com"],
            )
        ),
    }

    command = ImportDashboardsCommand(contents, overwrite=True)
    with pytest.raises(
        CommandInvalidError, match="already exists on another dashboard"
    ):
        command.validate()

    command_with_new_uuid = ImportDashboardsCommand(
        contents,
        overwrite=True,
        generate_new_embedded_uuid=True,
    )
    command_with_new_uuid.validate()


def test_import_assets_preserves_command_exception(
    mocker: MockerFixture,
    session: Session,
) -> None:
    command = ImportAssetsCommand({})
    mocker.patch.object(
        command,
        "validate",
        side_effect=CommandInvalidError("Embedded dashboard UUID collision"),
    )

    with pytest.raises(
        CommandInvalidError,
        match="Embedded dashboard UUID collision",
    ):
        command.run()


def test_import_dashboard_returns_embedded_uuid_changes(
    mocker: MockerFixture,
    session: Session,
) -> None:
    from superset import db, security_manager

    mocker.patch.object(security_manager, "can_access", return_value=True)
    engine = db.session.get_bind()
    Slice.metadata.create_all(engine)  # pylint: disable=no-member

    conflicting_uuid = uuid.uuid4()
    other_dashboard = Dashboard(
        dashboard_title="Other dashboard",
        uuid=uuid.uuid4(),
    )
    other_dashboard.embedded = [
        EmbeddedDashboard(
            uuid=conflicting_uuid,
            allow_domain_list="other.example.com",
        )
    ]
    db.session.add(other_dashboard)
    db.session.flush()

    dashboard_uuid = dashboards_config_1["dashboards/Video_Game_Sales_11.yaml"]["uuid"]
    configs = {
        **copy.deepcopy(databases_config),
        **copy.deepcopy(datasets_config),
        **copy.deepcopy(charts_config_1),
        **copy.deepcopy(dashboards_config_1),
        f"embedded_dashboards/{dashboard_uuid}.yaml": _embedded_config(
            dashboard_uuid,
            str(conflicting_uuid),
            ["app.example.com"],
        ),
    }

    changes = ImportDashboardsCommand._import(
        configs,
        overwrite=True,
        generate_new_embedded_uuid=True,
    )

    dashboard = (
        db.session.query(Dashboard).filter_by(uuid=uuid.UUID(dashboard_uuid)).one()
    )
    assert changes == [
        {
            "dashboard_id": dashboard.id,
            "uuid_old": str(conflicting_uuid),
            "uuid_new": str(dashboard.embedded[0].uuid),
        }
    ]
    assert changes[0]["uuid_new"] != str(conflicting_uuid)


def test_dashboard_import_dispatcher_returns_embedded_uuid_changes(
    mocker: MockerFixture,
) -> None:
    from superset.commands.dashboard.importers.dispatcher import (
        ImportDashboardsCommand as Dispatcher,
    )

    changes: list[dict[str, Any]] = [
        {
            "dashboard_id": 1,
            "uuid_old": str(uuid.uuid4()),
            "uuid_new": str(uuid.uuid4()),
        }
    ]
    command = mocker.Mock()
    command.run.return_value = changes
    version = mocker.Mock(return_value=command)
    mocker.patch(
        "superset.commands.dashboard.importers.dispatcher.command_versions",
        [version],
    )

    assert Dispatcher({"metadata.yaml": ""}).run() == changes
