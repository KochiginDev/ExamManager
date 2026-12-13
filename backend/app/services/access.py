"""Общий вход для импорта, статистики и админки."""
from hashlib import sha256

import psycopg
from fastapi import Depends, HTTPException, Request
from psycopg.rows import dict_row


class ApiError(HTTPException):
    """Ошибка со своим кодом (error) и дополнительными полями, например fieldErrors."""

    def __init__(self, status, message, code=None, **extra):
        super().__init__(status, message)
        self.code = code
        self.extra = extra


def database():
    # При ошибке psycopg откатит всю операцию.
    with psycopg.connect(row_factory=dict_row, connect_timeout=3) as db:
        db.execute("SET LOCAL search_path TO exam_manager")
        yield db


def user(request: Request, db=Depends(database)):
    token = request.cookies.get("JSESSIONID")
    if not token:
        raise HTTPException(401, "Войдите в аккаунт")
    token_hash = sha256(token.encode()).hexdigest()
    account = db.execute("""
        SELECT u.id, u.role FROM users u JOIN sessions s ON u.id = s.user_id
        WHERE s.token_hash = %s AND s.expires_at > now() AND NOT u.blocked
    """, (token_hash,)).fetchone()
    if not account:
        raise HTTPException(401, "Войдите в аккаунт")
    return account


def admin(account=Depends(user)):
    if account["role"] != "ADMIN":
        raise HTTPException(403, "Требуются права администратора")
    return account
