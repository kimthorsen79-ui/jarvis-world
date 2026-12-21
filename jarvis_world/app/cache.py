"""Cache med ét samtidigt opslag pr. nøgle, pause efter fejl og gamle data som nødløsning.

Alle svar bærer hentetidspunkt og 'stale', så brugerfladen kan vise datakvaliteten.
"""
import asyncio
import json
import logging
import time
from collections import OrderedDict
from pathlib import Path
from typing import Awaitable, Callable

log = logging.getLogger("jwc.cache")


class SourceError(Exception):
    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class Cache:
    def __init__(self, disk: Path | None = None, max_items: int = 400):
        self.items: OrderedDict[str, dict] = OrderedDict()
        self.locks: dict[str, asyncio.Lock] = {}
        self.cooldown: dict[str, tuple[float, str]] = {}
        self.disk = disk
        self.max_items = max_items
        self.health: dict[str, dict] = {}
        if disk:
            disk.mkdir(parents=True, exist_ok=True)

    def _file(self, key: str) -> Path:
        return self.disk / ("".join(c if c.isalnum() else "_" for c in key) + ".json")

    async def get(self, key: str, ttl: float, fetch: Callable[[], Awaitable[object]], *,
                  source: str, persist: bool = False, max_stale: float = 86400) -> dict:
        lock = self.locks.setdefault(key, asyncio.Lock())
        async with lock:
            now = time.time()
            item = self.items.get(key)
            if item is None and persist and self.disk and self._file(key).exists():
                try:
                    item = json.loads(self._file(key).read_text("utf-8"))
                    self.items[key] = item
                except (ValueError, OSError):
                    item = None
            if item and now - item["fetched_at"] < ttl:
                self.items.move_to_end(key)
                return {**item, "stale": False}
            error = None
            until, why = self.cooldown.get(source, (0, ""))
            if now < until:
                error = why
            else:
                try:
                    data = await fetch()
                    item = {"data": data, "fetched_at": time.time(), "source": source}
                    self.items[key] = item
                    self.items.move_to_end(key)
                    self.cooldown.pop(source, None)
                    self.health[source] = {"ok": True, "at": item["fetched_at"], "error": None}
                    if persist and self.disk:
                        tmp = self._file(key).with_suffix(".tmp")
                        tmp.write_text(json.dumps(item), "utf-8")
                        tmp.replace(self._file(key))
                    while len(self.items) > self.max_items:
                        old, _ = self.items.popitem(last=False)
                        self.locks.pop(old, None)
                    return {**item, "stale": False}
                except Exception as err:  # netværk, HTTP og format behandles ens
                    error = str(err) or type(err).__name__
                    pause = getattr(err, "retry_after", None) or 20
                    self.cooldown[source] = (time.time() + min(max(pause, 5), 3600), error)
                    prev = self.health.get(source, {})
                    self.health[source] = {"ok": False, "at": prev.get("at"), "error": error}
                    log.warning("%s: %s", source, error)
            if item and now - item["fetched_at"] < max_stale:
                return {**item, "stale": True, "error": error}
            raise SourceError(error or "ukendt fejl")
