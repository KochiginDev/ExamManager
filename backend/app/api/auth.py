import re
import secrets
from datetime import datetime, timedelta, timezone
from hashlib import sha256

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, Request, Response
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, ConfigDict

from app.services.access import ApiError, database, user

router = APIRouter(prefix="/auth", tags=["Вход"])
hasher = PasswordHasher()
SESSION_DAYS = 7
NAME = r"[A-Za-z0-9._-]{1,50}"
PASSWORD = r"[!-~]{8,32}"
# Если логина нет в базе, всё равно проверяем хеш: по времени ответа не видно, есть ли такой логин.
DUMMY_HASH = hasher.hash("Dummy123!")


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = ""
    password: str = ""


def field_errors(name, password):
    errors = {}
    if not re.fullmatch(NAME, name):
        errors["username"] = "Логин: 1–50 символов, только английские буквы, цифры и . _ -"
    if not re.fullmatch(PASSWORD, password):
        errors["password"] = "Пароль: 8–32 символа ASCII без пробелов и кириллицы"
    elif not all(re.search(p, password) for p in ["[a-z]", "[A-Z]", "[0-9]", "[^A-Za-z0-9]"]):
        errors["password"] = "Нужны заглавная и строчная буквы, цифра и спецсимвол"
    return errors


@router.post("/register", status_code=201)
def register(data: Credentials, db=Depends(database)):
    name = data.username.strip()
    errors = field_errors(name, data.password)
    if errors:
        raise ApiError(400, "Переданы некорректные данные", "VALIDATION_ERROR", fieldErrors=errors)
    try:
        account = db.execute("""
            INSERT INTO users (username, password_hash) VALUES (%s, %s)
            RETURNING id, username, role
        """, (name, hasher.hash(data.password))).fetchone()
    except UniqueViolation:
        raise ApiError(409, "Имя пользователя уже занято", "USERNAME_ALREADY_EXISTS")
    db.commit()  # Коммит до ответа: после yield он выполнился бы уже после отправки.
    return account


@router.post("/login")
def login(data: Credentials, response: Response, db=Depends(database)):
    name = data.username.strip()
    bad = ApiError(401, "Неверный логин или пароль", "INVALID_CREDENTIALS")
    if not re.fullmatch(NAME, name) or not re.fullmatch(PASSWORD, data.password):
        raise bad
    account = db.execute("""
        SELECT id, username, role, password_hash, blocked FROM users WHERE username = %s
    """, (name,)).fetchone()
    try:
        hasher.verify(account["password_hash"] if account else DUMMY_HASH, data.password)
    except (VerificationError, InvalidHashError):
        raise bad
    if not account or account["blocked"]:
        raise bad

    # Токен знает только браузер, в базе лежит его хеш.
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)
    db.execute("DELETE FROM sessions WHERE user_id = %s AND expires_at < now()", (account["id"],))
    db.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
               (sha256(token.encode()).hexdigest(), account["id"], expires))
    db.commit()
    response.set_cookie("JSESSIONID", token, httponly=True, samesite="lax", path="/",
                        max_age=SESSION_DAYS * 86400)
    return {"id": account["id"], "username": account["username"], "role": account["role"]}


@router.get("/me")
def me(account=Depends(user), db=Depends(database)):
    return db.execute("SELECT id, username, role FROM users WHERE id = %s", (account["id"],)).fetchone()


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, account=Depends(user), db=Depends(database)):
    token = request.cookies["JSESSIONID"]  # user() уже проверил, что cookie есть.
    db.execute("DELETE FROM sessions WHERE token_hash = %s", (sha256(token.encode()).hexdigest(),))
    db.commit()
    response.delete_cookie("JSESSIONID", path="/")
