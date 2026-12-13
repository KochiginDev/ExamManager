import re
from typing import Literal

from argon2 import PasswordHasher
from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import ForeignKeyViolation, UniqueViolation
from pydantic import BaseModel

from app.services.access import admin, database

router = APIRouter(prefix="/admin", tags=["Управление"], dependencies=[Depends(admin)])


class NewUser(BaseModel):
    username: str
    password: str


class Role(BaseModel):
    role: Literal["USER", "ADMIN"]


class Settings(BaseModel):
    sortAlgorithm: Literal["MERGE", "QUICK", "INSERTION"]
    topNAlgorithm: Literal["MERGE", "QUICK", "INSERTION", "BST"]


@router.get("/users/access-capabilities")
def capabilities():
    # Интерфейс скрывает приглашения и расширенное управление до их подключения.
    return {"manageAccess": False, "emailInvitations": False}


@router.get("/users")
def users(db=Depends(database)):
    return db.execute("SELECT id, username, role FROM users ORDER BY id").fetchall()


@router.post("/users", status_code=201)
def create_user(data: NewUser, db=Depends(database)):
    name = data.username.strip()
    if not re.fullmatch(r"[a-zA-Z0-9._-]{1,50}", name):
        raise HTTPException(400, "Недопустимый логин")
    password = data.password
    if not re.fullmatch(r"[!-~]{8,32}", password):
        raise HTTPException(400, "Пароль должен содержать 8–32 символа ASCII без пробелов")
    for pattern in ["[a-z]", "[A-Z]", "[0-9]", "[^a-zA-Z0-9]"]:
        if not re.search(pattern, password):
            raise HTTPException(400, "Нужны буквы обоих регистров, цифра и спецсимвол")
    try:
        return db.execute("""
            INSERT INTO users (username, password_hash) VALUES (%s, %s)
            RETURNING id, username, role
        """, (name, PasswordHasher().hash(password))).fetchone()
    except UniqueViolation:
        raise HTTPException(409, "Логин занят")


@router.put("/users/{user_id}/role", status_code=204)
def change_role(user_id: int, data: Role, db=Depends(database)):
    row = db.execute("SELECT role FROM users WHERE id = %s FOR UPDATE", (user_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Пользователь не найден")
    if row["role"] != data.role:
        db.execute("UPDATE users SET role = %s WHERE id = %s", (data.role, user_id))
        db.execute("DELETE FROM sessions WHERE user_id = %s", (user_id,))


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, db=Depends(database)):
    try:
        db.execute("DELETE FROM users WHERE id = %s", (user_id,))
    except ForeignKeyViolation:
        raise HTTPException(409, "Пользователь связан с задачами")


@router.get("/tags")
def tags(db=Depends(database)):
    return db.execute("""
        SELECT t.id, t.name, t.owner_user_id AS "ownerUserId", u.username AS "ownerUsername"
        FROM tags t LEFT JOIN users u ON t.owner_user_id = u.id ORDER BY t.id
    """).fetchall()


@router.get("/settings/algorithms")
def get_settings(db=Depends(database)):
    return db.execute("""
        SELECT sort_algorithm AS "sortAlgorithm", top_n_algorithm AS "topNAlgorithm"
        FROM algorithm_settings WHERE id = 1
    """).fetchone()


@router.put("/settings/algorithms", status_code=204)
def save_settings(data: Settings, db=Depends(database)):
    db.execute("""
        UPDATE algorithm_settings SET sort_algorithm = %s, top_n_algorithm = %s WHERE id = 1
    """, (data.sortAlgorithm, data.topNAlgorithm))
