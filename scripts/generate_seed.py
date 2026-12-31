"""Usage: python3 scripts/generate_seed.py <folder with the two .xlsx rate lists>"""
import sys, glob, re, collections, openpyxl

SECTIONS = [("TASKI", "Taski"), ("CHEMICAL", "Housekeeping Chemicals"), ("TOOLS", "Tools"), ("DUSTER", "Floor Dusters & Cloths"),
            ("BROOM", "Brooms"), ("GARBAGE", "Garbage Bags"), ("BACKET", "Buckets, Dustbins & Plastic"), ("DISPOSABLE", "Disposables & Packaging")]
KEYWORDS = [("GARBAGE", "Garbage Bags"), ("BROOM", "Brooms"), ("TISSUE|NAPKIN|ROLL|ROLE", "Disposables & Packaging"),
            ("DUSTER|CLOTH", "Floor Dusters & Cloths"), ("ACID|CLEANER|PHENYL|HAND WASH|COLIN|DOMESKY|FRESHNER|ODONIL|CUBE", "Housekeeping Chemicals")]

def q(v):
    return "null" if v is None else "'" + " ".join(str(v).split()).replace("'", "''") + "'"

items, mismatched = [], []
for path in sorted(glob.glob(sys.argv[1] + "/*.xlsx")):
    sitapura, section = "ento" in path, None
    for row in openpyxl.load_workbook(path, data_only=True).worksheets[0].iter_rows(values_only=True):
        c = [x for x in row if x not in (None, "")]
        if sitapura:
            if not c or c[-1] not in ("Active", "Inactive"):
                continue
            name, group, uom, rate = c[0], str(c[1]), c[2], float(c[-2])
            gst = float(re.search(r"GST (\d+)", " ".join(map(str, c)))[1])
            cat = next((n for k, n in KEYWORDS if re.search(k, name.upper())), "Tools")
            hindi = group if re.search("[\u0900-\u097f]", group) else None
            items.append((cat, name, hindi, uom, rate, gst, "sitapura", c[-1] == "Active"))
        elif len(c) == 1 or "GST SLAB" in c:
            section = next((n for k, n in SECTIONS if k in str(c[0]).upper()), section)
        elif len(c) == 6 and isinstance(c[0], int):
            _, name, uom, gst, with_gst, rate = c
            if abs(float(rate) * (1 + float(gst)) - float(with_gst)) > 1:
                mismatched.append((name, rate, gst, with_gst))
            items.append((section, name, None, uom, float(rate), round(float(gst) * 100), "pratap_nagar", True))

cats = sorted({i[0] for i in items})
rows = ",\n".join(f"({q(a)},{q(b)},{q(h)},{q(u)},{r},{g},'{l}',{str(on).lower()})" for a, b, h, u, r, g, l, on in items)
open("supabase/seed.sql", "w").write(
    "insert into categories (name) values " + ",".join(f"({q(c)})" for c in cats) + " on conflict (name) do nothing;\n"
    "insert into products (category_id,name_en,name_hi,uom,base_rate,gst_percent,price_list,is_active)\n"
    "select c.id,v.n,v.h,v.u,v.r,v.g,v.l,v.a from (values\n" + rows +
    ") v(cat,n,h,u,r,g,l,a) join categories c on c.name=v.cat\nwhere not exists (select 1 from products);\n")
dupes = [k for k, n in collections.Counter((i[6], " ".join(i[1].split()).upper()) for i in items).items() if n > 1]
print(len(items), "items", dict(collections.Counter(i[0] for i in items)))
print("GST mismatches:", mismatched, "\nDuplicates:", dupes)
