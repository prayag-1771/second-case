"""Exact counting, in SQL.

On Meko this is the datapack's own Postgres database (set DATABASE_URL). Without one it is
SQLite. The same statements run on both. Every row belongs to one replay, so visitors of
the web app share a database without counting each other's cases.
"""
from __future__ import annotations

import copy
import sqlite3
import threading
from pathlib import Path

from .signals import Signal

TABLES = (
    """CREATE TABLE IF NOT EXISTS signals (
        case_code TEXT, version INTEGER, hospital TEXT, sign TEXT, age_band TEXT,
        medicine TEXT, batch TEXT, day INTEGER, seal TEXT, replay TEXT, PRIMARY KEY (replay, case_code, version))""",
    """CREATE TABLE IF NOT EXISTS deliveries (
        shop TEXT, area TEXT, wholesaler TEXT, medicine TEXT, batch TEXT, packs INTEGER, day INTEGER)""",
    """CREATE TABLE IF NOT EXISTS bottles (
        shop TEXT, medicine TEXT, batch TEXT, shelf INTEGER, back INTEGER, day INTEGER, replay TEXT, PRIMARY KEY (replay, shop, medicine, batch))""",
    "CREATE TABLE IF NOT EXISTS makers (medicine TEXT PRIMARY KEY, maker TEXT)",
    "CREATE TABLE IF NOT EXISTS taken (hospital TEXT, medicine TEXT, patients INTEGER, PRIMARY KEY (hospital, medicine))",
)


class Records:
    def __init__(self, url: str = "", path: Path | str = ":memory:"):
        self.lock = threading.RLock()
        self.replay = ""
        self.postgres = url.startswith("postgres")
        if self.postgres:
            import psycopg

            self.db = psycopg.connect(url, autocommit=True)
        else:
            if path != ":memory:":
                Path(path).parent.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        for table in TABLES:
            self.run(table)

    @property
    def kind(self) -> str:
        return "Postgres in the datapack" if self.postgres else "SQLite"

    def run(self, sql: str, args: tuple = ()) -> list[tuple]:
        with self.lock:
            done = self.db.execute(sql.replace("?", "%s") if self.postgres else sql, args)
            return done.fetchall() if done.description else []

    def of(self, replay: str) -> "Records":
        """The same database, for one replay only."""
        one = copy.copy(self)
        one.replay = replay
        return one

    def keep(self, s: Signal) -> None:
        self.run("INSERT INTO signals VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                 (s.case, s.version, s.hospital, s.sign, s.age_band, s.medicine, s.batch, s.day, s.seal, self.replay))

    def recent(self, sign: str, day: int, days: int) -> list[Signal]:
        """The newest version of each case with this sign in the last `days` days."""
        rows = self.run("""SELECT s.case_code, s.version, s.hospital, s.sign, s.age_band, s.medicine, s.batch, s.day, s.seal
            FROM signals s JOIN (SELECT case_code, MAX(version) AS newest FROM signals WHERE replay = ? GROUP BY case_code) n
            ON n.case_code = s.case_code AND n.newest = s.version
            WHERE s.replay = ? AND s.sign = ? AND s.day <= ? AND s.day > ? ORDER BY s.day, s.case_code""", (self.replay, self.replay, sign, day, day - days))
        return [Signal(*row) for row in rows]

    def stock(self, data: dict) -> None:
        """Lists that are the same for every replay: the wholesalers' deliveries, who makes which medicine,
        and how many patients each hospital saw with each medicine before the first day."""
        self._fill("deliveries", [tuple(r[k] for k in ("shop", "area", "wholesaler", "medicine", "batch", "packs", "day")) for r in data["deliveries"]])
        self._fill("makers", list(data["makers"].items()))
        self._fill("taken", [(h, m, n) for h, row in data["taken"].items() for m, n in row.items()])

    def _fill(self, table: str, rows: list[tuple]) -> None:
        with self.lock:
            if self.run(f"SELECT COUNT(*) FROM {table}")[0][0] == len(rows):
                return
            self.run(f"DELETE FROM {table}")
            for row in rows:
                self.run(f"INSERT INTO {table} VALUES ({','.join('?' * len(row))})", row)

    def maker(self, medicine: str) -> tuple[str, list[str]]:
        """Who makes this medicine, and what else the same maker sells."""
        rows = self.run("SELECT maker, medicine FROM makers WHERE maker = (SELECT maker FROM makers WHERE medicine = ?) ORDER BY medicine", (medicine,))
        return (rows[0][0], [m for _, m in rows if m != medicine]) if rows else ("", [])

    def taken_at(self, hospital: str) -> dict[str, int]:
        """How many patients this hospital saw with each medicine in the days before the replay."""
        return dict(self.run("SELECT medicine, patients FROM taken WHERE hospital = ? ORDER BY medicine", (hospital,)))

    def count(self, shop: str, medicine: str, batch: str, shelf: int, back: int, day: int) -> None:
        """A shop's count of one batch. A new count takes the place of the old one."""
        self.run("""INSERT INTO bottles VALUES (?,?,?,?,?,?,?) ON CONFLICT (replay, shop, medicine, batch)
            DO UPDATE SET shelf = excluded.shelf, back = excluded.back, day = excluded.day""", (shop, medicine, batch, shelf, back, day, self.replay))

    def shops_with(self, medicine: str, batch: str = "") -> list[dict]:
        """Shops that were sent this medicine, or only this batch when it is known, and what each has
        counted since. `out` is how many bottles were sold and have not come back."""
        rows = self.run("""SELECT shop, area, wholesaler, batch, SUM(packs) FROM deliveries
            WHERE medicine = ? AND (? = '' OR batch = ?) GROUP BY shop, area, wholesaler, batch ORDER BY SUM(packs) DESC, shop""", (medicine, batch, batch))
        counted = {r[:2]: r[2:] for r in self.run("SELECT shop, batch, shelf, back FROM bottles WHERE replay = ? AND medicine = ?", (self.replay, medicine))}
        shops = []
        for shop, area, wholesaler, of, packs in rows:
            shelf, back = counted.get((shop, of), (None, None))
            shops.append({"shop": shop, "area": area, "wholesaler": wholesaler, "batch": of, "packs": packs, "shelf": shelf, "back": back,
                          "out": None if shelf is None else packs - shelf - back})
        return shops

    def clear(self) -> None:
        self.run("DELETE FROM signals WHERE replay = ?", (self.replay,))
        self.run("DELETE FROM bottles WHERE replay = ?", (self.replay,))
