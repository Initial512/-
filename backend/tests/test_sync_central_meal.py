import io
import json
import shutil
import subprocess
import tarfile
from contextlib import contextmanager, ExitStack
from copy import deepcopy
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

from PIL import Image
import pytest

from app.sync_schemas import MAX_PAYLOAD_BYTES
from test_auth import authenv, headers  # noqa: F401
from test_meal_photos import upload
from test_sync import bootstrap, consent, operation, pull, push, sync  # noqa: F401


ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "health-ai-app"
LEGACY_SHA = "88635bc331afbf50758fc653a68844dea89d89c9"
NAMES = {"dishes": ["米饭", "鸡肉", "西兰花"], "ingredients": ["鸡肉", "西兰花"]}
V2_DETAILS = {"dishes": NAMES["dishes"]}


@pytest.fixture
def isolated_sync(request, monkeypatch):
    if not (
        APP / "__tests__/helpers/centralMealSyncScenario.mjs"
    ).is_file() or not shutil.which("node"):
        pytest.skip("requires the app checkout and Node")
    monkeypatch.delenv("QINGSHI_AUTH_TEST_DATABASE", raising=False)
    return request.getfixturevalue("sync")


def checkout_legacy_client(tmp_path):
    if not (ROOT / ".git").exists():
        pytest.skip("requires the historical Git checkout")
    source = subprocess.check_output(
        [
            "git",
            "archive",
            LEGACY_SHA,
            "health-ai-app/src",
            "health-ai-app/__tests__/helpers",
        ],
        cwd=ROOT,
    )
    checkout = tmp_path / "legacy-client"
    with tarfile.open(fileobj=io.BytesIO(source)) as archive:
        archive.extractall(checkout, filter="data")
    return checkout / "health-ai-app"


def device_command(stage, checkout):
    return [
        "node",
        "--experimental-strip-types",
        "--disable-warning=ExperimentalWarning",
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "--import",
        str(APP / "__tests__/helpers/externalNetworkGuard.cjs"),
        str(APP / "__tests__/helpers/centralMealSyncScenario.mjs"),
        str(checkout),
        stage,
    ]


def run_device(stage, owner, checkout=APP, records=(), *, date_edit=None):
    result = subprocess.run(
        device_command(stage, checkout),
        input=json.dumps(
            {"owner": owner, "records": records, "dateEdit": date_edit},
            ensure_ascii=False,
        ),
        capture_output=True,
        text=True,
        timeout=20,
        cwd=ROOT,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@contextmanager
def live_device(stage, tmp_path, checkout=APP, sync_request=None):
    with (tmp_path / f"{stage}-stderr.txt").open("w+", encoding="utf-8") as errors:
        device = subprocess.Popen(
            device_command(stage, checkout),
            cwd=ROOT,
            text=True,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=errors,
        )

        def send(payload):
            device.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
            device.stdin.flush()

        def exchange(payload):
            send(payload)
            for line in device.stdout:
                message = json.loads(line)
                if message.get("event") != "sync_request":
                    return message
                assert sync_request is not None
                send(sync_request(message["path"], message["body"]))
            errors.seek(0)
            pytest.fail(errors.read() or "device returned no response")

        try:
            yield exchange
            device.stdin.close()
            assert device.wait(timeout=10) == 0
        finally:
            if device.poll() is None:
                device.kill()
                device.wait(timeout=5)
            device.stdout.close()


def latest(server, device):
    response = bootstrap(server, device=device)
    assert response.status_code == 200, response.text
    [record] = response.json()["records"]
    return record


def accept(server, sync_operation, device):
    response = push(server, sync_operation, device=device)
    assert response.status_code == 200, response.text
    [result] = response.json()["results"]
    assert result["status"] == "accepted", result
    return result["revision"]


@pytest.mark.parametrize("stale", [False, True], ids=["linear", "compatible-stale"])
@pytest.mark.parametrize("version", ["v1", "v2", "historical-v2"])
def test_old_client_quarter_serving_keeps_names_on_a_fresh_device(
    isolated_sync, tmp_path, stale, version
):
    legacy_checkout = checkout_legacy_client(tmp_path)
    server = isolated_sync
    assert consent(server, device="seed").status_code == 200
    seed = run_device("seed" if version == "v1" else "seed-v2", server.user)
    details = NAMES if version == "v1" else V2_DETAILS
    assert seed["whole"]["kcal"] == 560
    assert seed["half"]["kcal"] == 280
    assert seed["half"]["labels"] == details
    if version == "historical-v2":
        [source] = seed["operation"]["payload"]["sources"]
        source["central_meal"]["analysis"] = "米饭、主菜和蔬菜分区摆放在同一个餐盒里。"
    assert accept(server, seed["operation"], "seed") == 1

    first = latest(server, "legacy")
    if version == "historical-v2":
        historical = run_device("restore", server.user, records=[first])
        assert historical["first"]["labels"] == V2_DETAILS
        assert historical["first"]["kcal"] == historical["first"]["dayKcal"] == 280
    legacy = run_device("legacy", server.user, legacy_checkout, [first])
    assert legacy["half"]["kcal"] == 280
    assert legacy["half"]["labels"] is None
    assert legacy["quarter"]["kcal"] == 140
    assert legacy["operation"]["base_revision"] == 1
    assert all(
        "central_meal" not in row for row in legacy["operation"]["payload"]["sources"]
    )
    if stale:
        concurrent = deepcopy(first["payload"])
        concurrent["meal"]["meal_type"] = "晚餐"
        assert (
            accept(server, operation("meal", first["entity_id"], 1, concurrent), "seed")
            == 2
        )
    revision = 3 if stale else 2
    assert accept(server, legacy["operation"], "legacy") == revision

    second = latest(server, "restore")
    fresh = run_device("restore", server.user, records=[second])
    print(
        json.dumps(
            {
                "legacySha": LEGACY_SHA,
                "format": version,
                "sourceKcal": seed["whole"]["kcal"],
                "legacyBeforeKcal": legacy["half"]["kcal"],
                "legacyAfterKcal": legacy["quarter"]["kcal"],
                "legacySourceCount": len(legacy["operation"]["payload"]["sources"]),
                "serverRevision": second["revision"],
                "serverSources": second["payload"]["sources"],
                "fresh": fresh,
            },
            ensure_ascii=False,
        )
    )
    assert second["revision"] == revision
    expected_sources = deepcopy(first["payload"]["sources"])
    if version == "historical-v2":
        del expected_sources[0]["central_meal"]["analysis"]
    assert second["payload"]["sources"] == expected_sources
    if stale:
        assert second["payload"]["meal"]["meal_type"] == "晚餐"
    assert not {
        "raw_response",
        "raw_ai_response",
        "raw_content_excerpt",
        "result_json",
    }.intersection(second["payload"]["sources"][0])
    assert fresh["first"] == fresh["afterRepeat"]
    assert fresh["first"]["names"] == ["鸡肉便当"]
    assert fresh["first"]["kcal"] == fresh["first"]["dayKcal"] == 140
    assert fresh["repeated"] is False and fresh["recognitionCalls"] == 0
    assert fresh["first"]["labels"] == details


@pytest.mark.parametrize(
    "reason", ["deleted-photo", "replaced-job", "outdated-food", "different-jpeg"]
)
@pytest.mark.parametrize("version", ["v1", "v2"])
def test_sync_does_not_restore_names_from_an_inactive_source(
    isolated_sync, reason, version
):
    assert consent(isolated_sync, device="seed").status_code == 200
    seed = run_device("seed-v2" if version == "v2" else "seed", isolated_sync.user)
    assert accept(isolated_sync, seed["operation"], "seed") == 1
    first = latest(isolated_sync, "restore")
    changed = deepcopy(first["payload"])
    if reason == "deleted-photo":
        # Sync's tombstone step marks the photo deleted, even when a client omits it.
        changed["photos"] = []
    elif reason == "replaced-job":
        changed["foods"][0]["source_job_id"] = str(uuid4())
        changed["meal"]["revision"] += 1
        changed["foods"][0]["meal_revision"] = changed["meal"]["revision"]
        changed["sources"] = []
    elif reason == "outdated-food":
        changed["meal"]["revision"] += 1
    else:
        previously = changed["photos"][0]["sha256"]
        changed["photos"][0]["sha256"] = (
            "b" if previously.startswith("a") else "a"
        ) * 64
        del changed["sources"][0]["central_meal"]
    assert (
        accept(
            isolated_sync, operation("meal", first["entity_id"], 1, changed), "legacy"
        )
        == 2
    )
    newest = latest(isolated_sync, "restore")
    assert all("central_meal" not in row for row in newest["payload"]["sources"])
    if reason == "deleted-photo":
        assert newest["payload"]["photos"][0]["status"] == "deleted"
    restored = run_device("restore", isolated_sync.user, records=[newest])
    assert restored["first"]["labels"] is None
    assert restored["first"]["kcal"] == (None if reason == "outdated-food" else 280)
    print(
        json.dumps(
            {
                "format": version,
                "inactiveSource": reason,
                "restored": restored["first"],
            },
            ensure_ascii=False,
        )
    )


@pytest.mark.parametrize(
    "stale_labels", [False, True], ids=["omitted", "stale-included"]
)
def test_same_photo_id_with_new_jpeg_retires_restored_v2_labels(
    isolated_sync, stale_labels
):
    server = isolated_sync
    assert consent(server, device="seed").status_code == 200
    seed = run_device("seed-v2-quarter", server.user)
    assert seed["quarter"]["kcal"] == 140 and seed["quarter"]["labels"] == V2_DETAILS
    assert accept(server, seed["operation"], "seed") == 1
    first = latest(server, "device")

    swapped = deepcopy(first["payload"])
    photo = swapped["photos"][0]
    [source] = swapped["sources"]
    old_sha = photo["sha256"]
    replacement_bytes = (
        ROOT / "backend/tests/fixtures/tomato-with-egg.jpg"
    ).read_bytes()
    digest = sha256(replacement_bytes).hexdigest()
    assert old_sha != digest
    photo["sha256"] = digest
    photo["byte_size"] = len(replacement_bytes)
    if not stale_labels:
        del source["central_meal"]
    assert (
        accept(server, operation("meal", first["entity_id"], 1, swapped), "replace")
        == 2
    )
    second = latest(server, "device")
    assert second["payload"]["photos"][0]["id"] == first["payload"]["photos"][0]["id"]
    assert second["payload"]["photos"][0]["sha256"] == digest
    assert second["payload"]["sources"][0]["id"] == source["id"]
    existing = run_device("photo-replacement", server.user, records=[first, second])
    outgoing = existing["operation"]
    assert outgoing["base_revision"] == 2
    assert outgoing["payload"]["meal"]["meal_type"] == "晚餐"
    assert outgoing["payload"]["photos"][0]["sha256"] == digest
    assert accept(server, outgoing, "device") == 3
    third = latest(server, "fresh")
    fresh = run_device("restore", server.user, records=[third])
    print(
        json.dumps(
            {
                "submittedStaleLabels": stale_labels,
                "oldSha256": old_sha,
                "newSha256": digest,
                "sourceId": source["id"],
                "existingBefore": existing["first"],
                "existingAfter": existing["after"],
                "replayedOnExisting": existing["repeated"],
                "outboxSources": outgoing["payload"]["sources"],
                "latestSources": third["payload"]["sources"],
                "fresh": fresh,
            },
            ensure_ascii=False,
        )
    )
    assert existing["photo"]["sha256"] == digest
    assert existing["first"]["labels"] == V2_DETAILS
    assert (
        existing["repeated"] is False and existing["after"] == existing["afterRepeat"]
    )
    assert fresh["repeated"] is False and fresh["first"] == fresh["afterRepeat"]
    for result in (existing["after"], fresh["first"]):
        assert result == {
            "names": ["鸡肉便当"],
            "kcal": 140,
            "dayKcal": 140,
            "labels": None,
        }
    for snapshot in (second["payload"], outgoing["payload"], third["payload"]):
        assert all("central_meal" not in row for row in snapshot["sources"])
        assert '"raw_response"' not in json.dumps(snapshot)


def test_source_meal_type_writeback_preserves_cloud_photo_and_retires_lagged_labels(
    isolated_sync, tmp_path
):
    server = isolated_sync
    assert consent(server, device="source").status_code == 200
    with live_device("seed-v2-quarter-writeback", tmp_path) as source:
        initial = source({"owner": server.user})
        assert initial["whole"]["kcal"] == 560 and initial["quarter"]["kcal"] == 140
        assert initial["quarter"]["labels"] == V2_DETAILS
        assert accept(server, initial["operation"], "source") == 1
        first = latest(server, "lagging")
        with live_device("skip-photo-replacement-version", tmp_path) as lagging:
            lagged_before = lagging({"owner": server.user, "records": [first]})
            assert (
                lagged_before["revision"] == 1
                and lagged_before["first"]["labels"] == V2_DETAILS
            )
            replacement = deepcopy(first["payload"])
            [photo] = replacement["photos"]
            sha_a = photo["sha256"]
            jpeg = ROOT / "backend/tests/fixtures/tomato-with-egg.jpg"
            sha_b = sha256(jpeg.read_bytes()).hexdigest()
            with Image.open(jpeg) as image:
                width, height = image.size
            assert sha_a != sha_b
            photo.update(
                sha256=sha_b, byte_size=jpeg.stat().st_size, width=width, height=height
            )
            assert (
                accept(
                    server,
                    operation("meal", first["entity_id"], 1, replacement),
                    "replacement",
                )
                == 2
            )
            second = latest(server, "source")
            [server_photo] = second["payload"]["photos"]
            assert server_photo == photo
            assert all(
                "central_meal" not in row for row in second["payload"]["sources"]
            )

            existing = source({"first": first, "replacement": second})
            writeback = existing["operation"]
            assert (
                writeback["base_revision"] == 2
                and writeback["payload"]["meal"]["meal_type"] == "晚餐"
            )
            assert accept(server, writeback, "source") == 3
            third = latest(server, "lagging")
            lagged = lagging({"replacement": third})
            lagged_writeback = lagged["operation"]
            assert lagged_writeback["base_revision"] == 3
            assert lagged_writeback["payload"]["meal"]["meal_type"] == "早餐"
            assert accept(server, lagged_writeback, "lagging") == 4
    fourth = latest(server, "fresh")
    fresh = run_device("restore", server.user, records=[fourth])
    print(
        json.dumps(
            {
                "case": "source-meal-type-writeback",
                "sha_a": sha_a,
                "sha_b": sha_b,
                "source_local": existing["photo"],
                "source_local_file_sha": existing["localFileSha"],
                "source_outbox_photo": writeback["payload"]["photos"][0],
                "cloud_after_source": third["payload"]["photos"][0],
                "source_raw_retained": existing["rawRetained"],
                "source_after": existing["after"],
                "lagging_from_revision": lagged_before["revision"],
                "lagging_to_revision": third["revision"],
                "lagging_outbox_photo": lagged_writeback["payload"]["photos"][0],
                "lagging_outbox_sources": lagged_writeback["payload"]["sources"],
                "lagging_after": lagged["after"],
                "cloud_after_lagging": fourth["payload"]["photos"][0],
                "cloud_after_lagging_sources": fourth["payload"]["sources"],
                "fresh": fresh,
            },
            ensure_ascii=False,
        )
    )
    assert existing["photo"]["status"] == "local_saved"
    assert existing["photo"]["sha256"] == existing["localFileSha"] == sha_a
    assert existing["rawRetained"] and existing["recognitionCalls"] == 1
    assert (
        writeback["payload"]["photos"] == third["payload"]["photos"] == [server_photo]
    )
    for snapshot in (
        writeback["payload"],
        third["payload"],
        lagged_writeback["payload"],
        fourth["payload"],
    ):
        [outgoing_photo] = snapshot["photos"]
        assert {
            key: value for key, value in outgoing_photo.items() if key != "status"
        } == {key: value for key, value in server_photo.items() if key != "status"}
        assert all("central_meal" not in row for row in snapshot["sources"])
        assert '"raw_response"' not in json.dumps(snapshot)
    for device in (existing, lagged):
        assert device["first"]["labels"] == V2_DETAILS
        assert device["repeated"] is False and device["after"] == device["afterRepeat"]
        assert device["after"] == {
            "names": ["鸡肉便当"],
            "kcal": 140,
            "dayKcal": 140,
            "labels": None,
        }
    assert (
        fresh["repeated"] is False
        and fresh["first"] == fresh["afterRepeat"] == lagged["after"]
    )


@pytest.mark.parametrize("edit", ["meal-type", "record-date"])
def test_v22_cached_photo_writeback_preserves_cloud_replacement(
    isolated_sync, tmp_path, edit
):
    server = isolated_sync
    assert consent(server, device="source").status_code == 200
    auth = headers(server.tokens)
    jpeg_a = ROOT / "backend/ops/m3b1/synthetic-meal.jpg"
    jpeg_b = ROOT / "backend/tests/fixtures/tomato-with-egg.jpg"
    legacy_checkout = checkout_legacy_client(tmp_path)
    downloads = []

    def download(path, body):
        assert path == "/v1/sync/photos/download"
        response = server.client.post(path, headers=auth, json=body)
        assert response.status_code == 200, response.text
        downloads.append({"sha256": body["sha256"], "offset": body["offset"]})
        return response.json()

    with ExitStack() as stack:
        source = stack.enter_context(live_device("seed-v2-quarter-origin", tmp_path))
        with Image.open(jpeg_a) as image:
            width, height = image.size
        seed = source(
            {
                "owner": server.user,
                "photo": {"path": str(jpeg_a), "width": width, "height": height},
                "initialMealType": "午餐" if edit == "record-date" else None,
            }
        )
        assert (
            seed["quarter"]["labels"] == V2_DETAILS and seed["quarter"]["kcal"] == 140
        )
        assert accept(server, seed["operation"], "source") == 1
        first = latest(server, "legacy-v22-photo-writeback")
        date_edit = None
        expected_v22 = {"meal_type": "晚餐"}
        if edit == "record-date":
            original = first["payload"]["meal"]
            previous_day = (
                date.fromisoformat(original["statistics_date"]) - timedelta(days=1)
            ).isoformat()
            date_edit = {
                "selectedDate": previous_day,
                "minDate": previous_day,
                "today": original["statistics_date"],
            }
            expected_v22 = {
                "meal_type": "午餐",
                "statistics_date": previous_day,
                "captured_at_utc": original["captured_at_utc"] - 86_400_000,
                "local_tz_offset_min": original["local_tz_offset_min"],
            }
        restore = {"owner": server.user, "records": [first], "dateEdit": date_edit}
        [photo_a] = first["payload"]["photos"]
        data_a = jpeg_a.read_bytes()
        assert photo_a["sha256"] == sha256(data_a).hexdigest()
        server.photo_receipt = server.client.get(
            "/v1/sync/consent", headers=auth
        ).json()["photo_receipt"]
        transfer = {
            "device_id": "source",
            "generation": 1,
            "meal_id": first["entity_id"],
            "photo_id": photo_a["id"],
            "sha256": photo_a["sha256"],
            "byte_size": photo_a["byte_size"],
        }
        uploaded = upload(server, transfer, data_a)
        assert uploaded.status_code == 200 and uploaded.json()["complete"], (
            uploaded.text
        )

        legacy = stack.enter_context(
            live_device(
                "legacy-v22-photo-writeback", tmp_path, legacy_checkout, download
            )
        )
        cached = legacy(restore)
        assert (
            cached["schemaVersion"] == 22
            and cached["downloaded"]["status"] == "local_saved"
        )
        assert (
            cached["localFileSha"]
            == cached["downloaded"]["sha256"]
            == photo_a["sha256"]
        )
        assert downloads == [{"sha256": photo_a["sha256"], "offset": 0}]
        lagging = stack.enter_context(
            live_device("skip-photo-replacement-version", tmp_path)
        )
        lagged_before = lagging(restore)
        assert lagged_before["schemaVersion"] >= 23
        assert (
            lagged_before["revision"] == 1
            and lagged_before["first"]["labels"] == V2_DETAILS
        )

        replacement = deepcopy(first["payload"])
        [photo_b] = replacement["photos"]
        with Image.open(jpeg_b) as image:
            width, height = image.size
        photo_b.update(
            sha256=sha256(jpeg_b.read_bytes()).hexdigest(),
            byte_size=jpeg_b.stat().st_size,
            width=width,
            height=height,
        )
        assert photo_b["id"] == photo_a["id"] and photo_b["sha256"] != photo_a["sha256"]
        assert (
            accept(
                server,
                operation("meal", first["entity_id"], 1, replacement),
                "replacement",
            )
            == 2
        )
        pulled = pull(server, cursor=1, device="legacy-v22-photo-writeback")
        assert pulled.status_code == 200
        [second] = pulled.json()["changes"]
        assert second["revision"] == 2 and second["payload"]["photos"] == [photo_b]
        legacy_edit = legacy({"replacement": second})
        v22_outbox = legacy_edit["operation"]
        assert (
            v22_outbox["base_revision"] == 2
            and legacy_edit["photo"]["sha256"]
            == legacy_edit["localFileSha"]
            == photo_a["sha256"]
        )
        assert legacy_edit["recognitionCalls"] == 0 and not legacy_edit["repeated"]
        assert legacy_edit["after"] == legacy_edit["afterRepeat"]
        assert legacy_edit["after"]["kcal"] == 140
        assert v22_outbox["payload"]["photos"] == [photo_a]
        assert v22_outbox["payload"]["meal"] == second["payload"]["meal"] | expected_v22
        assert accept(server, v22_outbox, "legacy-v22-photo-writeback") == 3
        replay = push(server, v22_outbox, device="legacy-v22-photo-writeback")
        assert replay.status_code == 200, replay.text
        [duplicate] = replay.json()["results"]
        assert (duplicate["status"], duplicate["revision"]) == ("duplicate", 3)
        third = latest(server, "lagging")
        assert third["revision"] == 3
        assert third["payload"]["meal"] == v22_outbox["payload"]["meal"]
        lagged = lagging({"replacement": third})
        v23_outbox = lagged["operation"]
        assert (
            v23_outbox["base_revision"] == 3
            and v23_outbox["payload"]["meal"]["meal_type"] == "早餐"
        )
        assert accept(server, v23_outbox, "lagging") == 4
        fourth = latest(server, "fresh")
        fresh = run_device(
            "restore", server.user, records=[fourth], date_edit=date_edit
        )
        origin = source({"inspect": True})

    print(
        json.dumps(
            {
                "case": f"v22-download-and-{edit}",
                "schema_v22": cached["schemaVersion"],
                "schema_v23": lagged_before["schemaVersion"],
                "downloads": downloads,
                "photo_a": photo_a,
                "photo_b": photo_b,
                "source": origin,
                "v22_cached_file_sha": cached["localFileSha"],
                "v22_after_file_sha": legacy_edit["localFileSha"],
                "v22_writeback_base": v22_outbox["base_revision"],
                "v22_outbox_photo": v22_outbox["payload"]["photos"][0],
                "v22_duplicate_revision": duplicate["revision"],
                "v22_after_edit": legacy_edit.get("edited"),
                "after_v22": third["payload"],
                "lagging_from": lagged_before["revision"],
                "lagging_to": third["revision"],
                "lagged": lagged,
                "after_v23": fourth["payload"],
                "fresh": fresh,
            },
            ensure_ascii=False,
        )
    )
    assert origin == {
        "rawRetained": True,
        "localFileSha": photo_a["sha256"],
        "recognitionCalls": 1,
    }
    assert third["payload"]["photos"] == [photo_b]
    assert fourth["payload"]["meal"] == third["payload"]["meal"] | {"meal_type": "早餐"}
    for snapshot in (third["payload"], v23_outbox["payload"], fourth["payload"]):
        [descriptor] = snapshot["photos"]
        assert descriptor | {"status": photo_b["status"]} == photo_b
        assert all("central_meal" not in row for row in snapshot["sources"])
        assert '"raw_response"' not in json.dumps(snapshot)
    assert not lagged["repeated"] and not fresh["repeated"]
    day_totals = {"kcal": 140, "dayKcal": 140}
    if date_edit:
        assert legacy_edit["after"]["dayKcal"] == 0
        assert legacy_edit["after"]["oldDayKcal"] == 140
        assert legacy_edit["after"]["oldDayHasMeal"]
        day_totals |= {
            "statisticsDate": expected_v22["statistics_date"],
            "capturedAtUtc": expected_v22["captured_at_utc"],
            "oldDayKcal": 0,
            "oldDayHasMeal": False,
        }
        assert {key: legacy_edit["edited"][key] for key in day_totals} == day_totals
    else:
        assert legacy_edit["after"]["dayKcal"] == 140
    assert (
        lagged["after"]
        == lagged["afterRepeat"]
        == fresh["first"]
        == fresh["afterRepeat"]
        == {"names": ["鸡肉便当"], "labels": None} | day_totals
    )


def test_cached_photo_history_keeps_intake_edits_and_real_photo_changes(isolated_sync):
    server = isolated_sync
    assert consent(server).status_code == 200
    seed = run_device("seed-v2-quarter", server.user)
    assert accept(server, seed["operation"], "source") == 1
    first = latest(server, "restore")
    entity_id = first["entity_id"]
    [photo_a] = first["payload"]["photos"]
    changed = deepcopy(first["payload"])
    [photo_b] = changed["photos"]
    photo_b["sha256"] = "b" * 64
    changed["meal"]["meal_type"] = "午餐"
    assert accept(server, operation("meal", entity_id, 1, changed), "replacement") == 2
    second = latest(server, "restore")
    assert second["payload"]["photos"] == [photo_b]

    concurrent = deepcopy(second["payload"])
    [photo_c] = concurrent["photos"]
    photo_c["sha256"] = "c" * 64
    assert (
        accept(server, operation("meal", entity_id, 2, concurrent), "replacement") == 3
    )
    stale_intake_edit = deepcopy(second["payload"])
    stale_intake_edit["photos"] = [photo_a]
    stale_intake_edit["sources"] = first["payload"]["sources"]
    stale_intake_edit["foods"][0]["intake_ratio"] = 0.5
    assert (
        accept(server, operation("meal", entity_id, 2, stale_intake_edit), "cached")
        == 4
    )
    after_intake = latest(server, "restore")
    assert after_intake["payload"]["photos"] == [photo_c]
    assert after_intake["payload"]["foods"][0]["intake_ratio"] == 0.5
    assert all("central_meal" not in row for row in after_intake["payload"]["sources"])

    # A photo-only change can deliberately restore a descriptor already in history.
    photo_only = deepcopy(after_intake["payload"])
    photo_only["photos"] = [photo_a]
    assert (
        accept(server, operation("meal", entity_id, 4, photo_only), "replacement") == 5
    )
    assert latest(server, "restore")["payload"]["photos"] == [photo_a]

    delete_cached = deepcopy(photo_only)
    delete_cached["meal"]["meal_type"] = "晚餐"
    delete_cached["photos"] = [{**photo_b, "status": "deleted"}]
    assert accept(server, operation("meal", entity_id, 5, delete_cached), "cached") == 6
    deleted = latest(server, "restore")["payload"]
    assert deleted["photos"][0]["status"] == "deleted"
    assert (
        deleted["meal"]["meal_type"] == "晚餐"
        and deleted["foods"][0]["intake_ratio"] == 0.5
    )
    print(
        json.dumps(
            {
                "case": "photo-cache-controls",
                "fresh_replacement": "accepted",
                "stale_intake_edit": "accepted",
                "concurrent_sha_retained": photo_c["sha256"],
                "portion": deleted["foods"][0]["intake_ratio"],
                "photo_only_reuses_historical_sha": photo_a["sha256"],
                "tombstone": deleted["photos"][0]["status"],
                "meal_type": deleted["meal"]["meal_type"],
            },
            ensure_ascii=False,
        )
    )


def test_old_record_without_central_meal_still_restores(isolated_sync, tmp_path):
    legacy_checkout = checkout_legacy_client(tmp_path)
    assert consent(isolated_sync, device="seed-legacy").status_code == 200
    seed = run_device("seed-legacy", isolated_sync.user, legacy_checkout)
    assert seed["whole"]["kcal"] == 195
    assert accept(isolated_sync, seed["operation"], "seed-legacy") == 1
    record = latest(isolated_sync, "restore")
    assert all("central_meal" not in row for row in record["payload"]["sources"])
    fresh = run_device("restore", isolated_sync.user, records=[record])
    assert fresh["first"] == {
        "names": ["米饭"],
        "kcal": 97.5,
        "dayKcal": 97.5,
        "labels": None,
    }
    assert fresh["afterRepeat"] == fresh["first"]
    print(json.dumps({"legacyRecord": fresh["first"]}, ensure_ascii=False))


def test_omitted_labels_on_an_existing_source_respect_the_sync_size_limit(
    isolated_sync,
):
    assert consent(isolated_sync, device="seed").status_code == 200
    seed = run_device("seed", isolated_sync.user)
    assert accept(isolated_sync, seed["operation"], "seed") == 1
    first = latest(isolated_sync, "legacy")
    changed = deepcopy(first["payload"])
    del changed["sources"][0]["central_meal"]
    changed["foods"][0]["intake_ratio"] = 0.25

    maximal = {**changed, "padding": ""}
    size = len(json.dumps(maximal, ensure_ascii=False, separators=(",", ":")).encode())
    maximal["padding"] = "x" * (MAX_PAYLOAD_BYTES - size)
    response = push(
        isolated_sync,
        operation("meal", first["entity_id"], 1, maximal),
        device="legacy",
    )
    assert response.status_code == 422
    assert latest(isolated_sync, "legacy") == first

    assert (
        accept(
            isolated_sync, operation("meal", first["entity_id"], 1, changed), "legacy"
        )
        == 2
    )
    newest = latest(isolated_sync, "restore")
    assert newest["payload"]["sources"] == first["payload"]["sources"]
    assert newest["payload"]["foods"][0]["intake_ratio"] == 0.25
