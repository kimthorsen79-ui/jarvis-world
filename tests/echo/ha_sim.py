"""Rigtig Home Assistant Core i sandkassen: samme sætning gennem hele Assist-forløbet og direkte til agenten.

Kræver Python 3.14 med homeassistant==2026.12.3. Tale ind og ud er stubbe; samtaleagenten og pipelinen er de rigtige.
"""
import asyncio, json, logging, os, sys, tempfile, time, wave, io
from pathlib import Path
from types import MappingProxyType
import homeassistant  # skal indlæses før httpx
import httpx


os.environ["ANTHROPIC_BASE_URL"] = "http://127.0.0.1:8200"
CFG = Path(tempfile.mkdtemp())
(CFG / "configuration.yaml").write_text("""
homeassistant: {name: Test, language: da, country: DK, latitude: 55.1, longitude: 14.7, elevation: 1, unit_system: metric, time_zone: Europe/Copenhagen}
conversation:
assist_pipeline:
stt:
tts:
input_boolean: {kaelder: {name: Kælderlys}}
""")


def stubs():
    from homeassistant.components import stt, tts
    class Ear(stt.SpeechToTextEntity):
        _attr_name, _attr_unique_id, text = "sim", "sim", ""
        supported_languages = ["da-DK", "da"]; supported_formats = [stt.AudioFormats.WAV]; supported_codecs = [stt.AudioCodecs.PCM]
        supported_bit_rates = [stt.AudioBitRates.BITRATE_16]; supported_sample_rates = [stt.AudioSampleRates.SAMPLERATE_16000]; supported_channels = [stt.AudioChannels.CHANNEL_MONO]
        async def async_process_audio_stream(self, metadata, stream):
            async for _ in stream: pass
            return stt.SpeechResult(self.text, stt.SpeechResultState.SUCCESS)

    class Mouth(tts.TextToSpeechEntity):
        _attr_name, _attr_unique_id, said, broken = "sim", "sim", [], False
        _attr_default_language, _attr_supported_languages, _attr_supported_options = "da-DK", ["da-DK", "da"], ["voice"]
        async def async_get_tts_audio(self, message, language, options):
            self.said.append(message)
            if self.broken: return None, None
            b = io.BytesIO(); w = wave.open(b, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(bytes(3200)); w.close(); return "wav", b.getvalue()
    return Ear(), Mouth()


async def main():
    from homeassistant import bootstrap, runner
    from homeassistant.config_entries import ConfigEntry, ConfigSubentryData
    from homeassistant.core import Context
    from homeassistant.components import stt
    logging.disable(logging.CRITICAL)
    hass = await bootstrap.async_setup_hass(runner.RuntimeConfig(config_dir=str(CFG), skip_pip=True))
    await hass.async_start(); await hass.async_block_till_done()
    from homeassistant.components import conversation, tts, assist_pipeline
    from homeassistant.components.homeassistant.exposed_entities import async_expose_entity
    from homeassistant.components.assist_pipeline import pipeline as pl
    ear, mouth = stubs(); await hass.data["stt"].async_add_entities([ear]); await hass.data["tts"].async_add_entities([mouth])
    async_expose_entity(hass, "conversation", "input_boolean.kaelder", True)
    sub = ConfigSubentryData(data=MappingProxyType({"recommended": True, "llm_hass_api": ["assist"], "prompt": "Du er JARVIS. Svar på dansk."}), subentry_type="conversation", title="Jarvis", unique_id=None)
    entry = ConfigEntry(version=2, minor_version=5, domain="anthropic", title="Claude", data={"api_key": "syntetisk"}, source="user", options={}, unique_id=None, subentries_data=[sub], discovery_keys=MappingProxyType({}))
    await hass.config_entries.async_add(entry); await hass.async_block_till_done()
    agent = next(s.entity_id for s in hass.states.async_all("conversation") if s.entity_id != "conversation.home_assistant")
    store = hass.data[pl.KEY_ASSIST_PIPELINE].pipeline_store if hasattr(pl, "KEY_ASSIST_PIPELINE") else hass.data["assist_pipeline"].pipeline_store

    async def make(engine, local):
        return (await store.async_create_item({"name": f"{engine}-{local}", "language": "da", "conversation_engine": engine, "conversation_language": "da", "stt_engine": "stt.sim", "stt_language": "da-DK",
                "tts_engine": "tts.sim", "tts_language": "da-DK", "tts_voice": None, "wake_word_entity": None, "wake_word_id": None, "prefer_local_intents": local})).id
    pipes = {"claude": await make(agent, False), "claude+lokal": await make(agent, True), "kun lokal": await make("conversation.home_assistant", False)}

    async def dot(text, pipe):
        """Som satellitten: lyd ind, STT, agent, TTS."""
        ev = []; ear.text = text; mouth.said.clear()
        async def audio():
            for _ in range(5): yield bytes(1024)
        await assist_pipeline.async_pipeline_from_audio_stream(hass, context=Context(), event_callback=ev.append,
            stt_metadata=stt.SpeechMetadata(language="da-DK", format=stt.AudioFormats.WAV, codec=stt.AudioCodecs.PCM, bit_rate=stt.AudioBitRates.BITRATE_16, sample_rate=stt.AudioSampleRates.SAMPLERATE_16000, channel=stt.AudioChannels.CHANNEL_MONO),
            stt_stream=audio(), pipeline_id=pipes[pipe])
        out = {"trin": str(ev[-1].type), "fejl": None, "svar": None, "type": None, "lokal": None}
        for e in ev:
            d = e.data or {}; k = str(e.type.value if hasattr(e.type, "value") else e.type)
            if k == "error": out["fejl"] = d["code"]
            if k == "intent-end":
                r = d["intent_output"]["response"]; out.update(type=r["response_type"], svar=(r["speech"].get("plain") or {}).get("speech"), lokal=d.get("processed_locally"))
            if k == "tts-end" and (tok := d["tts_output"].get("token")):
                try:
                    async for _ in tts.async_get_stream(hass, tok).async_stream_result(): pass
                except Exception as x: out["fejl"] = "tts:" + type(x).__name__
        out["oplæst"] = " ".join(mouth.said); out["trin"] = [str(getattr(e.type, "value", e.type)) for e in ev]
        return out

    async def direct(text):
        r = (await conversation.async_converse(hass, text, None, Context(), language="da", agent_id=agent)).response
        return {"type": r.response_type.value, "svar": (r.speech.get("plain") or {}).get("speech")}

    q, light, res = "Hvor langt er der til månen", "tænd Kælderlys", {}
    async with httpx.AsyncClient(trust_env=False) as h:
        async def case(name, mode, text, pipe, before=None):
            await h.post(f"http://127.0.0.1:8200/mode/{mode}"); t = time.perf_counter()
            try: a = await asyncio.wait_for(dot(text, pipe), 12)
            except TimeoutError: a = {"fejl": "intet svar inden 12 s", "oplæst": ""}
            n = (await h.get("http://127.0.0.1:8200/state")).json()["calls"]
            try: b = await asyncio.wait_for(direct(text), 12)
            except TimeoutError: b = {"type": "intet svar inden 12 s", "svar": None}
            except ValueError as x: b = {"type": "ValueError", "svar": str(x)}
            res[name] = {"tekst": text, "pipeline": pipe, "claude_kald": n, "sek": round(time.perf_counter() - t, 2), "dot": a, "direkte": b}
        await case("A virker", "ok", q, "claude")
        await case("B lokal lyskommando", "ok", light, "claude+lokal")
        res["B lokal lyskommando"]["lys"] = hass.states.get("input_boolean.kaelder").state
        await case("C forkert agent valgt", "ok", q, "kun lokal")
        for name, m in (("D ugyldig nøgle", "nøgle"), ("E ingen rettighed", "rettighed"), ("F kredit opbrugt", "kredit"), ("G kvote", "kvote"), ("H overbelastet", "overbelastet"), ("I model findes ikke", "model")): await case(name, m, q, "claude")
        await case("J modellen formulerer selv afslaget", "afslag", "Har du adgang til Claude", "claude")
        mouth.broken = True; await case("K stemmen fejler", "ok", q, "claude"); mouth.broken = False
        await hass.config_entries.async_unload(entry.entry_id); await hass.async_block_till_done()
        await case("L integrationen er stoppet", "ok", q, "claude")
        await case("L2 integrationen er stoppet, lokal kommando", "ok", light, "claude+lokal")
    print(json.dumps(res, ensure_ascii=False, indent=1)); sys.stdout.flush(); os._exit(0)

if __name__ == "__main__": asyncio.run(main())
