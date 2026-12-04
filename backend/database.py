"""SQLite persistence layer for users, OTP codes, OAuth links, and research sessions."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from backend.config import DB_PATH, DEFAULT_STAGE_TIMEOUT_SECONDS
from backend.parsers import STAGE_ORDER


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_stages() -> dict[str, dict[str, Any]]:
    return {
        stage: {
            "name": stage,
            "status": "waiting",
            "started_at": None,
            "completed_at": None,
            "duration_ms": None,
            "output": None,
            "warning": None,
            "error": None,
        }
        for stage in STAGE_ORDER
    }


class ResearchDatabase:
    def __init__(self, db_path: Path | str = DB_PATH):
        self.db_path = Path(db_path)
        self._lock = threading.RLock()

    @contextmanager
    def _connect(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    password_hash TEXT,
                    email_verified INTEGER NOT NULL DEFAULT 0,
                    auth_provider TEXT NOT NULL DEFAULT 'otp',
                    avatar_url TEXT,
                    created_at TEXT NOT NULL,
                    last_login_at TEXT
                )
                """
            )
            existing_user_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(users)").fetchall()
            }
            if "email_verified" not in existing_user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0")
            if "auth_provider" not in existing_user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'password'")
            if "avatar_url" not in existing_user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN avatar_url TEXT")

            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)"
            )

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS otp_codes (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL,
                    name TEXT,
                    code_hash TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    expires_at INTEGER NOT NULL,
                    consumed_at INTEGER,
                    created_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_otp_email_created ON otp_codes(email, created_at DESC)"
            )

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS oauth_accounts (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    provider_user_id TEXT NOT NULL,
                    email TEXT,
                    avatar_url TEXT,
                    created_at TEXT NOT NULL,
                    UNIQUE(provider, provider_user_id),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_oauth_user_id ON oauth_accounts(user_id)"
            )

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS oauth_tokens (
                    nonce TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    consumed_at INTEGER
                )
                """
            )

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS research_sessions (
                    id TEXT PRIMARY KEY,
                    user_id TEXT,
                    topic TEXT NOT NULL,
                    status TEXT NOT NULL,
                    is_saved INTEGER NOT NULL DEFAULT 0,
                    max_stage_timeout INTEGER NOT NULL DEFAULT 120,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    completed_at TEXT,
                    error_code TEXT,
                    error_message TEXT,
                    failed_stage TEXT,
                    search_result TEXT,
                    reader_result TEXT,
                    report TEXT,
                    feedback TEXT,
                    parsed_report_json TEXT,
                    parsed_critic_json TEXT,
                    images_json TEXT,
                    critic_score REAL,
                    stages_json TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
                """
            )

            existing_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(research_sessions)").fetchall()
            }
            if "user_id" not in existing_cols:
                conn.execute("ALTER TABLE research_sessions ADD COLUMN user_id TEXT")
            if "images_json" not in existing_cols:
                conn.execute("ALTER TABLE research_sessions ADD COLUMN images_json TEXT")

            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON research_sessions(created_at DESC)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_sessions_status ON research_sessions(status)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON research_sessions(user_id)"
            )

    @staticmethod
    def _sanitize_user(row: sqlite3.Row) -> dict[str, Any]:
        keys = row.keys()
        return {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "email_verified": bool(row["email_verified"]) if "email_verified" in keys else False,
            "auth_provider": row["auth_provider"] if "auth_provider" in keys else "password",
            "avatar_url": row["avatar_url"] if "avatar_url" in keys else None,
            "created_at": row["created_at"],
            "last_login_at": row["last_login_at"],
        }

    def create_user(
        self,
        name: str,
        email: str,
        password_hash: Optional[str] = None,
        email_verified: bool = False,
        auth_provider: str = "password",
        avatar_url: Optional[str] = None,
    ) -> dict[str, Any]:
        user_id = str(uuid.uuid4())
        now = utc_now_iso()
        # Fallback empty string only if an older DB schema had NOT NULL on password_hash
        stored_pw_hash = password_hash if password_hash is not None else ""
        with self._lock, self._connect() as conn:
            try:
                conn.execute(
                    """
                    INSERT INTO users (
                        id, email, name, password_hash, email_verified,
                        auth_provider, avatar_url, created_at, last_login_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user_id,
                        email,
                        name,
                        stored_pw_hash,
                        1 if email_verified else 0,
                        auth_provider,
                        avatar_url,
                        now,
                        now,
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError("EMAIL_EXISTS") from exc
            row = conn.execute(
                "SELECT * FROM users WHERE id = ?", (user_id,)
            ).fetchone()
        return self._sanitize_user(row)

    def get_user_with_hash_by_email(self, email: str) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE email = ?", (email,)
            ).fetchone()
        if not row:
            return None
        data = self._sanitize_user(row)
        data["password_hash"] = row["password_hash"] or ""
        return data

    def get_user_by_id(self, user_id: str) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE id = ?", (user_id,)
            ).fetchone()
        return self._sanitize_user(row) if row else None

    def touch_user_login(
        self,
        user_id: str,
        email_verified: Optional[bool] = None,
        avatar_url: Optional[str] = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            if email_verified is not None and avatar_url:
                conn.execute(
                    "UPDATE users SET last_login_at = ?, email_verified = ?, avatar_url = ? WHERE id = ?",
                    (now, 1 if email_verified else 0, avatar_url, user_id),
                )
            elif email_verified is not None:
                conn.execute(
                    "UPDATE users SET last_login_at = ?, email_verified = ? WHERE id = ?",
                    (now, 1 if email_verified else 0, user_id),
                )
            elif avatar_url:
                conn.execute(
                    "UPDATE users SET last_login_at = ?, avatar_url = ? WHERE id = ?",
                    (now, avatar_url, user_id),
                )
            else:
                conn.execute(
                    "UPDATE users SET last_login_at = ? WHERE id = ?", (now, user_id)
                )
            row = conn.execute(
                "SELECT * FROM users WHERE id = ?", (user_id,)
            ).fetchone()
        return self._sanitize_user(row)

    # --- OTP Persistence ---

    def get_latest_otp(self, email: str) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                """
                SELECT * FROM otp_codes
                WHERE email = ? AND consumed_at IS NULL
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (email,),
            ).fetchone()
        return dict(row) if row else None

    def create_otp_record(
        self,
        email: str,
        code_hash: str,
        expires_at: int,
        name: Optional[str] = None,
    ) -> dict[str, Any]:
        otp_id = str(uuid.uuid4())
        now = int(time.time())
        with self._lock, self._connect() as conn:
            # Invalidate previous unconsumed OTPs for this email
            conn.execute(
                "UPDATE otp_codes SET consumed_at = ? WHERE email = ? AND consumed_at IS NULL",
                (now, email),
            )
            conn.execute(
                """
                INSERT INTO otp_codes (id, email, name, code_hash, attempts, expires_at, created_at)
                VALUES (?, ?, ?, ?, 0, ?, ?)
                """,
                (otp_id, email, name, code_hash, expires_at, now),
            )
            row = conn.execute(
                "SELECT * FROM otp_codes WHERE id = ?", (otp_id,)
            ).fetchone()
        return dict(row)

    def increment_otp_attempts(self, otp_id: str) -> int:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?",
                (otp_id,),
            )
            row = conn.execute(
                "SELECT attempts FROM otp_codes WHERE id = ?", (otp_id,)
            ).fetchone()
        return int(row["attempts"]) if row else 0

    def consume_otp(self, otp_id: str) -> None:
        now = int(time.time())
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE otp_codes SET consumed_at = ? WHERE id = ?",
                (now, otp_id),
            )

    # --- OAuth Persistence ---

    def store_oauth_token(
        self, nonce: str, kind: str, provider: str, payload: dict[str, Any], expires_at: int
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "DELETE FROM oauth_tokens WHERE expires_at < ?", (int(time.time()),)
            )
            conn.execute(
                """
                INSERT INTO oauth_tokens (nonce, kind, provider, payload_json, expires_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (nonce, kind, provider, json.dumps(payload), expires_at),
            )

    def consume_oauth_token(
        self, nonce: str, kind: str, provider: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        now = int(time.time())
        with self._lock, self._connect() as conn:
            if provider:
                row = conn.execute(
                    """
                    SELECT * FROM oauth_tokens
                    WHERE nonce = ? AND kind = ? AND provider = ? AND consumed_at IS NULL
                    """,
                    (nonce, kind, provider),
                ).fetchone()
            else:
                row = conn.execute(
                    """
                    SELECT * FROM oauth_tokens
                    WHERE nonce = ? AND kind = ? AND consumed_at IS NULL
                    """,
                    (nonce, kind),
                ).fetchone()
            if not row or int(row["expires_at"]) < now:
                return None
            conn.execute(
                "UPDATE oauth_tokens SET consumed_at = ? WHERE nonce = ?",
                (now, nonce),
            )
            return {
                "provider": row["provider"],
                "payload": self._safe_json_loads(row["payload_json"], {}),
            }

    def upsert_oauth_user(
        self,
        provider: str,
        provider_user_id: str,
        email: str,
        name: str,
        avatar_url: Optional[str] = None,
    ) -> dict[str, Any]:
        """Find or create a user for a verified OAuth identity."""
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            link = conn.execute(
                """
                SELECT user_id FROM oauth_accounts
                WHERE provider = ? AND provider_user_id = ?
                """,
                (provider, provider_user_id),
            ).fetchone()

            if link:
                user_id = link["user_id"]
                conn.execute(
                    """
                    UPDATE oauth_accounts SET email = ?, avatar_url = ?
                    WHERE provider = ? AND provider_user_id = ?
                    """,
                    (email, avatar_url, provider, provider_user_id),
                )
            else:
                existing = conn.execute(
                    "SELECT id FROM users WHERE email = ?", (email,)
                ).fetchone()
                if existing:
                    user_id = existing["id"]
                else:
                    user_id = str(uuid.uuid4())
                    conn.execute(
                        """
                        INSERT INTO users (
                            id, email, name, password_hash, email_verified,
                            auth_provider, avatar_url, created_at, last_login_at
                        ) VALUES (?, ?, ?, '', 1, ?, ?, ?, ?)
                        """,
                        (user_id, email, name, provider, avatar_url, now, now),
                    )
                conn.execute(
                    """
                    INSERT INTO oauth_accounts (
                        id, user_id, provider, provider_user_id, email, avatar_url, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid.uuid4()),
                        user_id,
                        provider,
                        provider_user_id,
                        email,
                        avatar_url,
                        now,
                    ),
                )

            conn.execute(
                """
                UPDATE users
                SET last_login_at = ?,
                    email_verified = 1,
                    avatar_url = COALESCE(?, avatar_url)
                WHERE id = ?
                """,
                (now, avatar_url, user_id),
            )
            row = conn.execute(
                "SELECT * FROM users WHERE id = ?", (user_id,)
            ).fetchone()
        return self._sanitize_user(row)

    # --- Research Sessions ---

    def recover_interrupted_sessions(self) -> int:
        """Mark any leftover running/queued sessions after an unexpected restart."""
        now = utc_now_iso()
        recovered = 0
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT id, stages_json FROM research_sessions WHERE status IN ('queued', 'running')"
            ).fetchall()
            for row in rows:
                stages = self._safe_json_loads(row["stages_json"], default_stages())
                has_completed = any(
                    stages.get(s, {}).get("status") == "completed" for s in STAGE_ORDER
                )
                failed_stage = None
                for stage in STAGE_ORDER:
                    st = stages.setdefault(stage, {"name": stage, "status": "waiting"})
                    if st.get("status") == "running":
                        failed_stage = stage
                        st["status"] = "failed"
                        st["completed_at"] = now
                        st["error"] = {
                            "code": "SERVER_INTERRUPTED",
                            "message": "Research was interrupted by a server restart. You can retry from this stage.",
                            "retryable": True,
                            "stage": stage,
                        }
                        break
                if not failed_stage:
                    for stage in STAGE_ORDER:
                        if stages.get(stage, {}).get("status") == "waiting":
                            failed_stage = stage
                            break

                new_status = "partial_failed" if has_completed else "failed"
                conn.execute(
                    """
                    UPDATE research_sessions
                    SET status = ?, updated_at = ?, failed_stage = ?,
                        error_code = ?, error_message = ?, stages_json = ?
                    WHERE id = ?
                    """,
                    (
                        new_status,
                        now,
                        failed_stage,
                        "SERVER_INTERRUPTED",
                        "Research session was interrupted before completion. Already completed stages were preserved.",
                        json.dumps(stages),
                        row["id"],
                    ),
                )
                recovered += 1
        return recovered

    @staticmethod
    def _safe_json_loads(raw: Optional[str], fallback: Any) -> Any:
        if not raw:
            return fallback
        try:
            return json.loads(raw)
        except (ValueError, TypeError):
            return fallback

    def _row_to_dict(self, row: sqlite3.Row) -> dict[str, Any]:
        stages = self._safe_json_loads(row["stages_json"], default_stages())
        parsed_report = self._safe_json_loads(row["parsed_report_json"], None)
        parsed_critic = self._safe_json_loads(row["parsed_critic_json"], None)
        images = self._safe_json_loads(
            row["images_json"] if "images_json" in row.keys() else None, []
        )
        return {
            "id": row["id"],
            "user_id": row["user_id"] if "user_id" in row.keys() else None,
            "topic": row["topic"],
            "status": row["status"],
            "is_saved": bool(row["is_saved"]),
            "max_stage_timeout": row["max_stage_timeout"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "completed_at": row["completed_at"],
            "error": (
                {
                    "code": row["error_code"],
                    "message": row["error_message"],
                    "stage": row["failed_stage"],
                    "retryable": row["error_code"] not in ("MISSING_API_KEY", "INVALID_API_KEY"),
                }
                if row["error_message"]
                else None
            ),
            "failed_stage": row["failed_stage"],
            "stages": stages,
            "results": {
                "search_result": row["search_result"],
                "reader_result": row["reader_result"],
                "report": row["report"],
                "feedback": row["feedback"],
                "parsed_report": parsed_report,
                "parsed_critic": parsed_critic,
                "images": images if isinstance(images, list) else [],
            },
            "critic_score": row["critic_score"],
        }

    def create_session(
        self,
        topic: str,
        max_stage_timeout: int = DEFAULT_STAGE_TIMEOUT_SECONDS,
        user_id: Optional[str] = None,
    ) -> dict[str, Any]:
        session_id = str(uuid.uuid4())
        now = utc_now_iso()
        stages = default_stages()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO research_sessions (
                    id, user_id, topic, status, is_saved, max_stage_timeout,
                    created_at, updated_at, images_json, stages_json
                ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, '[]', ?)
                """,
                (
                    session_id,
                    user_id,
                    topic,
                    "queued",
                    max_stage_timeout,
                    now,
                    now,
                    json.dumps(stages),
                ),
            )
            row = conn.execute(
                "SELECT * FROM research_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return self._row_to_dict(row)

    def get_session(
        self, session_id: str, user_id: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if user_id is not None:
                row = conn.execute(
                    "SELECT * FROM research_sessions WHERE id = ? AND user_id = ?",
                    (session_id, user_id),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT * FROM research_sessions WHERE id = ?", (session_id,)
                ).fetchone()
        return self._row_to_dict(row) if row else None

    def save_session_state(self, session: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        results = session.get("results") or {}
        parsed_report = results.get("parsed_report")
        parsed_critic = results.get("parsed_critic")
        images = results.get("images") or []
        error = session.get("error") or {}
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                UPDATE research_sessions
                SET status = ?,
                    updated_at = ?,
                    completed_at = ?,
                    error_code = ?,
                    error_message = ?,
                    failed_stage = ?,
                    search_result = ?,
                    reader_result = ?,
                    report = ?,
                    feedback = ?,
                    parsed_report_json = ?,
                    parsed_critic_json = ?,
                    images_json = ?,
                    critic_score = ?,
                    stages_json = ?
                WHERE id = ?
                """,
                (
                    session["status"],
                    now,
                    session.get("completed_at"),
                    error.get("code"),
                    error.get("message"),
                    session.get("failed_stage"),
                    results.get("search_result"),
                    results.get("reader_result"),
                    results.get("report"),
                    results.get("feedback"),
                    json.dumps(parsed_report) if parsed_report is not None else None,
                    json.dumps(parsed_critic) if parsed_critic is not None else None,
                    json.dumps(images),
                    session.get("critic_score"),
                    json.dumps(session["stages"]),
                    session["id"],
                ),
            )
            row = conn.execute(
                "SELECT * FROM research_sessions WHERE id = ?", (session["id"],)
            ).fetchone()
        return self._row_to_dict(row)

    def toggle_saved(
        self, session_id: str, is_saved: bool, user_id: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            if user_id is not None:
                cur = conn.execute(
                    "UPDATE research_sessions SET is_saved = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                    (1 if is_saved else 0, now, session_id, user_id),
                )
            else:
                cur = conn.execute(
                    "UPDATE research_sessions SET is_saved = ?, updated_at = ? WHERE id = ?",
                    (1 if is_saved else 0, now, session_id),
                )
            if cur.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM research_sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return self._row_to_dict(row) if row else None

    def delete_session(
        self, session_id: str, user_id: Optional[str] = None
    ) -> bool:
        with self._lock, self._connect() as conn:
            if user_id is not None:
                cur = conn.execute(
                    "DELETE FROM research_sessions WHERE id = ? AND user_id = ?",
                    (session_id, user_id),
                )
            else:
                cur = conn.execute(
                    "DELETE FROM research_sessions WHERE id = ?", (session_id,)
                )
            return cur.rowcount > 0

    def list_sessions(
        self,
        limit: int = 50,
        offset: int = 0,
        status: Optional[str] = None,
        saved_only: bool = False,
        query: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> dict[str, Any]:
        clauses: list[str] = []
        params: list[Any] = []

        if user_id is not None:
            clauses.append("user_id = ?")
            params.append(user_id)
        if status:
            clauses.append("status = ?")
            params.append(status)
        if saved_only:
            clauses.append("is_saved = 1")
        if query and query.strip():
            clauses.append("LOWER(topic) LIKE ?")
            params.append(f"%{query.strip().lower()}%")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

        stats_where_sql = "WHERE user_id = ?" if user_id is not None else ""
        stats_params = [user_id] if user_id is not None else []

        with self._lock, self._connect() as conn:
            total = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM research_sessions {where_sql}", params
            ).fetchone()["cnt"]

            rows = conn.execute(
                f"""
                SELECT * FROM research_sessions
                {where_sql}
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                [*params, limit, offset],
            ).fetchall()

            stats_row = conn.execute(
                f"""
                SELECT
                    COUNT(*) AS total_sessions,
                    SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_sessions,
                    SUM(CASE WHEN status = 'partial_failed' THEN 1 ELSE 0 END) AS partial_failed_sessions,
                    SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_sessions,
                    SUM(CASE WHEN status IN ('queued', 'running') THEN 1 ELSE 0 END) AS active_sessions,
                    SUM(CASE WHEN is_saved = 1 THEN 1 ELSE 0 END) AS saved_sessions,
                    AVG(CASE WHEN critic_score IS NOT NULL THEN critic_score END) AS average_critic_score
                FROM research_sessions
                {stats_where_sql}
                """,
                stats_params,
            ).fetchone()

        avg_score = stats_row["average_critic_score"]
        return {
            "items": [self._row_to_dict(r) for r in rows],
            "total": total,
            "stats": {
                "total_sessions": stats_row["total_sessions"] or 0,
                "completed_sessions": stats_row["completed_sessions"] or 0,
                "partial_failed_sessions": stats_row["partial_failed_sessions"] or 0,
                "failed_sessions": stats_row["failed_sessions"] or 0,
                "active_sessions": stats_row["active_sessions"] or 0,
                "saved_sessions": stats_row["saved_sessions"] or 0,
                "average_critic_score": round(float(avg_score), 2)
                if avg_score is not None
                else None,
            },
        }
