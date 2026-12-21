"""Aktiveringsordet "Hey Jarvis" via appen openWakeWord på samme Home Assistant.

Lyden forlader ikke huset, før ordet er hørt. Protokollen er Wyoming: én JSON-linje, evt. efterfulgt af rå lyd.
"""
import asyncio
import json
import logging
import os
import time

log = logging.getLogger("jwc.wake")
HOST, PORT = os.getenv("JWC_WAKE", "core-openwakeword:10400").rsplit(":", 1)
AUDIO = {"rate": 16000, "width": 2, "channels": 1}
_model: tuple[str | None, float] = (None, 0.0)


async def _write(w: asyncio.StreamWriter, kind: str, data: dict | None = None, payload: bytes = b"") -> None:
    head = {"type": kind, "data": data or {}}
    if payload:
        head["payload_length"] = len(payload)
    w.write(json.dumps(head).encode() + b"\n" + payload)
    await w.drain()


async def _read(r: asyncio.StreamReader) -> tuple[str, dict]:
    line = await r.readline()
    if not line:
        raise ConnectionError("openWakeWord lukkede forbindelsen")
    head = json.loads(line)
    data = head.get("data") or {}
    if head.get("data_length"):
        data |= json.loads(await r.readexactly(head["data_length"]))
    if head.get("payload_length"):
        await r.readexactly(head["payload_length"])
    return head["type"], data


async def _open():
    return await asyncio.wait_for(asyncio.open_connection(HOST, int(PORT), limit=1 << 20), 4)


async def model() -> str | None:
    """Navnet på Jarvis-modellen, eller None hvis openWakeWord ikke er der."""
    global _model
    if time.time() - _model[1] < (600 if _model[0] else 20):
        return _model[0]
    name = None
    try:
        r, w = await _open()
        try:
            await _write(w, "describe")
            async with asyncio.timeout(4):
                while (msg := await _read(r))[0] != "info":
                    pass
            names = [m["name"] for p in msg[1].get("wake") or [] for m in p.get("models") or []]
            name = next((n for n in names if "jarvis" in n.lower()), None)
        finally:
            w.close()
    except (OSError, TimeoutError, ValueError, KeyError) as err:
        log.info("openWakeWord svarer ikke: %s", err or type(err).__name__)
    _model = (name, time.time())
    return name


async def detect(chunks, on_wake) -> None:
    """Sender lydstykker videre og kalder on_wake, hver gang ordet høres."""
    name = await model()
    if not name:
        raise ConnectionError("openWakeWord svarer ikke")
    r, w = await _open()

    async def start():
        await _write(w, "detect", {"names": [name]})
        await _write(w, "audio-start", {**AUDIO, "timestamp": 0})

    async def hear():
        while True:
            kind, _ = await _read(r)
            if kind == "detection":
                await on_wake()

    try:
        await start()
        ears = asyncio.create_task(hear())
        try:
            async for pcm in chunks:
                if ears.done():
                    break
                await _write(w, "audio-chunk", {**AUDIO, "timestamp": 0}, pcm)
        finally:
            ears.cancel()
            await asyncio.gather(ears, return_exceptions=True)
    finally:
        w.close()
