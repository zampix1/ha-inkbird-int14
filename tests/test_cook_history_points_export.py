"""Pass real Manager.read / archived Engine.sample output to the dashboard CSV writer."""

import csv
import io
import json
import subprocess
from pathlib import Path

from test_cook_backend import boundary
from test_cook_sessions import device


def test_archived_physical_points_cross_the_python_javascript_boundary():
    points = {"food_1": (0, 999), "food_2": (65, 998), "food_3": (40, 100), "ambient": (90, 997)}
    descriptors = [{"id": sid, "group": "ambient" if sid == "ambient" else "food", "entity": f"sensor.private_{sid}"} for sid in points]
    states = {
        d["entity"]: (str(points[d["id"]][0]), {"temperature_update_epoch": points[d["id"]][1], "unit_of_measurement": "°C"})
        for d in descriptors
    }
    hass, ns = boundary(states)
    manager = ns["Manager"](hass)
    probe = device("fixture", "int14s_bw")
    probe["layout"] = [{**probe["layout"][0], "temperature_sensors": descriptors}]
    manager.engine.discover([probe])
    manager.engine.configure("fixture", "1", {"food_sensor": "food_2", "target": 70, "armed": True}, 1000)
    manager.engine.tick(manager.read(), 1000)
    sid = manager.engine.data["devices"]["fixture"]["session"]
    stored = manager.engine.histories[sid]["samples"][-1]
    channel = stored["channels"]["1"]
    assert channel["food_sensor"] == "food_2" and channel["temperature"] == 65
    assert channel["sensor_readings"] == {sid: {"value": value, "epoch": epoch} for sid, (value, epoch) in points.items()}

    script = """
        import {readFileSync} from 'node:fs';
        import {csv,historyTracks} from './www/inkbird-int/inkbird-cook-session.mjs';
        const history=JSON.parse(readFileSync(0,'utf8'));
        process.stdout.write(JSON.stringify({csv:csv(history),series:Object.fromEntries(
          historyTracks(history).map(t=>[t.id,t.points[0].y]))}));
    """
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=Path(__file__).resolve().parents[1] / "examples/cook_control",
        input=json.dumps({"samples": [stored]}),
        capture_output=True,
        text=True,
        check=True,
    )
    assert "private_" not in result.stdout
    exported = json.loads(result.stdout)
    [row] = csv.DictReader(io.StringIO(exported["csv"]))
    assert [row[k] for k in ("channel", "food_sensor", "temperature_c", "food_2_c", "food_3_c", "food_3_epoch_s", "chamber_c")] == [
        "1",
        "food_2",
        "65",
        "65",
        "40",
        "100",
        "90",
    ]
    assert exported["series"] == {"food_1": 0, "food_2": 65, "food_3": None, "ambient": 90}
