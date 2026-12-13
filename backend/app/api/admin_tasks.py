from time import perf_counter
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.services.access import admin, database
from app.services.admin_tasks import load_tasks, remove_task, summary, task_details
from app.algorithms.searching import filter_tasks
from app.algorithms.sorting import sort_tasks
from app.services.comparison import top
from app.services.task_import import add_task

router = APIRouter(prefix="/admin/tasks", tags=["Задачи администратора"], dependencies=[Depends(admin)])
Status = Literal["planned", "started", "completed"]


class Task(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=5000)
    priority: StrictInt = Field(ge=0, le=10)
    deadline: AwareDatetime | None = None
    estimatedDurationMinutes: StrictInt | None = Field(default=None, ge=1, le=2147483647)

    @field_validator("deadline", mode="before")
    @classmethod
    def date_string(cls, value):
        if value is not None and not isinstance(value, str):
            raise ValueError("Ожидается дата в формате ISO 8601")
        return value

    @field_validator("name", "description", mode="before")
    @classmethod
    def clean(cls, value, info):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Недопустимый символ")
            if info.field_name == "name":
                return value.strip()
        return value


class NewTask(Task):
    ownerUserId: StrictInt = Field(gt=0)


class EditTask(Task):
    status: Status


def parse_ids(values):
    result = set()
    for value in values:
        for part in value.split(","):
            if not part:
                continue
            if not part.isascii() or not part.isdigit() or len(part) > 19 or int(part) < 1:
                raise HTTPException(400, "Проверьте список ID")
            result.add(int(part))
    return result


@router.get("")
def tasks(account=Depends(admin), db=Depends(database),
          userIds: list[str] = Query(default=[]), tagIds: list[str] = Query(default=[]),
          status: Status | None = None, priority: int | None = Query(None, ge=0, le=10),
          deadlineFrom: AwareDatetime | None = None, deadlineTo: AwareDatetime | None = None,
          query: str = Query("", max_length=255),
          sortBy: Literal["PRIORITY", "DEADLINE", "NAME"] | None = None,
          direction: Literal["ASC", "DESC"] = "ASC",
          algorithm: Literal["MERGE", "QUICK", "INSERTION"] = "MERGE"):
    users = parse_ids(userIds)
    tags = parse_ids(tagIds)
    if "\x00" in query:
        raise HTTPException(400, "Проверьте строку поиска")
    tasks = load_tasks(db)
    if users:
        tasks = [t for t in tasks if any(m["userId"] in users for m in t["members"])]
    tasks = filter_tasks(tasks, status, priority, deadlineFrom, deadlineTo, tags, query)
    elapsed = None
    if sortBy:
        start = perf_counter()
        tasks = sort_tasks(tasks, sortBy, direction, algorithm)
        elapsed = (perf_counter() - start) * 1000
    result = [summary(task, account["id"]) for task in tasks]
    return {"result": result, "executionTimeMs": elapsed}


@router.get("/top-priority")
def best(account=Depends(admin), db=Depends(database),
         userId: int | None = Query(None, gt=0), n: int = Query(5, gt=0),
         algorithm: Literal["BST", "MERGE", "QUICK", "INSERTION"] = "BST"):
    target = userId or account["id"]
    tasks = load_tasks(db, user_id=target)
    start = perf_counter()
    chosen = top(tasks, n, algorithm)
    elapsed = (perf_counter() - start) * 1000
    result = [summary(task, account["id"]) for task in chosen]
    return {"result": result, "executionTimeMs": elapsed}


@router.post("", status_code=201)
def create(data: NewTask, db=Depends(database)):
    owner = db.execute("SELECT id FROM users WHERE id = %s FOR KEY SHARE", (data.ownerUserId,))
    if not owner.fetchone():
        raise HTTPException(404, "Пользователь не найден")
    row = data.model_dump()
    row["description"] = data.description or ""
    return task_details(db, add_task(db, row))


@router.get("/{task_id}")
def details(task_id: int, db=Depends(database)):
    return task_details(db, task_id)


@router.put("/{task_id}", status_code=204)
def edit(task_id: int, data: EditTask, db=Depends(database)):
    task = task_details(db, task_id)
    if data.status == "completed":
        for other in task["dependencies"]:
            if other["status"] != "completed":
                raise HTTPException(409, "Сначала выполните задачи, от которых зависит эта")
    db.execute("""
        UPDATE tasks SET name = %s, description = %s, priority = %s, status = %s,
               deadline = %s, estimated_duration_minutes = %s WHERE id = %s
    """, (data.name, data.description or "", data.priority, data.status,
          data.deadline, data.estimatedDurationMinutes, task_id))


@router.delete("/{task_id}", status_code=204)
def delete(task_id: int, db=Depends(database)):
    remove_task(db, task_id)
