"""Row-level table backends. Both keep an in-memory copy and write through.

`TabularStorage` (repository.py) sits on top of these and is the only thing that
knows about projects, classes and assignments.
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Protocol

from .schema import TABLES

Row = dict[str, str]


class TableBackend(Protocol):
    def load(self, table: str) -> list[Row]: ...
    def append(self, table: str, rows: list[Row]) -> None: ...
    def update(self, table: str, changes: list[tuple[int, Row]]) -> None: ...
    def delete(self, table: str, indices: list[int]) -> None: ...


class JsonFileBackend:
    """Development backend: a single JSON file, rewritten atomically on each change."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self.data: dict[str, list[Row]] = {name: [] for name in TABLES}
        if self.path.exists():
            stored = json.loads(self.path.read_text(encoding="utf-8"))
            for name in TABLES:
                self.data[name] = stored.get(name, [])

    def _flush(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.data, f, indent=1)
        os.replace(tmp, self.path)

    def load(self, table: str) -> list[Row]:
        return [dict(r) for r in self.data[table]]

    def append(self, table: str, rows: list[Row]) -> None:
        self.data[table].extend(dict(r) for r in rows)
        self._flush()

    def update(self, table: str, changes: list[tuple[int, Row]]) -> None:
        for index, row in changes:
            self.data[table][index] = dict(row)
        self._flush()

    def delete(self, table: str, indices: list[int]) -> None:
        for index in sorted(indices, reverse=True):
            del self.data[table][index]
        self._flush()


class SheetsBackend:
    """Central Google Spreadsheet, accessed only from the backend via a service account.

    Values are written with valueInputOption=RAW, so user text is never parsed as a
    formula inside Sheets. Each call below is one API request regardless of row count.
    """

    def __init__(self, spreadsheet_id: str, service_account_file: str = "", service_account_json: str = ""):
        import gspread  # imported lazily so the dev setup does not need credentials

        if service_account_json:
            client = gspread.service_account_from_dict(json.loads(service_account_json))
        else:
            client = gspread.service_account(filename=service_account_file)
        self.sheet = client.open_by_key(spreadsheet_id)
        existing = {ws.title: ws for ws in self.sheet.worksheets()}
        self.ws = {}
        for name, columns in TABLES.items():
            ws = existing.get(name) or self.sheet.add_worksheet(name, rows=100, cols=len(columns))
            header = ws.row_values(1)
            if header != columns:
                if header:
                    raise RuntimeError(f"Tab {name} has unexpected header {header}; expected {columns}")
                ws.update([columns], "A1", value_input_option="RAW")
            self.ws[name] = ws

    def load(self, table: str) -> list[Row]:
        columns = TABLES[table]
        values = self.ws[table].get_all_values()[1:]
        return [{c: (v[i] if i < len(v) else "") for i, c in enumerate(columns)} for v in values]

    def append(self, table: str, rows: list[Row]) -> None:
        columns = TABLES[table]
        self.ws[table].append_rows(
            [[r.get(c, "") for c in columns] for r in rows],
            value_input_option="RAW",
            insert_data_option="INSERT_ROWS",
            table_range="A1",
        )

    def update(self, table: str, changes: list[tuple[int, Row]]) -> None:
        columns = TABLES[table]
        last_col = chr(ord("A") + len(columns) - 1)
        data = [
            {"range": f"A{i + 2}:{last_col}{i + 2}", "values": [[r.get(c, "") for c in columns]]}
            for i, r in changes
        ]
        self.ws[table].batch_update(data, value_input_option="RAW")

    def delete(self, table: str, indices: list[int]) -> None:
        sheet_id = self.ws[table].id
        requests = [
            {"deleteDimension": {"range": {
                "sheetId": sheet_id, "dimension": "ROWS", "startIndex": i + 1, "endIndex": i + 2,
            }}}
            for i in sorted(indices, reverse=True)
        ]
        if requests:
            self.sheet.batch_update({"requests": requests})
