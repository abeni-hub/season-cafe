import csv
from decimal import Decimal, InvalidOperation
import io
import zipfile
from typing import Any
from xml.sax.saxutils import escape


def _xml_safe_text(value: Any) -> str:
    text = "" if value is None else str(value)
    return "".join(
        ch for ch in text if ch in ("\t", "\n", "\r") or ord(ch) >= 0x20
    )


def _excel_col_letter(index_zero_based: int) -> str:
    idx = index_zero_based + 1
    letters: list[str] = []
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))


def _sanitize_sheet_name(name: str, fallback: str) -> str:
    invalid = set('[]:*?/\\')
    cleaned = "".join("_" if ch in invalid else ch for ch in (name or "").strip())[:31]
    return cleaned or fallback


def build_xlsx_workbook(sheets: list[tuple[str, list[list[Any]]]]) -> bytes:
    """Build a valid Office Open XML (.xlsx) workbook in memory using Python stdlib."""
    buf = io.BytesIO()
    resolved_sheets: list[tuple[str, list[list[Any]]]] = []
    used_names: set[str] = set()
    for idx, (title, rows) in enumerate(sheets, start=1):
        base = _sanitize_sheet_name(title, f"Sheet{idx}")
        candidate = base
        suffix = 1
        while candidate in used_names:
            tail = f"_{suffix}"
            candidate = f"{base[: 31 - len(tail)]}{tail}"
            suffix += 1
        used_names.add(candidate)
        resolved_sheets.append((candidate, rows))

    content_types_overrides = "\n".join(
        f'  <Override PartName="/xl/worksheets/sheet{i}.xml" '
        f'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        for i in range(1, len(resolved_sheets) + 1)
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        '  <Default Extension="xml" ContentType="application/xml"/>\n'
        '  <Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\n'
        '  <Override PartName="/xl/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>\n'
        f"{content_types_overrides}\n"
        "</Types>"
    )

    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        '  <Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>\n'
        "</Relationships>"
    )

    workbook_sheets_xml = "\n".join(
        f'    <sheet name="{escape(sheet_name)}" sheetId="{i}" r:id="rId{i}"/>'
        for i, (sheet_name, _) in enumerate(resolved_sheets, start=1)
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\n'
        "  <sheets>\n"
        f"{workbook_sheets_xml}\n"
        "  </sheets>\n"
        "</workbook>"
    )

    workbook_rels_items = "\n".join(
        f'  <Relationship Id="rId{i}" '
        f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        f'Target="worksheets/sheet{i}.xml"/>'
        for i in range(1, len(resolved_sheets) + 1)
    )
    styles_rel_id = len(resolved_sheets) + 1
    workbook_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        f"{workbook_rels_items}\n"
        f'  <Relationship Id="rId{styles_rel_id}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>\n'
        "</Relationships>"
    )

    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n'
        '  <fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        "</fonts>\n"
        '  <fills count="2">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        "</fills>\n"
        '  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\n'
        '  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>\n'
        '  <cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        "</cellXfs>\n"
        '  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>\n'
        "</styleSheet>"
    )

    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml.encode("utf-8"))
        zf.writestr("_rels/.rels", root_rels_xml.encode("utf-8"))
        zf.writestr("xl/workbook.xml", workbook_xml.encode("utf-8"))
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels_xml.encode("utf-8"))
        zf.writestr("xl/styles.xml", styles_xml.encode("utf-8"))

        for sheet_idx, (_, rows) in enumerate(resolved_sheets, start=1):
            row_xml_parts: list[str] = []
            for r_idx, row in enumerate(rows, start=1):
                style_attr = ' s="1"' if r_idx == 1 else ""
                cell_parts: list[str] = []
                for c_idx, val in enumerate(row):
                    coord = f"{_excel_col_letter(c_idx)}{r_idx}"
                    if isinstance(val, bool):
                        cell_parts.append(f'<c r="{coord}"{style_attr} t="b"><v>{1 if val else 0}</v></c>')
                    elif isinstance(val, (int, float, Decimal)):
                        cell_parts.append(f'<c r="{coord}"{style_attr} t="n"><v>{val}</v></c>')
                    else:
                        text = escape(_xml_safe_text(val))
                        cell_parts.append(
                            f'<c r="{coord}"{style_attr} t="inlineStr"><is><t>{text}</t></is></c>'
                        )
                row_xml_parts.append(f'    <row r="{r_idx}">{"".join(cell_parts)}</row>')

            sheet_xml = (
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n'
                "  <sheetData>\n"
                f"{chr(10).join(row_xml_parts)}\n"
                "  </sheetData>\n"
                "</worksheet>"
            )
            zf.writestr(f"xl/worksheets/sheet{sheet_idx}.xml", sheet_xml.encode("utf-8"))

    return buf.getvalue()


def _pdf_escape(text: Any) -> str:
    raw = "" if text is None else str(text)
    ascii_safe = raw.encode("latin-1", "replace").decode("latin-1")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf_report(
    *,
    title: str,
    subtitle: str,
    sections: list[tuple[str, list[str], list[list[Any]]]],
) -> bytes:
    """Build a valid multi-page A4 PDF 1.4 summary report using standard PDF Type1 fonts."""
    page_width = 595
    page_height = 842
    left_margin = 36

    lines_to_draw: list[tuple[str, int, str]] = [
        ("F2", 15, title),
        ("F1", 9, subtitle),
        ("F1", 9, ""),
    ]

    for sec_title, headers, rows in sections:
        lines_to_draw.append(("F2", 11, sec_title))
        if headers:
            col_count = max(1, len(headers))
            col_chars = max(8, min(28, int(92 / col_count)))
            header_line = " | ".join(str(h)[:col_chars].ljust(col_chars) for h in headers)
            lines_to_draw.append(("F3", 8, header_line))
            lines_to_draw.append(("F3", 8, "-" * min(105, len(header_line))))
        for row in rows:
            col_count = max(1, len(headers) if headers else len(row))
            col_chars = max(8, min(28, int(92 / col_count)))
            row_line = " | ".join(
                ("" if cell is None else str(cell))[:col_chars].ljust(col_chars) for cell in row
            )
            lines_to_draw.append(("F3", 8, row_line))
        lines_to_draw.append(("F1", 9, ""))

    pages_ops: list[list[str]] = [[]]
    y = page_height - 44

    for font_key, font_size, text in lines_to_draw:
        line_step = font_size + 5
        if y - line_step < 40:
            pages_ops.append([])
            y = page_height - 44
        if text:
            escaped = _pdf_escape(text)
            pages_ops[-1].append(
                f"BT /{font_key} {font_size} Tf {left_margin} {y} Td ({escaped}) Tj ET"
            )
        y -= line_step

    # PDF objects: 1=Catalog, 2=Pages, 3=Helvetica, 4=Helvetica-Bold, 5=Courier, then pairs of (Page, Content)
    objects: list[bytes] = []

    num_pages = len(pages_ops)
    first_page_obj = 6
    page_obj_ids = [first_page_obj + idx * 2 for idx in range(num_pages)]
    kids_ref = " ".join(f"{pid} 0 R" for pid in page_obj_ids)

    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append(
        f"2 0 obj\n<< /Type /Pages /Kids [{kids_ref}] /Count {num_pages} >>\nendobj\n".encode(
            "ascii"
        )
    )
    objects.append(
        b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
    )
    objects.append(
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n"
    )
    objects.append(
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n"
    )

    for idx, ops in enumerate(pages_ops):
        page_id = first_page_obj + idx * 2
        content_id = page_id + 1
        stream_bytes = "\n".join(ops).encode("latin-1", "replace")
        page_dict = (
            f"{page_id} 0 obj\n"
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_width} {page_height}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> "
            f"/Contents {content_id} 0 R >>\nendobj\n"
        ).encode("ascii")
        content_obj = (
            f"{content_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )
        objects.append(page_dict)
        objects.append(content_obj)

    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(out.tell())
        out.write(obj)

    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.write(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        out.write(f"{offset:010d} 00000 n \n".encode("ascii"))
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return out.getvalue()


def _csv_safe_cell(value: Any) -> str:
    """Serialize cell value for CSV and guard against Excel formula injection."""
    if value is None:
        return ""
    if isinstance(value, (int, float, Decimal)) and not isinstance(value, bool):
        return str(value)
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        if text[0] == "-":
            try:
                Decimal(text)
                return text
            except InvalidOperation:
                pass
        return f"'{text}"
    return text


def build_csv_export(rows: list[list[Any]]) -> bytes:
    """Build UTF-8 BOM CSV bytes compatible with Excel and browser downloads."""
    text_buf = io.StringIO()
    writer = csv.writer(text_buf, lineterminator="\r\n")
    for row in rows:
        writer.writerow([_csv_safe_cell(val) for val in row])
    return ("\ufeff" + text_buf.getvalue()).encode("utf-8")
