"""Skærmtekst til tale. Skriver tal, enheder, beløb, datoer og klokkeslæt ud på dansk.

Kun det, der genkendes sikkert, ændres. Navne, telefonnumre, versionsnumre og almindelige heltal bliver stående,
så betydningen aldrig ændres. Skærmen viser stadig den oprindelige tekst.
"""
import re

ONES = "nul en to tre fire fem seks syv otte ni ti elleve tolv tretten fjorten femten seksten sytten atten nitten".split()
TENS = ["", "", "tyve", "tredive", "fyrre", "halvtreds", "tres", "halvfjerds", "firs", "halvfems"]
MONTHS = "januar februar marts april maj juni juli august september oktober november december".split()
_TH = "nulte første anden tredje fjerde femte sjette syvende ottende niende tiende ellevte tolvte trettende fjortende femtende sekstende syttende attende nittende tyvende".split()
UNITS = [("°C", "grad", "grader"), ("kr./kWh", "krone pr. kilowatttime", "kroner pr. kilowatttime"), ("kr/kWh", "krone pr. kilowatttime", "kroner pr. kilowatttime"), ("kr./t", "krone i timen", "kroner i timen"), ("kr/t", "krone i timen", "kroner i timen"),
         ("km/t", "kilometer i timen", "kilometer i timen"), ("m/s", "meter i sekundet", "meter i sekundet"), ("kWh", "kilowatttime", "kilowatttimer"), ("kW", "kilowatt", "kilowatt"), ("W", "watt", "watt"),
         ("km", "kilometer", "kilometer"), ("mm", "millimeter", "millimeter"), ("cm", "centimeter", "centimeter"), ("%", "procent", "procent"), ("°", "grad", "grader")]
NEUTER = {"procent"}
N = r"\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?"
SIGN = r"(?:(?<![\w\d.,/)])[-−–] ?)?"
EDGE = r"(?<![\w.,:/-])"


def words(n: int, et: bool = False) -> str:
    """Hele tal under en milliard."""
    if n < 20:
        return "et" if n == 1 and et else ONES[n]
    if n < 100:
        return (ONES[n % 10] + "og" if n % 10 else "") + TENS[n // 10]
    if n < 1000:
        h, r = divmod(n, 100)
        return ("" if h == 1 and not r else "et " if h == 1 else ONES[h] + " ") + "hundrede" + (" og " + words(r, et) if r else "")
    if n < 1_000_000:
        t, r = divmod(n, 1000)
        return ("" if t == 1 else words(t, True) + " ") + "tusind" + ((" og " if r < 100 else " ") + words(r, et) if r else "")
    m, r = divmod(n, 1_000_000)
    return ("en million" if m == 1 else words(m) + " millioner") + ((" og " if r < 100 else " ") + words(r, et) if r else "")


def nth(n: int) -> str:
    return _TH[n] if n <= 20 else "enogtyvende tooogtyvende treogtyvende fireogtyvende femogtyvende seksogtyvende syvogtyvende otteogtyvende niogtyvende tredivte enogtredivte".replace("tooog", "toog").split()[n - 21]


def value(x: str, et: bool = False) -> str:
    whole, _, dec = x.replace(".", "").partition(",")
    if not dec:
        return words(int(whole), et)
    tail = words(int(dec)) if len(dec) <= 2 and dec[0] != "0" else " ".join(ONES[int(c)] for c in dec)
    return f"{words(int(whole))} komma {tail}"


def _money(m) -> str:
    x, minus = m["n"], "minus " if m["s"] else ""
    whole, _, dec = x.replace(".", "").partition(",")
    k, o = int(whole), int(dec.ljust(2, "0")) if len(dec) <= 2 and dec else 0
    if len(dec) > 2:
        return f"{minus}{value(x)} kroner"
    kr = f"{words(k)} {'krone' if k == 1 else 'kroner'}" if k or not o else ""
    ore = f"{words(o)} øre" if o else ""
    return minus + " og ".join(p for p in (kr, ore) if p)


def _time(m) -> str:
    h, mi = int(m["h"]), int(m["m"] or 0)
    if h > 24 or mi > 59:
        return m[0]
    return m["pre"] + words(h, True) + ("" if not mi else f" nul {words(mi)}" if mi < 10 else f" {words(mi)}")


def _clock(t: str) -> str:
    t = re.sub(r"\b([Kk])l\.?(?=\s*\d)", r"\1lokken", t)
    t = re.sub(r"(?P<pre>\b[Kk]lokken )(?P<h>\d{1,2})(?:[.:](?P<m>\d{2}))?(?![\d,]|\.\d|:\d)", _time, t)
    more = re.compile(r"(?P<pre>\b[Kk]lokken [a-zæøå ]+?(?:, | og | til |–|-))(?P<h>\d{1,2})(?:[.:](?P<m>\d{2}))?(?![\d,]|\.\d|:\d| (?:kr|%|°))")
    for _ in range(12):
        new = more.sub(_time, t)
        if new == t:
            return t
        t = new
    return t


def spoken(text: str) -> str:
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    t = re.sub(r"https?://\S+", "", t)
    t = re.sub(r"\*\*|__|`+|^#+\s*|^\s*[-*•]\s+(?=\D)", "", t, flags=re.M)
    t = re.sub("[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", "", t)
    t = _clock(t)

    def day(m):
        d, mo = int(m["d"]), m["mo"]
        name = mo if not mo.isdigit() else MONTHS[int(mo) - 1] if 1 <= int(mo) <= 12 else None
        return f"{m['den'] or ''}{nth(d)} {name}" if name and 1 <= d <= 31 else m[0]
    t = re.sub(rf"\b(?P<den>[Dd]en )?(?P<d>\d{{1,2}})\. (?P<mo>{'|'.join(MONTHS)})\b", day, t)
    t = re.sub(r"\b(?P<den>[Dd]en )(?P<d>\d{1,2})/(?P<mo>\d{1,2})(?![\d/])", day, t)
    # "100 kr. i dag": punktummet hører til forkortelsen. "1.249,50 kr." til sidst: det afslutter også sætningen.
    unit = "|".join(re.escape(u) for u, _, _ in UNITS)
    t = re.sub(rf"{EDGE}(?P<a>{N}) ?[-–] ?(?P<b>{N}) ?(?P<u>{unit})(?!\w)", lambda m: f"{value(m['a'])} til {m['b']} {m['u']}", t)
    def unitval(m):
        one, many = next((a, b) for u, a, b in UNITS if u == m["u"])
        v = m["n"]
        return ("minus " if m["s"] else "") + value(v, one in NEUTER) + " " + (one if v == "1" else many)
    t = re.sub(rf"{EDGE}(?P<s>[-−–] ?)?(?P<n>{N}) ?(?P<u>{unit})(?![\w/])", unitval, t)
    t = re.sub(rf"{EDGE}(?P<s>[-−–] ?)?(?P<n>{N}) ?(?:kr\.?|kroner|DKK)(?![\w/])(?P<end>(?=\s*$)|(?=\s+[A-ZÆØÅ]))?", lambda m: _money(m) + ("." if m[0].endswith(".") and m["end"] is not None else ""), t)
    t = re.sub(rf"{EDGE}(?P<s>[-−] ?)?(?P<n>\d+,\d+|\d{{1,3}}(?:\.\d{{3}})+)(?![\d.,]*\d)", lambda m: ("minus " if m["s"] else "") + value(m["n"]), t)
    t = re.sub(r"(?<![\w.,:/)-])[-−](?=\d+(?![\d.,/-]*\d))", "minus ", t)
    return re.sub(r"[ \t]{2,}", " ", t).strip()
