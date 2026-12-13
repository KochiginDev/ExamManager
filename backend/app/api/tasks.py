from typing import Literal

from fastapi import APIRouter, Depends, Query
from psycopg.errors import UniqueViolation
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictInt

from app.api.admin_tasks import EditTask, Status, Task, parse_ids
from app.services.access import ApiError, database, user
from app.services.admin_tasks import load_tasks, remove_task, summary, task_details
from app.algorithms.graph import TaskDependencyCycleError, can_add_dependency
from app.algorithms.recommendations import get_recommended_tasks
from app.algorithms.searching import filter_tasks, search_tasks_by_name
from app.algorithms.sorting import sort_tasks
from app.services.comparison import top
from app.services.task_import import add_task
from app.services.tasks import ANY, EDIT, OWNER, Id, TaskId, require, require_quiet

router = APIRouter(prefix="/tasks", tags=["Задачи"])


class NewMember(BaseModel):
    model_config = ConfigDict(extra="forbid")
    userId: StrictInt = Field(gt=0)
    role: Literal["editor", "viewer"]


class MemberRole(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["editor", "viewer"]


@router.get("")
def my_tasks(account=Depends(user), db=Depends(database),
             tagIds: list[str] = Query(default=[]), status: Status | None = None,
             priority: int | None = Query(None, ge=0, le=10),
             deadlineFrom: AwareDatetime | None = None, deadlineTo: AwareDatetime | None = None,
             sortBy: Literal["PRIORITY", "DEADLINE", "NAME"] | None = None,
             direction: Literal["ASC", "DESC"] = "ASC"):
    tasks = load_tasks(db, user_id=account["id"])
    tasks = filter_tasks(tasks, status, priority, deadlineFrom, deadlineTo, parse_ids(tagIds))
    if sortBy:
        settings = db.execute("SELECT sort_algorithm FROM algorithm_settings WHERE id = 1").fetchone()
        tasks = sort_tasks(tasks, sortBy, direction, settings["sort_algorithm"])
    return [summary(task, account["id"]) for task in tasks]


@router.get("/search")
def search(name: str = Query(min_length=1, max_length=255), account=Depends(user), db=Depends(database)):
    if not name.strip() or "\x00" in name:
        raise ApiError(400, "Введите название задачи")
    tasks = load_tasks(db, user_id=account["id"])
    found = search_tasks_by_name(tasks, name)
    return [summary(task, account["id"]) for task in found]


@router.get("/top-priority")
def best(n: int = Query(5, gt=0), account=Depends(user), db=Depends(database)):
    tasks = load_tasks(db, user_id=account["id"])
    settings = db.execute("SELECT top_n_algorithm FROM algorithm_settings WHERE id = 1").fetchone()
    result = top(tasks, n, settings["top_n_algorithm"])
    return [summary(task, account["id"]) for task in result]


@router.get("/recommended")
def recommended(taskIds: list[str] | None = Query(None), account=Depends(user), db=Depends(database)):
    # Без параметра планируем все задачи. Пустой выбор даёт пустой план.
    selected = None if taskIds is None else list(parse_ids(taskIds))
    tasks = load_tasks(db, user_id=account["id"])
    try:
        plan = get_recommended_tasks(tasks, selected_ids=selected)
    except TaskDependencyCycleError:
        raise ApiError(409, "В зависимостях есть цикл", "TASK_DEPENDENCY_CYCLE")
    return [summary(task, account["id"]) for task in plan]


@router.post("", status_code=201)
def create(data: Task, account=Depends(user), db=Depends(database)):
    row = data.model_dump()
    row["description"] = data.description or ""
    row["ownerUserId"] = account["id"]  # add_task сразу записывает владельца в task_members.
    result = task_details(db, add_task(db, row))
    db.commit()
    return result


@router.get("/{task_id}")
def details(task_id: TaskId, account=Depends(user), db=Depends(database)):
    require(db, account, task_id, ANY)
    return task_details(db, task_id)


@router.put("/{task_id}", status_code=204)
def edit(task_id: TaskId, data: EditTask, account=Depends(user), db=Depends(database)):
    require(db, account, task_id, EDIT)
    db.execute("SELECT id FROM tasks WHERE id = %s FOR UPDATE", (task_id,))
    if data.status == "completed":
        waiting = db.execute("""
            SELECT 1 FROM task_dependencies d JOIN tasks t ON t.id = d.dependency_task_id
            WHERE d.task_id = %s AND t.status <> 'completed' LIMIT 1
        """, (task_id,)).fetchone()
        if waiting:
            raise ApiError(409, "Нельзя завершить задачу, пока не выполнены все её зависимости",
                           "TASK_COMPLETION_BLOCKED")
    db.execute("""
        UPDATE tasks SET name = %s, description = %s, priority = %s, status = %s,
               deadline = %s, estimated_duration_minutes = %s WHERE id = %s
    """, (data.name, data.description or "", data.priority, data.status,
          data.deadline, data.estimatedDurationMinutes, task_id))
    db.commit()


@router.delete("/{task_id}", status_code=204)
def delete(task_id: TaskId, account=Depends(user), db=Depends(database)):
    if require_quiet(db, account, task_id, OWNER):
        remove_task(db, task_id)  # Перед удалением передаёт зависимости следующим задачам.
        db.commit()


# ---- Участники задачи ----

@router.get("/{task_id}/members")
def members(task_id: TaskId, account=Depends(user), db=Depends(database)):
    require(db, account, task_id, ANY)
    return db.execute("""
        SELECT m.user_id AS "userId", u.username, m.role
        FROM task_members m JOIN users u ON u.id = m.user_id
        WHERE m.task_id = %s ORDER BY m.role <> 'owner', m.user_id
    """, (task_id,)).fetchall()


@router.post("/{task_id}/members", status_code=201)
def add_member(task_id: TaskId, data: NewMember, account=Depends(user), db=Depends(database)):
    require(db, account, task_id, OWNER)
    if not db.execute("SELECT id FROM users WHERE id = %s FOR KEY SHARE", (data.userId,)).fetchone():
        raise ApiError(404, "Пользователь не найден", "USER_NOT_FOUND")
    try:
        db.execute("INSERT INTO task_members (task_id, user_id, role) VALUES (%s, %s, %s)",
                   (task_id, data.userId, data.role))
    except UniqueViolation:
        raise ApiError(409, "Пользователь уже участвует в задаче", "MEMBER_ALREADY_EXISTS")
    db.commit()


@router.patch("/{task_id}/members/{user_id}", status_code=204)
def change_member(task_id: TaskId, user_id: Id, data: MemberRole,
                  account=Depends(user), db=Depends(database)):
    require(db, account, task_id, OWNER)
    row = db.execute("SELECT role FROM task_members WHERE task_id = %s AND user_id = %s FOR UPDATE",
                     (task_id, user_id)).fetchone()
    if not row:
        raise ApiError(404, "Участник не найден", "MEMBER_NOT_FOUND")
    if row["role"] == "owner":
        raise ApiError(400, "Роль владельца изменить нельзя", "OWNER_ROLE_LOCKED")
    db.execute("UPDATE task_members SET role = %s WHERE task_id = %s AND user_id = %s",
               (data.role, task_id, user_id))
    db.commit()


@router.delete("/{task_id}/members/{user_id}", status_code=204)
def remove_member(task_id: TaskId, user_id: Id, account=Depends(user), db=Depends(database)):
    if not require_quiet(db, account, task_id, OWNER):
        return
    row = db.execute("SELECT role FROM task_members WHERE task_id = %s AND user_id = %s FOR UPDATE",
                     (task_id, user_id)).fetchone()
    if not row:
        return
    if row["role"] == "owner":
        raise ApiError(400, "Нельзя удалить владельца задачи", "OWNER_ROLE_LOCKED")
    db.execute("DELETE FROM task_members WHERE task_id = %s AND user_id = %s", (task_id, user_id))
    db.commit()


@router.post("/{task_id}/dependencies/{other_id}", status_code=204)
def add_dependency(task_id: TaskId, other_id: Id, account=Depends(user), db=Depends(database)):
    # Две одновременные проверки не должны пропустить цикл A → B → A.
    db.execute("LOCK TABLE task_dependencies IN SHARE ROW EXCLUSIVE MODE")
    require(db, account, task_id, EDIT)
    require(db, account, other_id, ANY)
    if task_id == other_id:
        raise ApiError(400, "Задача не может зависеть от себя")

    rows = db.execute("SELECT task_id, dependency_task_id FROM task_dependencies")
    edges = [(row["task_id"], row["dependency_task_id"]) for row in rows]
    if (task_id, other_id) in edges:
        raise ApiError(409, "Зависимость уже есть", "TASK_DEPENDENCY_EXISTS")
    if not can_add_dependency(edges, task_id, other_id):
        raise ApiError(409, "Зависимость создаст цикл", "TASK_DEPENDENCY_CYCLE")
    db.execute("INSERT INTO task_dependencies (task_id, dependency_task_id) VALUES (%s, %s)",
               (task_id, other_id))
    db.commit()


@router.delete("/{task_id}/dependencies/{other_id}", status_code=204)
def delete_dependency(task_id: TaskId, other_id: Id, account=Depends(user), db=Depends(database)):
    if require_quiet(db, account, task_id, EDIT):
        db.execute("DELETE FROM task_dependencies WHERE task_id = %s AND dependency_task_id = %s",
                   (task_id, other_id))
        db.commit()
