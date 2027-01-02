"""Poster-style map of one constituency, drawn as SVG on the server.

The paid download is rendered here so the server decides what leaves it: the free preview has
coarse geometry and a watermark; the paid version has full detail. Colours follow Mapor's Leaf
palette (deep teal, gold, sage, olive, slate) in a light or dark style.
"""

from __future__ import annotations

import json
import math
from html import escape

from .geography import GeoCatalogue

W, H = 1600, 1200
MAP = (110, 190, 1490, 1040)  # x0, y0, x1, y1 of the map frame
HEAD = "'IM Fell English', 'Iowan Old Style', Georgia, serif"
SANS = "-apple-system, 'SF Pro Text', 'Helvetica Neue', 'Segoe UI', Arial, sans-serif"

STYLES = {
    "light": {
        "bg0": "#f3f1ea", "bg1": "#e3e9df", "glow": "#daa112", "ink": "#10383a", "muted": "#5d6f6b",
        "ward_line": "#f7f5ef", "unclassified": "#c9d2c4", "neighbour": "#768886", "outline": "#10383a",
        "accent": "#b8860b", "tile_text": "#10383a",
    },
    "dark": {
        "bg0": "#10383a", "bg1": "#0b2a2c", "glow": "#daa112", "ink": "#e8ece2", "muted": "#9fb09a",
        "ward_line": "#0d2f31", "unclassified": "#2a5655", "neighbour": "#768886", "outline": "#e8ece2",
        "accent": "#daa112", "tile_text": "#10383a",
    },
}


def _hex(colour: str, fallback: str) -> str:
    c = (colour or "").strip().lower()
    return c if len(c) == 7 and c[0] == "#" and all(ch in "0123456789abcdef" for ch in c[1:]) else fallback


def _luma(colour: str) -> float:
    r, g, b = (int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _rings(geom: dict) -> list[list[list[float]]]:
    if geom["type"] == "Polygon":
        return geom["coordinates"]
    if geom["type"] == "MultiPolygon":
        return [ring for poly in geom["coordinates"] for ring in poly]
    return []


def _bbox(features: list[dict]) -> tuple[float, float, float, float]:
    xs, ys = [], []
    for f in features:
        for ring in _rings(f["geometry"]):
            for x, y in ring:
                xs.append(x)
                ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)


def _overlaps(a, b) -> bool:
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


class _Projection:
    """Equirectangular, scaled by cos(latitude) so shapes keep their proportions near the equator."""

    def __init__(self, bbox, frame, pad: float):
        minx, miny, maxx, maxy = bbox
        self.k = math.cos(math.radians((miny + maxy) / 2))
        w, h = (maxx - minx) * self.k, maxy - miny
        fw, fh = frame[2] - frame[0] - 2 * pad, frame[3] - frame[1] - 2 * pad
        self.s = min(fw / w, fh / h)
        self.ox = frame[0] + (frame[2] - frame[0] - w * self.s) / 2
        self.oy = frame[1] + (frame[3] - frame[1] - h * self.s) / 2
        self.minx, self.maxy = minx, maxy

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        return self.ox + (lon - self.minx) * self.k * self.s, self.oy + (self.maxy - lat) * self.s


def _path(geom: dict, proj: _Projection, coarse: bool) -> str:
    parts = []
    for ring in _rings(geom):
        pts = []
        for lon, lat in ring:
            x, y = proj(lon, lat)
            if coarse:  # preview: snap to a 9px grid so the free image is visibly rough
                x, y = round(x / 9) * 9, round(y / 9) * 9
            else:
                x, y = round(x, 1), round(y, 1)
            if not pts or pts[-1] != (x, y):
                pts.append((x, y))
        if len(pts) >= 3:
            parts.append("M" + "L".join(f"{x:g},{y:g}" for x, y in pts) + "Z")
    return "".join(parts)


def _area(geom: dict, proj: _Projection) -> float:
    total = 0.0
    for ring in _rings(geom):
        pts = [proj(*p) for p in ring]
        total += abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:]))) / 2
    return total


def _text(x, y, s, size, fill, *, weight=600, family=SANS, anchor="middle", spacing=0.08, opacity=1.0, extra="") -> str:
    return (f'<text x="{x:.1f}" y="{y:.1f}" font-family="{family}" font-size="{size:.1f}" font-weight="{weight}" '
            f'fill="{fill}" text-anchor="{anchor}" letter-spacing="{spacing * size:.2f}" opacity="{opacity}"{extra}>'
            f'{escape(s)}</text>')


def _label_lines(name: str, size: float, room: float) -> list[str]:
    """Split a name over two lines when it is too wide for its ward (e.g. 'Embakasi North')."""
    width = len(name) * size * 0.66
    words = name.split()
    if width <= room or len(words) < 2:
        return [name]
    best = min(range(1, len(words)), key=lambda i: abs(len(" ".join(words[:i])) - len(" ".join(words[i:]))))
    return [" ".join(words[:best]), " ".join(words[best:])]


def render(
    cat: GeoCatalogue, constituency_id: str, classes: list[dict], assignments: dict[str, str], *,
    title: str, subtitle: str, style: str, labels: str, preview: bool,
) -> str:
    st = STYLES.get(style, STYLES["light"])
    unit = cat.units[constituency_id]
    county = cat.units.get(unit.get("parent_id") or "", {}).get("name", "")

    wards = json.loads(cat.ward_file(constituency_id).read_text(encoding="utf-8"))["features"]  # type: ignore[union-attr]
    constituencies = json.loads(cat.file("constituencies.geojson").read_text(encoding="utf-8"))["features"]  # type: ignore[union-attr]
    box = _bbox(wards)
    proj = _Projection(box, MAP, pad=95)

    # Neighbours: every constituency whose box touches a generous area around this one.
    dx, dy = (box[2] - box[0]) * 0.45, (box[3] - box[1]) * 0.45
    around = (box[0] - dx, box[1] - dy, box[2] + dx, box[3] + dy)
    neighbours = [f for f in constituencies
                  if f["properties"]["unit_id"] != constituency_id and _overlaps(_bbox([f]), around)]

    colour_of = {c["class_id"]: _hex(c["colour_hex"], st["unclassified"]) for c in classes}
    name_of = {c["class_id"]: c["class_name"] for c in classes}

    out: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">',
        "<defs>",
        f'<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{st["bg0"]}"/>'
        f'<stop offset="1" stop-color="{st["bg1"]}"/></linearGradient>',
        f'<radialGradient id="glow" cx="0.86" cy="0.12" r="0.55"><stop offset="0" stop-color="{st["glow"]}" stop-opacity="0.16"/>'
        f'<stop offset="1" stop-color="{st["glow"]}" stop-opacity="0"/></radialGradient>',
        f'<clipPath id="frame"><rect x="{MAP[0]}" y="{MAP[1]}" width="{MAP[2] - MAP[0]}" height="{MAP[3] - MAP[1]}"/></clipPath>',
        "</defs>",
        f'<rect width="{W}" height="{H}" fill="url(#bg)"/><rect width="{W}" height="{H}" fill="url(#glow)"/>',
    ]

    # Title: "KASARANI, NAIROBI" with the place in bold, like a printed map sheet.
    place = (title or unit["name"]).upper()
    rest = "" if title else (county.upper() if county else "")
    out.append(
        f'<text x="{W / 2}" y="104" font-family="{HEAD}" font-size="60" fill="{st["ink"]}" text-anchor="middle" '
        f'letter-spacing="2" stroke="{st["ink"]}" stroke-width="1.1">'
        f'{escape(place)}{escape(", ") if rest else ""}<tspan font-size="46" stroke-width="0.4" fill-opacity="0.82">{escape(rest)}</tspan></text>'
    )
    if subtitle:
        out.append(_text(W / 2, 146, subtitle.upper(), 17, st["muted"], weight=600, spacing=0.22))

    # Neighbours first, faint and dashed, clipped to the frame.
    out.append('<g clip-path="url(#frame)" fill="none">')
    for f in neighbours:
        out.append(f'<path d="{_path(f["geometry"], proj, preview)}" stroke="{st["neighbour"]}" stroke-width="1.6" '
                   f'stroke-dasharray="7 6" stroke-linejoin="round" opacity="0.55"/>')
    out.append("</g>")

    # Wards, coloured by class.
    counts: dict[str, int] = {}
    label_svg: list[str] = []
    for f in wards:
        p = f["properties"]
        cid = assignments.get(p["unit_id"])
        fill = colour_of.get(cid, st["unclassified"]) if cid else st["unclassified"]
        if cid in colour_of:
            counts[cid] = counts.get(cid, 0) + 1
        out.append(f'<path d="{_path(f["geometry"], proj, preview)}" fill="{fill}" stroke="{st["ward_line"]}" '
                   f'stroke-width="2.2" stroke-linejoin="round"/>')

        area = _area(f["geometry"], proj)
        room = math.sqrt(area) * 1.5
        size = max(10.0, min(24.0, math.sqrt(area) / 7.5))
        text = p.get("code", "") if labels == "codes" else p["name"]
        lines = _label_lines(text.upper(), size, room)
        if labels == "names" and max(len(l) for l in lines) * size * 0.66 > room * 1.15:
            lines, size = [p.get("code", "")], max(10.0, size * 0.9)  # too cramped for the name: use the code
        x, y = proj(p.get("lx", 0), p.get("ly", 0))
        ink = "#10383a" if _luma(fill) > 0.5 else "#ffffff"
        top = y - (len(lines) - 1) * size * 0.55 + size * 0.35
        for i, line in enumerate(lines):
            label_svg.append(_text(x, top + i * size * 1.1, line, size, ink, weight=700, spacing=0.06))

    out.extend(label_svg)

    # Legend, bottom left, on its own panel. Built first so neighbour names can keep clear of it.
    used = [c for c in classes if counts.get(c["class_id"])]
    unclassified = len(wards) - sum(counts.values())
    rows = [(colour_of[c["class_id"]], name_of[c["class_id"]], counts[c["class_id"]]) for c in used]
    if unclassified:
        rows.append((st["unclassified"], "Unclassified", unclassified))
    name_w = max((len(n) for _, n, _ in rows), default=8) * 9.2
    lw, lh = 34 + name_w + 24 + 84, 56 + len(rows) * 32
    lx0, ly0 = MAP[0], MAP[3] - lh
    legend = [f'<rect x="{lx0 - 14}" y="{ly0 - 8}" width="{lw + 28:.1f}" height="{lh + 8}" rx="6" '
              f'fill="{st["bg0"]}" fill-opacity="0.88" stroke="{st["ink"]}" stroke-opacity="0.1"/>',
              _text(lx0, ly0 + 20, "LEGEND", 13, st["muted"], weight=700, anchor="start", spacing=0.2)]
    ly = ly0 + 54
    for colour, name, n in rows:
        legend.append(f'<rect x="{lx0}" y="{ly - 17:.1f}" width="22" height="22" rx="3" fill="{colour}" '
                      f'stroke="{st["ink"]}" stroke-opacity="0.18"/>')
        legend.append(_text(lx0 + 34, ly, name, 17, st["ink"], weight=600, anchor="start", spacing=0.02))
        legend.append(_text(lx0 + lw, ly, f"{n} ward{'s' if n != 1 else ''}", 14, st["muted"],
                            weight=500, anchor="end", spacing=0.02))
        ly += 32
    nx, ny = MAP[2] - 46, MAP[3] - 70
    keep_out = [(lx0 - 20, ly0 - 20, lx0 + lw + 20, MAP[3] + 10), (nx - 70, ny - 80, MAP[2] + 10, MAP[3] + 10)]

    # Neighbour names, pushed outside this constituency, inside the frame, clear of legend and compass.
    cx0, cy0 = proj(box[0], box[3])
    cx1, cy1 = proj(box[2], box[1])
    mid = ((cx0 + cx1) / 2, (cy0 + cy1) / 2)
    placed: list[tuple[float, float, float]] = []
    for f in neighbours:
        p = f["properties"]
        x, y = proj(p.get("lx", 0), p.get("ly", 0))
        vx, vy = x - mid[0], y - mid[1]
        norm = math.hypot(vx, vy) or 1
        while cx0 - 30 < x < cx1 + 30 and cy0 - 20 < y < cy1 + 20:
            x, y = x + vx / norm * 12, y + vy / norm * 12
        half = len(p["name"]) * 7.2
        x = min(max(x, MAP[0] + half + 8), MAP[2] - half - 8)
        y = min(max(y, MAP[1] + 24), MAP[3] - 14)
        if any(x + half > a and x - half < c and y > b and y - 16 < d for a, b, c, d in keep_out):
            continue
        if any(abs(x - px) < half + ph + 24 and abs(y - py) < 28 for px, py, ph in placed):
            continue
        placed.append((x, y, half))
        out.append(_text(x, y, p["name"].upper(), 15, st["neighbour"], weight=600, spacing=0.14))
    out.extend(legend)

    # North arrow, bottom right: a four-point star in ink with a gold north point.
    out.append(
        f'<g transform="translate({nx},{ny})">'
        f'<circle r="34" fill="none" stroke="{st["ink"]}" stroke-opacity="0.35" stroke-width="1.4"/>'
        f'<path d="M0,-44 L8,-8 L0,0 Z" fill="{st["accent"]}"/><path d="M0,-44 L-8,-8 L0,0 Z" fill="{st["accent"]}" opacity="0.7"/>'
        f'<path d="M0,44 L8,8 L0,0 Z" fill="{st["ink"]}" opacity="0.55"/><path d="M0,44 L-8,8 L0,0 Z" fill="{st["ink"]}" opacity="0.35"/>'
        f'<path d="M44,0 L8,8 L0,0 Z" fill="{st["ink"]}" opacity="0.55"/><path d="M44,0 L8,-8 L0,0 Z" fill="{st["ink"]}" opacity="0.35"/>'
        f'<path d="M-44,0 L-8,8 L0,0 Z" fill="{st["ink"]}" opacity="0.35"/><path d="M-44,0 L-8,-8 L0,0 Z" fill="{st["ink"]}" opacity="0.55"/>'
        f'</g>'
    )
    out.append(_text(nx, ny - 54, "N", 18, st["ink"], weight=700, spacing=0))

    # Footer: Mapor mark and tagline on the left, sources on the right.
    fy = H - 52
    out.append(f'<line x1="{MAP[0]}" y1="{fy - 40}" x2="{MAP[2]}" y2="{fy - 40}" stroke="{st["ink"]}" stroke-opacity="0.14"/>')
    out.append(
        f'<g transform="translate({MAP[0]},{fy - 22})"><rect width="30" height="30" rx="6" fill="#daa112"/>'
        f'<path d="M7.5 21.5V9.4l7.5 6.6 7.5-6.6v12.1" fill="none" stroke="{st["tile_text"]}" stroke-width="2.8" stroke-linejoin="round"/></g>'
    )
    out.append(f'<text x="{MAP[0] + 44}" y="{fy}" font-family="{HEAD}" font-size="26" fill="{st["ink"]}" '
               f'letter-spacing="3" stroke="{st["ink"]}" stroke-width="0.5">MAPOR</text>')
    out.append(_text(MAP[0] + 178, fy - 2, "Color your area. Decide what it means", 14, st["muted"],
                     weight=500, anchor="start", spacing=0.02))
    out.append(_text(MAP[2], fy - 2, "Boundaries: geoBoundaries (CC BY 4.0, CC BY 3.0 IGO) · mapor.simonmapper.co.ke",
                     12.5, st["muted"], weight=500, anchor="end", spacing=0.02))

    if preview:
        out.append(
            '<defs><pattern id="wm" width="420" height="220" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">'
            f'<text x="0" y="120" font-family="{SANS}" font-size="30" font-weight="700" letter-spacing="6" '
            f'fill="{st["ink"]}" fill-opacity="0.13">PREVIEW · MAPOR</text></pattern></defs>'
            f'<rect width="{W}" height="{H}" fill="url(#wm)"/>'
        )
    out.append("</svg>")
    return "".join(out)
