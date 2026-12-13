from time import perf_counter
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.services.access import admin, database
from app.services.admin_tasks import contains, load_tasks, remove_task, summary, task_details
from app.services.comparison import sorts, top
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
    result = []
    for task in load_tasks(db):
        if users and not any(m["userId"] in users for m in task["members"]):
            continue
        if tags and not any(t["id"] in tags for t in task["tags"]):
            continue
        if status and task["status"] != status:
            continue
        if priority is not None and task["priority"] != priority:
            continue
        date = task["deadline"]
        if deadlineFrom and (not date or date < deadlineFrom):
            continue
        if deadlineTo and (not date or date > deadlineTo):
            continue
        if query.strip() and not contains(task["name"].casefold(), query.casefold()):
            continue
        result.append(summary(task, account["id"]))

    elapsed = None
    if sortBy:
        keys = []
        for i, task in enumerate(result):
            value = task[sortBy.lower()]
            if sortBy == "NAME":
                value = value.casefold()
            keys.append((value is None, value, i))
        start = perf_counter()
        keys = sorts[algorithm](keys)
        if direction == "DESC":
            keys.reverse()
        elapsed = (perf_counter() - start) * 1000
        result = [result[i] for missing, value, i in keys]
    return {"result": result, "executionTimeMs": elapsed}


@router.get("/top-priority")
def best(account=Depends(admin), db=Depends(database),
         userId: int | None = Query(None, gt=0), n: int = Query(5, gt=0),
         algorithm: Literal["BST", "MERGE", "QUICK", "INSERTION"] = "BST"):
    target = userId or account["id"]
    tasks_by_id = {}
    keys = []
    for task in load_tasks(db):
        if any(m["userId"] == target for m in task["members"]):
            tasks_by_id[task["id"]] = task
            date = task["deadline"]
            keys.append((-task["priority"], date is None, date, task["id"]))
    start = perf_counter()
    chosen = top(keys, n, algorithm)
    elapsed = (perf_counter() - start) * 1000
    result = [summary(tasks_by_id[key[-1]], account["id"]) for key in chosen]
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
