"""The house types BuildPro supports (house_types.json mirrors src/data/constants.ts HOUSE_TYPES) and name -> id normalisation.

The web app stores the DISPLAY NAME (e.g. "Contemporary House", "2 BHK"); the model works with ids ("contemporary-house", "2bhk").
Both are accepted everywhere and mapped here, so a type can never silently fall through as "unknown".
"""
from __future__ import annotations

import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))


def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(s).lower())


def load(path: str = os.path.join(HERE, "house_types.json")) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return json.load(f)["house_types"]


HOUSE_TYPES = load()
IDS = [t["id"] for t in HOUSE_TYPES]
_LOOKUP: dict[str, str] = {}
for _t in HOUSE_TYPES:
    for _v in [_t["id"], _t["name"], *_t.get("aliases", [])]:
        _LOOKUP[_key(_v)] = _t["id"]


def normalize(value) -> str | None:
    """'Contemporary House' / 'contemporary-house' / ' 2 BHK ' -> canonical id, or None when it is not a BuildPro house type."""
    if not isinstance(value, str):
        return None
    return _LOOKUP.get(_key(value))
