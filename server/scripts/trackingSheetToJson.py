"""
Convert the "Project Details" tab of the Project Tracking Sheet (.xlsx) into the
JSON that scripts/importTrackingSheet.ts reads. Standard library only.

Usage (from server/):
  python3 -I scripts/trackingSheetToJson.py "/path/to/_Tracking Sheet.xlsx" > scripts/data/tracking_sheet_parsed.json

Columns (row 3 headers): B Client Name, C Project Address, D Refered By,
E Staging Date, F Initial Bid, G Discount, H Final Offer, I Special Purchases,
J-M Staging Day (Mover Cost, Labor, Other Expenses, Notes),
N-Q De Staging Day (Mover Cost, Labor, Other Expenses, Notes), R Income.
"""
import datetime
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
SHEET_NAME = "Project Details"
FIRST_DATA_ROW = 4

COLUMNS = {
    "B": "client", "C": "address", "D": "referred_by", "E": "staging_date",
    "F": "initial_bid", "G": "discount", "H": "final_offer", "I": "special_purchases",
    "J": "stage_mover_cost", "K": "stage_labor_cost", "L": "stage_other_cost", "M": "stage_notes",
    "N": "destage_mover_cost", "O": "destage_labor_cost", "P": "destage_other_cost", "Q": "destage_notes",
    "R": "income",
}
TEXT = {"client", "address", "referred_by", "stage_notes", "destage_notes"}


def text_of(el):
    return "".join(t.text or "" for t in el.iter("{%s}t" % NS["m"]))


def main(path):
    z = zipfile.ZipFile(path)
    shared = [text_of(si) for si in ET.fromstring(z.read("xl/sharedStrings.xml"))] if "xl/sharedStrings.xml" in z.namelist() else []
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    target = None
    for sh in wb.find("m:sheets", NS):
        if sh.get("name", "").strip() == SHEET_NAME:
            target = rels[sh.get("{%s}id" % REL_NS)]
    if target is None:
        sys.exit(f'No "{SHEET_NAME}" sheet found')
    target = target.lstrip("/")
    if not target.startswith("xl/"):
        target = "xl/" + target
    sheet = ET.fromstring(z.read(target))

    out = []
    for row in sheet.find("m:sheetData", NS):
        if int(row.get("r")) < FIRST_DATA_ROW:
            continue
        rec = {}
        for c in row:
            col = re.match(r"[A-Z]+", c.get("r")).group(0)
            key = COLUMNS.get(col)
            if not key:
                continue
            t = c.get("t")
            if t == "inlineStr":
                val = text_of(c)
            else:
                v = c.find("m:v", NS)
                if v is None or v.text is None:
                    continue
                val = shared[int(v.text)] if t == "s" else v.text
            val = val.strip()
            if val == "":
                continue
            if key in TEXT:
                rec[key] = re.sub(r"\s+", " ", val)
            elif key == "staging_date":
                try:
                    rec[key] = (datetime.date(1899, 12, 30) + datetime.timedelta(days=float(val))).isoformat()
                except ValueError:
                    rec[key] = None
            else:
                try:
                    rec[key] = round(float(val), 2)
                except ValueError:
                    pass
        # Rows with no client are blank or the totals row.
        if rec.get("client"):
            out.append({k: rec.get(k) for k in COLUMNS.values()})
    json.dump(out, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
