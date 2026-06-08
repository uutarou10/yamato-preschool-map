---
name: yamato-availability
description: Use when updating Yamato Preschool Map's public/availability.json from Yamato City's 保育所等受入可能児童数 latest PDF and 保育所等保留児童数 latest Excel, including required reporting of unmatched or failed preschool updates.
---

# Yamato Availability Update

Use this skill in the `yamato-preschool-map` repo to refresh `public/availability.json`.

## Workflow

1. Open the official source page:
   `https://www.city.yamato.lg.jp/section/ehon_no_machi/purpose/O/O00007.html`
2. Confirm these links in the "保育所等の受入可能児童数と保留児童数" section:
   - "保育所等受入可能児童数" -> `最新分(PDF)`
   - "保育所等保留児童数" -> `最新分(Excel)`
3. Run the updater from the repo root:
   ```bash
   python3 scripts/update_availability.py --report /tmp/availability-update-report.json
   ```
   If network access is blocked, rerun the same command with the required approval.
4. Inspect the command output and `/tmp/availability-update-report.json`.
   Report every `failedUpdates`, `missingUpdates`, and `unmatchedWaitingRows` item in the final response.
5. Validate the JSON:
   ```bash
   python3 -m json.tool public/availability.json >/dev/null
   npm run typecheck
   ```

## Important PDF Note

Yamato City's latest `ukeirekanou.pdf` is currently image-only. The repo updater downloads the PDF but preserves available counts already present in `public/availability.json` because deterministic PDF table extraction is not reliable.

Before committing or presenting the result, render or view the latest PDF and confirm it matches the available counts already in `public/availability.json`. If the PDF month has changed and the JSON has not yet been updated from that PDF, update the available counts from the PDF first, then rerun the updater so the waiting counts from Excel are merged.

## Expected Output

The final JSON shape must remain:

```json
{
  "lastUpdated": "YYYY-MM-DD",
  "availability": {
    "1": {
      "0": { "type": "waiting", "count": 1 },
      "1": { "type": "na" },
      "2": { "type": "available", "count": 2 }
    }
  }
}
```

For each preschool age class:

- PDF available count > 0 -> `{ "type": "available", "count": n }`
- Else Excel waiting count > 0 -> `{ "type": "waiting", "count": n }`
- Else -> `{ "type": "na" }`
