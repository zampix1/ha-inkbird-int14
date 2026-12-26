"""Last usable INT-14-BW target reports, independent of the writable settings."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from homeassistant.helpers.storage import Store

_LOGGER = logging.getLogger(__name__)
_BOUNDS = {"high": ("high",), "low": ("low",), "range": ("low", "high")}


def _iso(epoch: int) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat()


def _valid(record: Any, probe: int, now: int) -> bool:
    if not isinstance(record, dict):
        return False
    mode, epoch = record.get("mode"), record.get("epoch")
    if not isinstance(mode, str) or mode not in _BOUNDS or type(epoch) is not int or not 0 < epoch <= now:
        return False
    if record.get("source") not in ("ble_ff02", f"lan_dp{121 + probe}", f"cloud_dp{121 + probe}"):
        return False
    if record.keys() != {"source", "epoch", "mode", *_BOUNDS[mode]}:
        return False
    if any(type(record[k]) is not int or not 320 <= record[k] <= 5720 for k in _BOUNDS[mode]):
        return False
    return mode != "range" or record["low"] <= record["high"]


class TargetHistory:
    """Keep the two bounds of a range together. Never restore into live data."""

    def __init__(self, address: str) -> None:
        self._address = address.upper()
        self._store: Store | None = None
        self._pending = False
        self._last: dict[int, dict[str, Any]] = {}
        self._reports: dict[int, dict[str, Any]] = {}

    async def async_load(self, store: Store, now: int) -> None:
        try:
            data = await store.async_load()
        except Exception as exc:  # noqa: BLE001
            # Do not overwrite an unreadable or newer store on the next poll.
            _LOGGER.warning("Target history unavailable (%s); continuing in memory", type(exc).__name__)
            return
        self._store = store
        if not isinstance(data, dict) or data.get("address") != self._address or not isinstance(data.get("probes"), dict):
            return
        for probe in range(1, 5):
            record = data["probes"].get(str(probe))
            if _valid(record, probe, now):
                self._last[probe] = record.copy()

    def _snapshot(self) -> dict[str, Any]:
        self._pending = False
        return {"address": self._address, "probes": {str(k): v.copy() for k, v in self._last.items()}}

    async def async_flush(self) -> None:
        if self._store is not None and self._pending:
            try:
                await self._store.async_save(self._snapshot())
            except Exception as exc:  # noqa: BLE001
                _LOGGER.warning("Cannot save target history on unload (%s)", type(exc).__name__)

    def observe(self, frame: dict[str, Any], now: int) -> None:
        probe, source = frame["probe"], frame["transport"]
        cloud = source.startswith("cloud_")
        epoch = frame.get("sample_epoch") if cloud else now
        mode = frame["mode_name"]
        record = {"source": source, "epoch": epoch, "mode": mode}
        for kind in _BOUNDS.get(mode, ()):
            record[kind] = frame[f"target_{kind}_f_tenths"]
        valid = -1 <= frame["food_index"] <= 32 and _valid(record, probe, now)
        if not cloud:
            self._reports[probe] = {
                "target_status": "station" if valid else "invalid",
                "target_source": source,
                "target_observed_at": _iso(now),
            }
        if not valid:
            return
        previous = self._last.get(probe)
        if previous and (epoch < previous["epoch"] or (epoch == previous["epoch"] and (cloud or previous == record))):
            return
        self._last[probe] = record
        if self._store is not None and not self._pending:
            self._pending = True
            self._store.async_delay_save(self._snapshot, 5)

    def unconfirmed(self, probe: int) -> None:
        self._reports[probe] = {"target_status": "unconfirmed"}

    def last_attributes(self, probe: int, kind: str) -> dict[str, Any]:
        record = self._last.get(probe)
        if not record or kind not in record:
            return {}
        return {
            "last_valid_at": _iso(record["epoch"]),
            "last_valid_source": record["source"],
            "last_valid_mode": record["mode"],
            "last_valid_f": record[kind] / 10,
            "last_valid_c": round((record[kind] - 320) / 18, 1),
        }

    def attributes(self, probe: int, kind: str) -> dict[str, Any]:
        return {**self._reports.get(probe, {"target_status": "not_read"}), **self.last_attributes(probe, kind)}

    def value(self, probe: int, kind: str) -> float | None:
        tenths = self._last.get(probe, {}).get(kind)
        return tenths / 10 if tenths is not None else None

    def confirmed(self, probe: int) -> bool:
        return self._reports.get(probe, {}).get("target_status") == "station"
