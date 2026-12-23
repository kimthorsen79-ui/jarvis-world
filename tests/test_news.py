"""Top 10 verdensnyheder: genkendelse, liste, styring og nødløsning uden Claude. Kør tests/run.sh først."""
import re, sys
from pathlib import Path
import httpx, pytest
sys.path.insert(0, str(Path(__file__).parents[1] / "jarvis_world"))
from app import places
from app.commands import ACTIONS, parse
B = "http://127.0.0.1:8099/jarvis/api/"; F = "http://127.0.0.1:8123/"; H = httpx.Client(trust_env=False, timeout=30)
say = lambda t: H.post(B + "command", json={"text": t}).json()
@pytest.mark.parametrize("t,want", [("Top 10 nyheder i verden", ("nyhedsrejse", None)), ("Jarvis, giv mig de ti vigtigste nyheder", ("nyhedsrejse", None)), ("Hvad sker der rundt i verden?", ("nyhedsrejse", None)),
    ("vis dagens top 10 verdensnyheder", ("nyhedsrejse", None)), ("Hvad er de ti vigtigste begivenheder i dag?", ("nyhedsrejse", None)), ("top 10 nyheder i Danmark", ("nyheder", "danmark")), ("top 10 nyheder fra Dubai", ("nyhedssted", "dubai")),
    ("Tag mig til nummer tre", ("nyhed", "3")), ("gå til nyhed 10", ("nyhed", "10")), ("vis den tredje nyhed", ("nyhed", "3")), ("nummer ti", ("nyhed", "10")), ("næste nyhed", ("nyhed", "naeste")), ("forrige", ("nyhed", "forrige")),
    ("afspil den igen", ("nyhed", "igen")), ("Fortæl den i fuld længde", ("nyhed", "fuld")), ("afslut briefingen", ("stop", None)), ("Hvad kan jeg sige?", ("forslag", None)), ("skjul forslag", ("forslag", "skjul")),
    ("hvad sker der i morgen", None), ("hvad er der sket", None), ("hvad er klokken", None), ("fortæl mig en historie", None), ("vis verden", ("verden", None)), ("dagens nyheder", ("nyhedsrejse", None)), ("flyv til tokyo", ("sted", "tokyo")), ("nyheder fra dubai", ("nyhedssted", "dubai"))])
def test_parse(t, want): assert parse(t) == want
def test_suggestions_are_free():
    js = (Path(__file__).parents[1] / "jarvis_world/static/bridge.js").read_text("utf-8"); tips = re.findall(r'"([^"]+)"', re.search(r"var TIPS = \[(.*?)\]", js, re.S)[1])
    assert len(tips) > 12 and all((parse(t) or [None])[0] in ACTIONS for t in tips), [t for t in tips if not parse(t)]
def test_places():
    assert places.country("usa")["lon"] < -90 and places.in_text("Trump taler med Putin")["name"] == "USA" and places.in_text("Vejret i dag", "Regn i Nigeria")["name"] == "Nigeria"
    assert places.in_text("Ny pavillon åbner i romanen") is None and places.in_text("Sydsudan lukker grænsen")["name"] == "Sydsudan"
def test_top10_and_steering():
    say("stop"); assert not say("næste nyhed")["shown"]
    r = say("Top 10 nyheder i verden"); assert r["shown"] and r["action"] == "nyhedsrejse"
    st = H.get(B + "briefing").json()["stories"]; assert len(st) == 10 and [s["place"] and s["place"]["name"] for s in st][:3] == ["Rumænien", "Serbien", "Paris"] and st[9]["place"] is None and st[0]["text"] and st[0]["tag"] == "Sortehavet"
    assert {s["source"] for s in st} <= {"DR", "Al Jazeera"} and all(s["url"].startswith("https://") for s in st)
    n = sum(c[1] == "generate_data" for c in H.get(F + "calls").json()); say("top 10 nyheder i verden"); assert sum(c[1] == "generate_data" for c in H.get(F + "calls").json()) == n, "Claude må kun spørges én gang i timen"
    assert "Nummer 3" in say("tag mig til nummer tre")["text"] and say("næste nyhed")["shown"] and say("stop")["ok"]


def test_mail_and_headline_phrases_are_kept():
    """Sætninger fra vagten (watch.py) må ikke blive taget af kloden."""
    from app.watch import GO, MORE
    from app.commands import steer
    for q in ("vis forslag", "forslag", "vis mine forslag"):
        assert GO.match(q) and steer(q) is None
    for q in ("hvad kan jeg sige", "vis eksempler", "top 10 nyheder i verden"):
        assert steer(q) and not GO.match(q)
    for q in ("dagens overskrifter", "de vigtigste nyheder", "dagens nyheder"):
        assert steer(q) is None
    assert steer("giv mig de ti vigtigste nyheder i verden") == ("nyhedsrejse", None)
    assert MORE.match("fortæl mere om den første")
