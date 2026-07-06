#!/usr/bin/env python3
"""
validate_table.py — checksum-validate an extracted table CSV against the
totals the source document already prints.

The whole point: vision reads cells fine but misaligns columns / drops rows on
dense grids. If the source has a total column and/or a totals row, those are
ground truth. This script reconciles the extracted numbers against them and
tells you EXACTLY which row or column is wrong, so you re-read only that spot.

Cells that are not numbers (e.g. "-", "", "N/A", "—") are treated as 0, so you
can use "-" to mark not-applicable / shaded cells.

Usage
-----
    python validate_table.py extracted.csv \
        --data-cols "0歳,1歳,2歳,3歳,4歳,5歳" \
        --row-total "合計" \
        --totals-row-label "合計"

Arguments
---------
    csv_path              Path to the extracted CSV (first line = header).
    --data-cols           Comma-separated names of the numeric value columns
                          (in source order). Required.
    --row-total           Name of the per-row total column, if the source has
                          one. Optional.
    --totals-row-label    A label appearing in the row that holds column totals
                          (matched in any cell of that row). Optional.
    --grand-total         Expected grand total, to double-check. Optional.

Exit code is 0 when everything reconciles, 1 when any mismatch is found, so it
can be used in scripts.
"""
import argparse
import csv
import sys


def to_num(x):
    """Parse a cell to a number; non-numeric / blank -> 0."""
    if x is None:
        return 0
    s = str(x).strip()
    if s in ("", "-", "—", "–", "N/A", "n/a", "NA", "null", "None"):
        return 0
    # tolerate thousands separators and stray spaces
    s = s.replace(",", "").replace(" ", "")
    try:
        f = float(s)
        return int(f) if f.is_integer() else f
    except ValueError:
        return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv_path")
    ap.add_argument("--data-cols", required=True,
                    help="comma-separated numeric column names, in order")
    ap.add_argument("--row-total", default=None,
                    help="name of the per-row total column, if present")
    ap.add_argument("--totals-row-label", default=None,
                    help="label found in the column-totals row, if present")
    ap.add_argument("--grand-total", type=float, default=None,
                    help="expected grand total (optional sanity check)")
    args = ap.parse_args()

    data_cols = [c.strip() for c in args.data_cols.split(",") if c.strip()]

    with open(args.csv_path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        rows = list(reader)

    # sanity: columns exist
    missing = [c for c in data_cols if c not in header]
    if args.row_total and args.row_total not in header:
        missing.append(args.row_total)
    if missing:
        print(f"ERROR: columns not found in CSV header: {missing}")
        print(f"       header is: {header}")
        sys.exit(2)

    # separate the totals row (if any) from the data rows
    totals_row = None
    data_rows = []
    for r in rows:
        is_totals = (args.totals_row_label is not None and
                     any(str(v).strip() == args.totals_row_label for v in r.values()))
        if is_totals and totals_row is None:
            totals_row = r
        else:
            data_rows.append(r)

    problems = []

    # 1) per-row reconciliation: sum(data cols) == row total
    if args.row_total:
        for i, r in enumerate(data_rows, start=1):
            s = sum(to_num(r[c]) for c in data_cols)
            t = to_num(r[args.row_total])
            if s != t:
                label = r.get(header[0], "") or r.get(header[1], "")
                problems.append(
                    f"ROW mismatch [{header[0]}={r.get(header[0],'?')} {label}]: "
                    f"cells sum to {s} but {args.row_total}={t} (diff {s - t:+})")

    # 2) per-column reconciliation: sum(rows) == totals-row figure
    col_sums = {c: sum(to_num(r[c]) for r in data_rows) for c in data_cols}
    if totals_row is not None:
        for c in data_cols:
            got = col_sums[c]
            want = to_num(totals_row.get(c))
            mark = "OK " if got == want else "XX "
            if got != want:
                problems.append(
                    f"COLUMN mismatch [{c}]: rows sum to {got} but totals-row "
                    f"says {want} (diff {got - want:+})")
            print(f"  {mark}{c}: rows={got}  totals-row={want}")
    else:
        print("  (no totals row given — column sums shown, not verified)")
        for c in data_cols:
            print(f"     {c}: {col_sums[c]}")

    # 3) grand total
    grand = sum(col_sums.values())
    if args.grand_total is not None:
        ok = grand == args.grand_total
        print(f"  grand total = {grand} (expected {args.grand_total}) "
              f"-> {'OK' if ok else 'MISMATCH'}")
        if not ok:
            problems.append(f"GRAND TOTAL mismatch: {grand} vs {args.grand_total}")
    else:
        print(f"  grand total (data cols) = {grand}")

    print(f"\nrows checked: {len(data_rows)}"
          + (f"  + 1 totals row" if totals_row is not None else ""))

    if problems:
        print(f"\n{len(problems)} problem(s) — re-read ONLY these spots:")
        for p in problems:
            print("  - " + p)
        sys.exit(1)
    else:
        print("\nAll checks reconcile. Extraction is trustworthy.")
        sys.exit(0)


if __name__ == "__main__":
    main()
