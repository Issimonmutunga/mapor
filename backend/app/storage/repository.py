"""Storage interface used by the API, plus the tabular (Sheets / JSON) implementation.

The frontend never knows which adapter is in use. A later PostgreSQL adapter only
has to implement `Storage`.
"""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timezone
from typing import Protocol

from .backends import Row, TableBackend
from .schema import TABLES


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


class Storage(Protocol):
    def upsert_user(self, email: str, display_name: str) -> Row: ...
    def get_user(self, user_id: str) -> Row | None: ...
    def list_projects(self, user_id: str) -> list[Row]: ...
    def get_project(self, project_id: str) -> Row | None: ...
    def create_project(self, user_id: str, name: str, description: str, level: str) -> Row: ...
    def update_project(self, project_id: str, user_id: str, fields: dict) -> Row: ...
    def archive_project(self, project_id: str, user_id: str) -> None: ...
    def get_classes(self, project_id: str) -> list[Row]: ...
    def get_class(self, class_id: str) -> Row | None: ...
    def create_class(self, project_id: str, user_id: str, name: str, colour: str, description: str) -> Row: ...
    def update_class(self, class_id: str, user_id: str, fields: dict) -> Row: ...
    def delete_class(self, class_id: str, user_id: str) -> int: ...
    def get_assignments(self, project_id: str) -> list[Row]: ...
    def apply_assignment_operations(self, project_id: str, user_id: str, operations: list[dict]) -> dict: ...
    def credit_balance(self, user_id: str) -> int: ...
    def credit_history(self, user_id: str, limit: int = 30) -> list[Row]: ...
    def add_credits(self, user_id: str, amount: int, kind: str, reference: str) -> tuple[Row, bool]: ...
    def spend_credits(self, user_id: str, amount: int, reference: str) -> tuple[Row, bool]: ...


class Table:
    """In-memory mirror of one tab, kept index-aligned with the backend."""

    def __init__(self, name: str, backend: TableBackend):
        self.name = name
        self.backend = backend
        self.columns = TABLES[name]
        self.rows: list[Row] = backend.load(name)

    def find(self, **match) -> list[tuple[int, Row]]:
        return [(i, r) for i, r in enumerate(self.rows) if all(r.get(k) == v for k, v in match.items())]

    def first(self, **match) -> Row | None:
        found = self.find(**match)
        return dict(found[0][1]) if found else None

    def append(self, rows: list[Row]) -> None:
        if not rows:
            return
        clean = [{c: str(r.get(c, "")) for c in self.columns} for r in rows]
        self.backend.append(self.name, clean)
        self.rows.extend(clean)

    def update(self, changes: list[tuple[int, Row]]) -> None:
        if not changes:
            return
        clean = [(i, {c: str(r.get(c, "")) for c in self.columns}) for i, r in changes]
        self.backend.update(self.name, clean)
        for i, r in clean:
            self.rows[i] = r

    def delete(self, indices: list[int]) -> None:
        if not indices:
            return
        self.backend.delete(self.name, indices)
        for i in sorted(indices, reverse=True):
            del self.rows[i]


class InsufficientCredits(Exception):
    def __init__(self, balance: int, needed: int):
        super().__init__(f"Needs {needed} credit(s), balance is {balance}")
        self.balance, self.needed = balance, needed


class TabularStorage:
    """Implements `Storage` on top of row tables.

    All writes are serialized through one lock: Google Sheets offers no transactions,
    so the process must be the single writer (run the API with one worker).
    """

    def __init__(self, backend: TableBackend):
        self.lock = threading.RLock()
        self.t = {name: Table(name, backend) for name in TABLES}
        self.seen_operations = {r["operation_id"] for r in self.t["ACTIVITY_LOG"].rows}

    # ---- activity log -------------------------------------------------
    def _log(self, user_id: str, project_id: str, op_type: str, entity_id: str,
             operation_id: str | None = None, status: str = "ok") -> Row:
        op_id = operation_id or new_id("op")
        self.seen_operations.add(op_id)
        return {
            "operation_id": op_id, "user_id": user_id, "project_id": project_id,
            "operation_type": op_type, "entity_id": entity_id, "timestamp": now_iso(), "status": status,
        }

    # ---- users --------------------------------------------------------
    def upsert_user(self, email: str, display_name: str) -> Row:
        email = email.strip().lower()
        with self.lock:
            users = self.t["USERS"]
            found = users.find(email=email)
            if found:
                i, row = found[0]
                row = {**row, "last_login": now_iso()}
                users.update([(i, row)])
                return dict(row)
            row = {
                "user_id": new_id("usr"), "email": email, "display_name": display_name[:80],
                "status": "active", "created_at": now_iso(), "last_login": now_iso(),
            }
            users.append([row])
            return row

    def get_user(self, user_id: str) -> Row | None:
        return self.t["USERS"].first(user_id=user_id)

    # ---- projects -----------------------------------------------------
    def list_projects(self, user_id: str) -> list[Row]:
        return [dict(r) for _, r in self.t["PROJECTS"].find(user_id=user_id, status="active")]

    def get_project(self, project_id: str) -> Row | None:
        return self.t["PROJECTS"].first(project_id=project_id)

    def create_project(self, user_id: str, name: str, description: str, level: str) -> Row:
        with self.lock:
            row = {
                "project_id": new_id("prj"), "user_id": user_id, "project_name": name,
                "description": description, "geographic_level": level, "status": "active",
                "created_at": now_iso(), "updated_at": now_iso(),
            }
            self.t["PROJECTS"].append([row])
            self.t["ACTIVITY_LOG"].append([self._log(user_id, row["project_id"], "create_project", row["project_id"])])
            return row

    def update_project(self, project_id: str, user_id: str, fields: dict) -> Row:
        with self.lock:
            i, row = self.t["PROJECTS"].find(project_id=project_id)[0]
            row = {**row, **fields, "updated_at": now_iso()}
            self.t["PROJECTS"].update([(i, row)])
            self.t["ACTIVITY_LOG"].append([self._log(user_id, project_id, "update_project", project_id)])
            return dict(row)

    def archive_project(self, project_id: str, user_id: str) -> None:
        self.update_project(project_id, user_id, {"status": "archived"})

    def _touch_project(self, project_id: str) -> None:
        found = self.t["PROJECTS"].find(project_id=project_id)
        if found:
            i, row = found[0]
            self.t["PROJECTS"].update([(i, {**row, "updated_at": now_iso()})])

    # ---- classes ------------------------------------------------------
    def get_classes(self, project_id: str) -> list[Row]:
        return [dict(r) for _, r in self.t["CLASSES"].find(project_id=project_id)]

    def get_class(self, class_id: str) -> Row | None:
        return self.t["CLASSES"].first(class_id=class_id)

    def create_class(self, project_id: str, user_id: str, name: str, colour: str, description: str) -> Row:
        with self.lock:
            row = {
                "class_id": new_id("cls"), "project_id": project_id, "class_name": name,
                "colour_hex": colour, "description": description, "created_at": now_iso(),
            }
            self.t["CLASSES"].append([row])
            self.t["ACTIVITY_LOG"].append([self._log(user_id, project_id, "create_class", row["class_id"])])
            return row

    def update_class(self, class_id: str, user_id: str, fields: dict) -> Row:
        with self.lock:
            i, row = self.t["CLASSES"].find(class_id=class_id)[0]
            row = {**row, **fields}
            self.t["CLASSES"].update([(i, row)])
            self.t["ACTIVITY_LOG"].append([self._log(user_id, row["project_id"], "update_class", class_id)])
            return dict(row)

    def delete_class(self, class_id: str, user_id: str) -> int:
        """Deletes the class; its units become unclassified (never reassigned)."""
        with self.lock:
            i, row = self.t["CLASSES"].find(class_id=class_id)[0]
            assigned = [idx for idx, _ in self.t["ASSIGNMENTS"].find(class_id=class_id)]
            self.t["ASSIGNMENTS"].delete(assigned)
            self.t["CLASSES"].delete([i])
            self.t["ACTIVITY_LOG"].append([self._log(user_id, row["project_id"], "delete_class", class_id)])
            return len(assigned)

    # ---- assignments --------------------------------------------------
    def get_assignments(self, project_id: str) -> list[Row]:
        return [dict(r) for _, r in self.t["ASSIGNMENTS"].find(project_id=project_id)]

    def apply_assignment_operations(self, project_id: str, user_id: str, operations: list[dict]) -> dict:
        """Apply a batch of operations: {operation_id, unit_ids, class_id|None, expected?}.

        - operation_id makes retries idempotent: a repeated id is reported as duplicate.
        - expected maps unit_id -> the updated_at the client last saw ("" = unassigned).
          A mismatch means someone changed that unit since; it is skipped and reported.
        """
        with self.lock:
            table = self.t["ASSIGNMENTS"]
            index = {r["geographic_unit_id"]: i for i, r in table.find(project_id=project_id)}
            appends: list[Row] = []
            updates: dict[int, Row] = {}
            deletes: set[int] = set()
            pending: dict[str, Row | None] = {}  # unit -> row after this batch (None = removed)
            logs: list[Row] = []
            results = []

            def current(unit: str) -> Row | None:
                if unit in pending:
                    return pending[unit]
                i = index.get(unit)
                return table.rows[i] if i is not None else None

            for op in operations:
                op_id = op["operation_id"]
                if op_id in self.seen_operations:
                    results.append({"operation_id": op_id, "status": "duplicate", "conflicts": []})
                    continue
                expected = op.get("expected") or {}
                conflicts = []
                stamp = now_iso()
                for unit in op["unit_ids"]:
                    cur = current(unit)
                    if unit in expected and expected[unit] != (cur["updated_at"] if cur else ""):
                        conflicts.append(unit)
                        continue
                    if op["class_id"] is None:
                        if cur is None:
                            continue
                        pending[unit] = None
                        if unit in index:
                            deletes.add(index[unit])
                            updates.pop(index[unit], None)
                        continue
                    row = {
                        "assignment_id": cur["assignment_id"] if cur else new_id("asg"),
                        "project_id": project_id, "geographic_unit_id": unit,
                        "class_id": op["class_id"], "updated_at": stamp, "updated_by": user_id,
                    }
                    pending[unit] = row
                    if unit in index:
                        deletes.discard(index[unit])
                        updates[index[unit]] = row
                if conflicts and len(conflicts) == len(op["unit_ids"]):
                    status = "conflict"
                else:
                    status = "partial" if conflicts else "applied"
                logs.append(self._log(user_id, project_id, "assign" if op["class_id"] else "unassign",
                                      ",".join(op["unit_ids"])[:500], op_id, status))
                results.append({"operation_id": op_id, "status": status, "conflicts": conflicts})

            for unit, row in pending.items():
                if row is not None and unit not in index:
                    appends.append(row)

            table.update([(i, r) for i, r in updates.items() if i not in deletes])
            table.append(appends)
            table.delete(sorted(deletes))
            self.t["ACTIVITY_LOG"].append(logs)
            if pending:
                self._touch_project(project_id)

            touched = {u for op in operations for u in op["unit_ids"]}
            state = {r["geographic_unit_id"]: r for _, r in table.find(project_id=project_id)
                     if r["geographic_unit_id"] in touched}
            return {
                "results": results,
                "assignments": list(state.values()),
                "removed": sorted(touched - set(state)),
            }

    # ---- credits ------------------------------------------------------
    # CREDIT_TRANSACTIONS is the ledger and the source of truth: the balance is the sum of a user's rows.
    # WALLET mirrors the balance for people reading the sheet. Each (user, reference) is charged or
    # credited at most once, so retries and double clicks never charge twice. Check-and-append runs
    # under the storage lock in the single API process; Sheets itself offers no transactions.
    def credit_balance(self, user_id: str) -> int:
        return sum(int(r["amount"] or 0) for _, r in self.t["CREDIT_TRANSACTIONS"].find(user_id=user_id, status="ok"))

    def credit_history(self, user_id: str, limit: int = 30) -> list[Row]:
        rows = [dict(r) for _, r in self.t["CREDIT_TRANSACTIONS"].find(user_id=user_id)]
        return sorted(rows, key=lambda r: r["created_at"], reverse=True)[:limit]

    def _ledger(self, user_id: str, amount: int, kind: str, reference: str) -> tuple[Row, bool]:
        ledger = self.t["CREDIT_TRANSACTIONS"]
        existing = ledger.first(user_id=user_id, reference=reference, transaction_type=kind)
        if existing:
            return existing, False
        row = {
            "transaction_id": new_id("txn"), "user_id": user_id, "transaction_type": kind,
            "amount": str(amount), "reference": reference, "status": "ok", "created_at": now_iso(),
        }
        ledger.append([row])
        self._mirror_wallet(user_id)
        return row, True

    def _mirror_wallet(self, user_id: str) -> None:
        wallet = self.t["WALLET"]
        row = {"user_id": user_id, "balance": str(self.credit_balance(user_id)), "updated_at": now_iso()}
        found = wallet.find(user_id=user_id)
        if found:
            wallet.update([(found[0][0], row)])
        else:
            wallet.append([row])

    def add_credits(self, user_id: str, amount: int, kind: str, reference: str) -> tuple[Row, bool]:
        """Record a top-up. Returns (row, created); a repeated reference returns the first row."""
        if amount <= 0:
            raise ValueError("amount must be positive")
        with self.lock:
            return self._ledger(user_id, amount, kind, reference)

    def spend_credits(self, user_id: str, amount: int, reference: str) -> tuple[Row, bool]:
        """Charge credits once per reference. Returns (row, charged_now); raises InsufficientCredits."""
        with self.lock:
            existing = self.t["CREDIT_TRANSACTIONS"].first(user_id=user_id, reference=reference, transaction_type="spend")
            if existing:
                return existing, False
            balance = self.credit_balance(user_id)
            if balance < amount:
                raise InsufficientCredits(balance, amount)
            return self._ledger(user_id, -amount, "spend", reference)
