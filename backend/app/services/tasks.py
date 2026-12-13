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


def check_dates(start, end):
    if start and end and start > end:
        raise ApiError(400, "Начальная дата позже конечной", "VALIDATION_ERROR")


def update_task(db, task_id, data):
    # Пока проверяем и меняем статус, другой запрос не может поменять связи или статус.
    db.execute("LOCK TABLE task_dependencies IN SHARE ROW EXCLUSIVE MODE")
    task = db.execute("SELECT status FROM tasks WHERE id = %s FOR UPDATE", (task_id,)).fetchone()
    if not task:
        raise ApiError(404, "Задача не найдена", "TASK_NOT_FOUND")

    if data.status:
        waiting = db.execute("""
            SELECT 1 FROM task_dependencies d JOIN tasks t ON t.id = d.dependency_task_id
            WHERE d.task_id = %s AND t.status <> 'completed' LIMIT 1
        """, (task_id,)).fetchone()
        if waiting:
            raise ApiError(409, "Сначала выполните все предыдущие задачи", "TASK_COMPLETION_BLOCKED")
        status = "completed"
    elif task["status"] == "completed":
        finished = db.execute("""
            SELECT 1 FROM task_dependencies d JOIN tasks t ON t.id = d.task_id
            WHERE d.dependency_task_id = %s AND t.status = 'completed' LIMIT 1
        """, (task_id,)).fetchone()
        if finished:
            raise ApiError(409, "Сначала откройте выполненные задачи, которые зависят от этой",
                           "TASK_REOPEN_BLOCKED")
        status = "planned"
    else:
        # При правке названия сохраняем старый статус started, если он был.
        status = task["status"]

    db.execute("""
        UPDATE tasks SET name = %s, description = %s, priority = %s, status = %s,
               deadline = %s, estimated_duration_minutes = %s WHERE id = %s
    """, (data.name, data.description or "", data.priority, status,
          data.deadline, data.estimatedDurationMinutes, task_id))
    db.commit()
