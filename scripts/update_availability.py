#!/usr/bin/env python3
"""Update public/availability.json from Yamato City source files.

The waiting-count workbook is structured data. The latest available-count PDF is
currently image-only, so this script preserves available counts from the
existing output unless an available-count workbook/manual data source is added.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html.parser
import json
import re
import sys
import tempfile
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from openpyxl import load_workbook


DEFAULT_PAGE_URL = "https://www.city.yamato.lg.jp/section/ehon_no_machi/purpose/O/O00007.html"
AGES = [str(age) for age in range(6)]

ALIASES = {
    "桜ケ丘はないろ保育園": "桜ヶ丘はないろ保育園",
    "たんぽぽ保育園": "たんぽぽ保育園中央林間",
}


class LinkParser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[dict[str, str]] = []
        self._href: str | None = None
        self._text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "a":
            return
        attrs_dict = dict(attrs)
        self._href = attrs_dict.get("href")
        self._text = []

    def handle_data(self, data: str) -> None:
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag != "a" or self._href is None:
            return
        text = "".join(self._text).strip()
        self.links.append({"href": self._href, "text": text})
        self._href = None
        self._text = []


def normalize_name(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value or "")
    normalized = normalized.replace("\u3000", " ")
    normalized = re.sub(r"\s+", " ", normalized).strip()
    normalized = normalized.replace(" ", "")
    normalized = normalized.replace("第2", "第２")
    normalized = normalized.replace("桜ケ丘", "桜ヶ丘")
    normalized = normalized.replace("Felice", "Felice")
    return normalized


def display_name(value: str) -> str:
    return unicodedata.normalize("NFKC", value or "").strip()


def as_int(value: Any) -> int:
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value).strip()
    if not text:
        return 0
    if text == "若干名":
        return 1
    try:
        return int(float(text))
    except ValueError:
        return 0


def download(url: str, path: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": "yamato-preschool-map-updater/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        path.write_bytes(response.read())


def get_source_links(page_url: str) -> dict[str, str]:
    html = urllib.request.urlopen(page_url, timeout=30).read().decode("utf-8", errors="replace")
    parser = LinkParser()
    parser.feed(html)

    latest_pdf = None
    latest_waiting_excel = None
    historical_available_excel = None

    seen_pdf = False
    for link in parser.links:
        text = link["text"].replace(" ", "")
        href = urllib.parse.urljoin(page_url, link["href"])
        if text == "最新分(PDF)" and latest_pdf is None:
            latest_pdf = href
            seen_pdf = True
            continue
        if seen_pdf and text == "過去分(Excel)" and historical_available_excel is None:
            historical_available_excel = href
            continue
        if seen_pdf and text == "最新分(Excel)" and latest_waiting_excel is None:
            latest_waiting_excel = href
            continue

    missing = [
        key
        for key, value in {
            "latest_pdf": latest_pdf,
            "latest_waiting_excel": latest_waiting_excel,
        }.items()
        if value is None
    ]
    if missing:
        raise RuntimeError(f"Could not find source links: {', '.join(missing)}")

    return {
        "available_pdf": latest_pdf or "",
        "waiting_excel": latest_waiting_excel or "",
        "historical_available_excel": historical_available_excel or "",
    }


def load_master(path: Path) -> list[dict[str, Any]]:
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    preschools = data.get("preschools")
    if not isinstance(preschools, list):
        raise RuntimeError(f"{path} does not contain preschools[]")
    return preschools


def load_existing_available_counts(path: Path) -> dict[str, list[int]]:
    if not path.exists():
        raise RuntimeError(f"Existing availability file is required for PDF-derived counts: {path}")
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    result: dict[str, list[int]] = {}
    for preschool_id, classes in data.get("availability", {}).items():
        counts = []
        for age in AGES:
            entry = classes.get(age, {})
            if entry.get("type") == "available":
                counts.append(as_int(entry.get("count")))
            else:
                counts.append(0)
        result[preschool_id] = counts
    return result


def parse_waiting_counts(path: Path, preschools: list[dict[str, Any]]) -> tuple[dict[int, list[int]], list[str]]:
    wb = load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    by_name = {normalize_name(p["name"]): p["id"] for p in preschools}
    for source, target in ALIASES.items():
        target_id = by_name.get(normalize_name(target))
        if target_id is not None:
            by_name[normalize_name(source)] = target_id

    waiting: dict[int, list[int]] = {}
    unmatched: list[str] = []

    for row in ws.iter_rows(min_row=5, values_only=True):
        raw_name = row[1] if len(row) > 1 else None
        if not isinstance(raw_name, str) or not raw_name.strip():
            continue
        name = display_name(raw_name)
        if name.startswith("※"):
            continue
        compact = normalize_name(name)
        if "計" in compact or compact in {"管外", "合計"}:
            continue
        counts = [as_int(value) for value in row[2:8]]
        preschool_id = by_name.get(compact)
        if preschool_id is None:
            unmatched.append(name)
            continue
        waiting[preschool_id] = counts

    return waiting, unmatched


def build_availability(
    preschools: list[dict[str, Any]],
    available: dict[str, list[int]],
    waiting: dict[int, list[int]],
) -> tuple[dict[str, dict[str, dict[str, Any]]], list[str]]:
    result: dict[str, dict[str, dict[str, Any]]] = {}
    missing: list[str] = []

    for preschool in preschools:
        preschool_id = preschool["id"]
        key = str(preschool_id)
        available_counts = available.get(key)
        waiting_counts = waiting.get(preschool_id)
        if available_counts is None:
            available_counts = [0, 0, 0, 0, 0, 0]
            missing.append(f"{preschool['name']}: available counts missing")
        if waiting_counts is None:
            waiting_counts = [0, 0, 0, 0, 0, 0]
            missing.append(f"{preschool['name']}: waiting counts missing")

        classes: dict[str, dict[str, Any]] = {}
        for age_index, age in enumerate(AGES):
            available_count = available_counts[age_index]
            waiting_count = waiting_counts[age_index]
            if available_count > 0:
                classes[age] = {"type": "available", "count": available_count}
            elif waiting_count > 0:
                classes[age] = {"type": "waiting", "count": waiting_count}
            else:
                classes[age] = {"type": "na"}
        result[key] = classes

    return result, missing


def write_json(path: Path, payload: dict[str, Any]) -> None:
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    path.write_text(text + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--page-url", default=DEFAULT_PAGE_URL)
    parser.add_argument("--preschools", default="public/preschools.json")
    parser.add_argument("--output", default="public/availability.json")
    parser.add_argument("--pdf", help="Use an already-downloaded latest PDF")
    parser.add_argument("--waiting-excel", help="Use an already-downloaded latest waiting Excel")
    parser.add_argument("--last-updated", default=dt.date.today().isoformat())
    parser.add_argument("--report", default="")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    preschools_path = Path(args.preschools)
    output_path = Path(args.output)
    preschools = load_master(preschools_path)

    links = {"available_pdf": args.pdf or "", "waiting_excel": args.waiting_excel or ""}
    tmpdir = tempfile.TemporaryDirectory()
    tmp = Path(tmpdir.name)
    try:
        if not args.pdf or not args.waiting_excel:
            discovered = get_source_links(args.page_url)
            links.update({key: value for key, value in discovered.items() if value})
        pdf_path = Path(args.pdf) if args.pdf else tmp / "available.pdf"
        waiting_path = Path(args.waiting_excel) if args.waiting_excel else tmp / "waiting.xlsx"
        if not args.pdf:
            download(links["available_pdf"], pdf_path)
        if not args.waiting_excel:
            download(links["waiting_excel"], waiting_path)

        available = load_existing_available_counts(output_path)
        waiting, unmatched_waiting = parse_waiting_counts(waiting_path, preschools)
        availability, missing = build_availability(preschools, available, waiting)

        payload = {"lastUpdated": args.last_updated, "availability": availability}
        failed_updates = [item for item in missing if "available counts missing" in item]
        report = {
            "lastUpdated": args.last_updated,
            "sourceLinks": links,
            "preschoolCount": len(preschools),
            "waitingRowsMatched": len(waiting),
            "unmatchedWaitingRows": unmatched_waiting,
            "missingUpdates": missing,
            "failedUpdates": failed_updates,
            "note": (
                "Available counts are preserved from the existing JSON because "
                "Yamato City's latest PDF is image-only. Re-check the PDF visually "
                "before committing if the latest PDF changed."
            ),
        }

        if args.report:
            write_json(Path(args.report), report)
        if not args.dry_run:
            write_json(output_path, payload)

        print(f"updated: {output_path} ({'dry-run' if args.dry_run else 'written'})")
        print(f"matched waiting rows: {len(waiting)}/{len(preschools)}")
        if unmatched_waiting or missing:
            print("report:")
            for item in unmatched_waiting:
                print(f"  unmatched waiting row: {item}")
            for item in missing:
                print(f"  missing update: {item}")
        else:
            print("report: no failed preschool updates")
        return 0 if not failed_updates else 2
    finally:
        tmpdir.cleanup()


if __name__ == "__main__":
    sys.exit(main())
