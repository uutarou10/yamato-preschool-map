---
name: yamato-hoiku-ukeire
description: >-
  Extract the per-facility, per-age availability counts (受入可能児童数) from
  Yamato City's monthly "保育所等の受入可能児童数一覧表" PDF and output them as a
  clean CSV. Use this skill whenever the user provides that PDF — typically named
  like ukeirekanou.pdf, titled "YYYY年M月保育所等の受入可能児童数一覧表", an A4
  2-page file where page 1 is the availability table and page 2 is a map — and
  wants the numbers / 人数データ / 空き状況 pulled out, turned into CSV or a
  spreadsheet, or "read". Trigger it for any same-format Yamato nursery
  availability sheet even if the user only says "このPDFの人数を出して" or
  "受入可能数をCSVにして". This is a format-specific extractor, not a general PDF
  tool.
---

# 大和市 保育所等 受入可能児童数一覧表 → CSV

## What this PDF is (the fixed format)

Yamato City publishes this PDF monthly. Assume this exact shape and exploit it:

- **A4, 2 pages.** **Page 1 = the data table** you want. Page 2 = a city map of
  facilities plus an online-application notice. You normally only need page 1.
- **Page 1 has NO text layer.** The table is drawn as vector graphics, so
  `pdftotext` and `pdfimages` both return nothing for page 1. Do not waste time
  trying to copy text — go straight to rasterizing and reading visually.
- **Title** on page 1: `YYYY年M月保育所等の受入可能児童数一覧表` (the month
  changes; read it to label the output). A "公開" date sits top-right.
- **Two sub-tables side by side** on page 1. Left sub-table holds the lower No.
  range (≈1–45), right sub-table the upper range (≈46–94), and the right
  sub-table ends with a **合計 (totals) row** at the bottom.
- **Columns (both sub-tables, in this order):**
  `No.` | `施設名` | `0歳` | `1歳` | `2歳` | `3歳` | `4歳` | `5歳` | `合計`
- **`No.` repeats for 本園/分園.** Some numbers appear twice — a main facility and
  its 分園 share a No. (commonly 25, 32, 38, 39, 43). So ~94 numbers map to ~99
  facility rows. Output one row per facility line, keeping the duplicate No.

### Cell meaning (the source's own legend)

- A **number** = the count of children that facility can still accept in that
  age class.
- A **blank / empty** cell = **0** (no current opening).
- A **gray-shaded** cell = the facility does **not run** that age class
  (地域型保育 = 0–2歳 only; 幼稚園型認定こども園 often 3–5歳 only). Output this as
  `-`, distinct from a real 0.

## Procedure

### 1. Rasterize page 1 at 300 DPI

The PDF is at `/mnt/user-data/uploads/` (or wherever the user put it). Page 1 is
a dense number grid, so use 300 DPI.

```bash
pdftoppm -jpeg -r 300 -f 1 -l 1 ukeirekanou.pdf /tmp/pg
ls /tmp/pg-*.jpg          # find the actual filename
```

`view` the whole page once to confirm the title (for the month label) and to
spot the 合計 row position.

### 2. Read it in cropped sections, isolating the numbers

Reading 99 rows at once causes column-misalignment errors. Crop. These
fractions of the 300 DPI page (≈2481×3509) are a reliable starting recipe;
nudge them if a month's layout shifts slightly:

```python
from PIL import Image
im = Image.open('/tmp/pg-1.jpg'); w, h = im.size
# Whole sub-tables (labels + numbers), to read 施設名 and structure:
im.crop((int(w*0.02), int(h*0.11), int(w*0.50), int(h*0.55))).save('/tmp/L_top.png')
im.crop((int(w*0.02), int(h*0.53), int(w*0.50), int(h*0.93))).save('/tmp/L_bot.png')
im.crop((int(w*0.50), int(h*0.11), int(w),      int(h*0.55))).save('/tmp/R_top.png')
im.crop((int(w*0.50), int(h*0.53), int(w),      int(h*0.93))).save('/tmp/R_bot.png')
# Numbers-only strips (labels removed) — re-read counts here to fix alignment:
im.crop((int(w*0.27), int(h*0.11), int(w*0.50), int(h*0.55))).save('/tmp/Lnum_top.png')
im.crop((int(w*0.27), int(h*0.53), int(w*0.50), int(h*0.92))).save('/tmp/Lnum_bot.png')
im.crop((int(w*0.75), int(h*0.11), int(w),      int(h*0.55))).save('/tmp/Rnum_top.png')
im.crop((int(w*0.75), int(h*0.53), int(w),      int(h*0.92))).save('/tmp/Rnum_bot.png')
```

Read the label crops for `No.` + `施設名`, then read the numbers-only strips for
the six age columns + `合計`. Record every row as structured data immediately
(a Python list), using the encoding above (number / `0` / `None`→`-`).

**Also capture the 合計 row** (bottom of the right sub-table) as a row labeled
`合計` with its six per-age column totals. That row is your ground truth.

### 3. Validate against the printed 合計 row (do not skip)

Vision's failure here is alignment, not digits. The source prints the answer, so
check against it. Write the data — including the `合計` row — to a CSV, then:

```bash
python scripts/validate_table.py /tmp/extracted.csv \
  --data-cols "0歳,1歳,2歳,3歳,4歳,5歳" \
  --row-total "合計" \
  --totals-row-label "合計"
```

It verifies (a) each facility row's six cells sum to its `合計` column, and
(b) each age column summed over facilities equals the printed 合計 row. It names
the exact row/column that fails. **Re-crop and re-read only those cells**, then
re-run until everything reconciles. A column off by a little almost always means
one value slipped into an adjacent age column or one row was missed — look there
first. Never hand back data that hasn't reconciled.

(If a future month's sheet somehow lacks a 合計 row, read the table a second,
independent time and diff the two readings instead.)

### 4. Output the CSV

Write the final CSV to `/mnt/user-data/outputs/`, then present it.

- **Filename:** `yamato_ukeire_YYYYMM.csv` using the month from the title.
- **Header (exact, in order):** `No.,施設名,0歳,1歳,2歳,3歳,4歳,5歳,合計`
- One row per facility line; keep duplicate `No.` for 本園/分園.
- Whether to include the trailing `合計` row in the delivered file is the user's
  call — by default include the facility rows only and mention you verified
  against the totals row.
- Encode with `utf-8-sig` (BOM) so Japanese opens correctly in Excel.

Close with a brief note: the month/公開 date read from the title, confirmation
that the six age columns reconcile with the printed 合計 row (state the totals),
and the legend (number = 受入可能数, `0` = 空きなし, `-` = クラス設定なし).

If the user wants Excel or a filtered/pivot view (e.g. only facilities with a
0歳 opening), build it from the verified CSV.

## Bundled resources

- `scripts/validate_table.py` — row/column checksum validator. Treats `-`,
  blank, and `N/A` as 0; run with `--help` for options.
