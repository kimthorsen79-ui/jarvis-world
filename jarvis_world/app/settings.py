"""Indstillinger. Læses fra Home Assistant-appens /data/options.json."""
import json
import os
from pathlib import Path

DATA_DIR = Path(os.getenv("JWC_DATA", "/data"))
STATIC_DIR = Path(os.getenv("JWC_STATIC", "/app/static"))

DEFAULTS = {
    "home_name": "",
    "home_latitude": 0.0,
    "home_longitude": 0.0,
    "conversation_agent": "",
    "ai_task_entity": "",
    "stt_entity": "",
    "tts_entity": "",
    "tts_voice": "",
    "language": "da-DK",
    "speakers": [],
    "blocked_speaker_words": ["køkken", "kokken", "frame"],
    "trip_dashboard": "",
    "trip_title": "",
    "power_entity": "",
    "energy_today_entity": "",
    "price_entity": "",
    "cost_today_entity": "",
    "water_entity": "",
    "home_exclude": [],
    "tv_player": "",
    "tv_url": "",
    "opensky_client_id": "",
    "opensky_client_secret": "",
    "firms_map_key": "",
    "contact": "",
    "user_name": "",
    "calendars": [],
    "work_calendars": [],
    "own_calendar": "",
    "shared_calendar": "",
    "mail_watch": False,
    "feelings_ai": False,
    "notify_entity": "",
    "todo_lists": [],
    "weather_entity": "",
    "scenes": [],
    "conversation_agent_2": "",
    "ai_daily_limit": 150,
    "kpi_entities": [],
    "cost_hour_entity": "",
    "cost_month_entity": "",
    "heat_entity": "",
    "reminders": False,
    "private_users": [],
    "log_level": "info",
}


def load() -> dict:
    opts = dict(DEFAULTS)
    path = DATA_DIR / "options.json"
    if path.exists():
        for key, value in json.loads(path.read_text("utf-8")).items():
            if key in opts and value is not None:
                opts[key] = value
    return opts
