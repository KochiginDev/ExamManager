"""Права на задачи. Роли: owner, editor, viewer. Администратору участие в задаче не нужно."""
from typing import Annotated

from fastapi import Path

from app.services.access import ApiError

Id = Annotated[int, Path(gt=0)]  # Положительный ID из адреса.
TaskId = Id
ANY = ("owner", "editor", "viewer")
EDIT = ("owner", "editor")
OWNER = ("owner",)


def role_in(db, account, task_id):
    """Возвращает (есть ли задача, роль пользователя в ней или None)."""
    row = db.execute("""
        SELECT m.role FROM tasks t
        LEFT JOIN task_members m ON m.task_id = t.id AND m.user_id = %s
        WHERE t.id = %s
    """, (account["id"], task_id)).fetchone()
    return row is not None, (row["role"] if row else None)


def require(db, account, task_id, roles):
    """404, если задачи нет. 403, если роль не входит в roles (администратор проходит всегда)."""
    exists, role = role_in(db, account, task_id)
    if not exists:
        raise ApiError(404, "Задача не найдена", "TASK_NOT_FOUND")
    if account["role"] != "ADMIN" and role not in roles:
        raise ApiError(403, "Нет доступа к задаче", "TASK_ACCESS_DENIED")
    return role


def require_quiet(db, account, task_id, roles):
    """Для удалений. Нет задачи или участия — менять нечего (False), ответ будет 204.
    Участник с неподходящей ролью получает 403."""
    exists, role = role_in(db, account, task_id)
    if not exists:
        return False
    if account["role"] == "ADMIN":
        return True
    if role is None:
        return False
    if role not in roles:
        raise ApiError(403, "Нет доступа к задаче", "TASK_ACCESS_DENIED")
    return True
