from __future__ import annotations

import re

_LINE = re.compile(r"^\s*(\d+)\s+(.+?)\s*$")


def parse_field_catalog(text: str) -> dict[tuple[str, str], int]:
    section = "f"
    found: dict[tuple[str, str], int] = {}
    for line in text.splitlines():
        if "additional fields" in line.lower():
            section = "x"
            continue
        match = _LINE.match(line)
        if not match:
            continue
        number = int(match.group(1))
        label = match.group(2).strip()
        if "*" in label:
            label = label.split("*", 1)[0]
        if " (" in label:
            label = label.split(" (", 1)[0]
        label = label.strip()
        if not label or label == "field":
            continue
        found[(section, label)] = number
    return found


def require_field(catalog: dict[tuple[str, str], int], section: str, label: str) -> int:
    key = (section, label)
    if key not in catalog:
        known = sorted(name for sec, name in catalog if sec == section)
        raise RuntimeError(f"Chadwick {section} field {label!r} not in help output. Known: {known}")
    return catalog[key]
