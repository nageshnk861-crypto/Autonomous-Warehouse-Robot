#!/usr/bin/env python3
"""
Autonomous Warehouse Backend Server
Serves the 2D/3D web app on port 8080 and connects directly to MySQL
(with automatic SQLite fallback if MySQL service is not started yet).
"""
import hashlib
import json
import os
import sqlite3
import subprocess
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PORT = 8080
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SQLITE_PATH = os.path.join(BASE_DIR, "database", "warehouse.db")


def hash_pw(pw: str) -> str:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest()


def mysql_available() -> bool:
    try:
        res = subprocess.run(
            ["mysql", "-u", "root", "-e", "USE autonomous_warehouse; SELECT 1;"],
            capture_output=True,
            text=True,
            timeout=2,
        )
        return res.returncode == 0
    except Exception:
        return False


USE_MYSQL = mysql_available()


def run_mysql(query: str):
    res = subprocess.run(
        ["mysql", "-u", "root", "-N", "-B", "autonomous_warehouse", "-e", query],
        capture_output=True,
        text=True,
        timeout=5,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip())
    return [line.split("\t") for line in res.stdout.strip().splitlines() if line]


def init_sqlite():
    os.makedirs(os.path.dirname(SQLITE_PATH), exist_ok=True)
    conn = sqlite3.connect(SQLITE_PATH)
    c = conn.cursor()
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS robots (
            id INTEGER PRIMARY KEY,
            name TEXT UNIQUE NOT NULL,
            status TEXT NOT NULL,
            battery REAL NOT NULL,
            position_x INTEGER NOT NULL,
            position_y INTEGER NOT NULL,
            home_x INTEGER NOT NULL,
            home_y INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS packages (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            location_x INTEGER NOT NULL,
            location_y INTEGER NOT NULL,
            assigned_robot_id INTEGER NULL
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            package_id INTEGER NOT NULL,
            robot_id TEXT NOT NULL,
            drop_point TEXT NOT NULL,
            status TEXT NOT NULL,
            created_time TEXT NOT NULL,
            completed_time TEXT NULL
        );
        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY,
            drop_point_count INTEGER NOT NULL DEFAULT 4
        );
        CREATE TABLE IF NOT EXISTS activity_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            robot_id TEXT,
            message TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    c.execute(
        "INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)",
        ("admin", hash_pw("admin123"), "admin"),
    )
    c.execute(
        "INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)",
        ("operator", hash_pw("op123"), "operator"),
    )
    c.execute("INSERT OR IGNORE INTO settings (id, drop_point_count) VALUES (1, 4)")
    conn.commit()
    conn.close()


if not USE_MYSQL:
    init_sqlite()


def esc(val) -> str:
    if val is None:
        return "NULL"
    return "'" + str(val).replace("'", "''") + "'"


class WarehouseHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def _send_json(self, code: int, data: dict):
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", 0))
        if length == 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            return self._send_json(200, {"ok": True, "engine": "mysql" if USE_MYSQL else "sqlite"})

        if parsed.path == "/api/state":
            if USE_MYSQL:
                drop_rows = run_mysql("SELECT drop_point_count FROM settings WHERE id=1;")
                drop_count = int(drop_rows[0][0]) if drop_rows else 4
                task_rows = run_mysql(
                    "SELECT id, package_id, robot_id, drop_point, status, created_time, IFNULL(completed_time, '') FROM tasks ORDER BY id DESC LIMIT 50;"
                )
                tasks = [
                    {
                        "id": f"T-{r[0]}",
                        "packageId": int(r[1]),
                        "robotId": f"R{r[2]}",
                        "dropPoint": r[3],
                        "status": r[4],
                        "createdTime": r[5],
                        "completedTime": r[6] or None,
                    }
                    for r in task_rows
                ]
                return self._send_json(200, {"engine": "mysql", "dropPointCount": drop_count, "tasks": tasks})
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                c = conn.cursor()
                row = c.execute("SELECT drop_point_count FROM settings WHERE id=1").fetchone()
                drop_count = row[0] if row else 4
                t_rows = c.execute(
                    "SELECT id, package_id, robot_id, drop_point, status, created_time, completed_time FROM tasks ORDER BY rowid DESC LIMIT 50"
                ).fetchall()
                conn.close()
                tasks = [
                    {
                        "id": r[0],
                        "packageId": r[1],
                        "robotId": r[2],
                        "dropPoint": r[3],
                        "status": r[4],
                        "createdTime": r[5],
                        "completedTime": r[6],
                    }
                    for r in t_rows
                ]
                return self._send_json(200, {"engine": "sqlite", "dropPointCount": drop_count, "tasks": tasks})

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        data = self._read_json()

        if parsed.path == "/api/login":
            u = str(data.get("username", "")).strip().lower()
            p_hash = hash_pw(str(data.get("password", "")))
            if USE_MYSQL:
                rows = run_mysql(
                    f"SELECT username, role FROM users WHERE username={esc(u)} AND password_hash={esc(p_hash)};"
                )
                if not rows:
                    return self._send_json(401, {"error": "Wrong username or password!"})
                return self._send_json(200, {"username": rows[0][0], "role": rows[0][1]})
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                row = conn.execute(
                    "SELECT username, role FROM users WHERE username=? AND password_hash=?",
                    (u, p_hash),
                ).fetchone()
                conn.close()
                if not row:
                    return self._send_json(401, {"error": "Wrong username or password!"})
                return self._send_json(200, {"username": row[0], "role": row[1]})

        if parsed.path == "/api/settings":
            count = max(1, min(8, int(data.get("dropPointCount", 4))))
            if USE_MYSQL:
                run_mysql(f"UPDATE settings SET drop_point_count={count} WHERE id=1;")
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                conn.execute("UPDATE settings SET drop_point_count=? WHERE id=1", (count,))
                conn.commit()
                conn.close()
            return self._send_json(200, {"ok": True, "dropPointCount": count})

        if parsed.path == "/api/tasks":
            t_id = data.get("id", "T-001")
            pkg_id = int(data.get("packageId", 1))
            r_id = str(data.get("robotId", "R1"))
            r_num = int(r_id.replace("R", "")) if r_id.startswith("R") else 1
            drop = str(data.get("dropPoint", "D1"))
            status = str(data.get("status", "pending"))
            created = str(data.get("createdTime", ""))
            if USE_MYSQL:
                run_mysql(
                    f"INSERT INTO tasks (package_id, robot_id, drop_point, status) VALUES ({pkg_id}, {r_num}, {esc(drop)}, {esc(status)});"
                )
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                conn.execute(
                    "INSERT OR REPLACE INTO tasks (id, package_id, robot_id, drop_point, status, created_time) VALUES (?, ?, ?, ?, ?, ?)",
                    (t_id, pkg_id, r_id, drop, status, created),
                )
                conn.commit()
                conn.close()
            return self._send_json(200, {"ok": True})

        if parsed.path == "/api/tasks/update":
            t_id = str(data.get("id", ""))
            status = str(data.get("status", "done"))
            completed = data.get("completedTime")
            if not USE_MYSQL:
                conn = sqlite3.connect(SQLITE_PATH)
                conn.execute(
                    "UPDATE tasks SET status=?, completed_time=? WHERE id=?",
                    (status, completed, t_id),
                )
                conn.commit()
                conn.close()
            return self._send_json(200, {"ok": True})

        if parsed.path == "/api/robots/update":
            r_num = int(str(data.get("id", "R1")).replace("R", ""))
            status = str(data.get("status", "free"))
            battery = float(data.get("battery", 100))
            gx = int(data.get("gx", 2))
            gz = int(data.get("gz", 14))
            if USE_MYSQL:
                run_mysql(
                    f"UPDATE robots SET status={esc(status)}, battery={battery}, position_x={gx}, position_y={gz} WHERE id={r_num};"
                )
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                conn.execute(
                    "INSERT OR REPLACE INTO robots (id, name, status, battery, position_x, position_y, home_x, home_y) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (r_num, f"R{r_num}", status, battery, gx, gz, gx, 14),
                )
                conn.commit()
                conn.close()
            return self._send_json(200, {"ok": True})

        if parsed.path == "/api/log":
            r_id = data.get("robotId")
            msg = str(data.get("message", ""))
            created = str(data.get("time", ""))
            if USE_MYSQL:
                r_num = int(str(r_id).replace("R", "")) if r_id and str(r_id).startswith("R") else "NULL"
                run_mysql(
                    f"INSERT INTO activity_log (robot_id, message) VALUES ({r_num}, {esc(msg)});"
                )
            else:
                conn = sqlite3.connect(SQLITE_PATH)
                conn.execute(
                    "INSERT INTO activity_log (robot_id, message, created_at) VALUES (?, ?, ?)",
                    (r_id, msg, created),
                )
                conn.commit()
                conn.close()
            return self._send_json(200, {"ok": True})

        return self._send_json(404, {"error": "Not found"})


if __name__ == "__main__":
    print(f"Serving Autonomous Warehouse on http://0.0.0.0:{PORT} (DB: {'MySQL' if USE_MYSQL else 'SQLite fallback'})")
    ThreadingHTTPServer(("0.0.0.0", PORT), WarehouseHandler).serve_forever()

