import datetime as dt
import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.services.access import ApiError, database, user
from app.services.tasks import Id

router = APIRouter(prefix="/exams", tags=["Экзамены"])


class Exam(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    date: dt.date
    taskIds: list[StrictInt] = Field(max_length=1000)

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Недопустимый символ")
            return value.strip()
        return value

    @field_validator("date", mode="before")
    @classmethod
    def day(cls, value):
        # Только календарный день YYYY-MM-DD, без времени и чисел.
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Ожидается дата в формате YYYY-MM-DD")
        return dt.date.fromisoformat(value)

    @field_validator("taskIds")
    @classmethod
    def unique(cls, ids):
        if len(set(ids)) != len(ids) or any(i < 1 for i in ids):
            raise ValueError("Нужны уникальные положительные ID")
        return ids


def exams_of(db, account, exam_id=None):
    """Экзамены пользователя. В taskIds только задачи, к которым у него сейчас есть доступ."""
    sql = 'SELECT id, name, exam_date AS date FROM exams WHERE owner_user_id = %s'
    params = [account["id"]]
    if exam_id is not None:
        sql += " AND id = %s"
        params.append(exam_id)
    exams = db.execute(sql + " ORDER BY exam_date, id", params).fetchall()
    by_id = {exam["id"]: exam for exam in exams}
    for exam in exams:
        exam["taskIds"] = []
    links = db.execute("""
        SELECT et.exam_id, et.task_id FROM exam_tasks et
        JOIN task_members m ON m.task_id = et.task_id AND m.user_id = %s
        WHERE et.exam_id = ANY(%s) ORDER BY et.task_id
    """, (account["id"], list(by_id)))
    for link in links:
        by_id[link["exam_id"]]["taskIds"].append(link["task_id"])
    return exams


def check_tasks(db, account, ids):
    """Каждая задача должна быть доступна пользователю (он её участник)."""
    found = {row["task_id"] for row in db.execute(
        "SELECT task_id FROM task_members WHERE user_id = %s AND task_id = ANY(%s)", (account["id"], ids))}
    missing = [i for i in ids if i not in found]
    if missing:
        raise ApiError(403, "Нет доступа к задачам: " + ", ".join(map(str, missing)), "TASK_ACCESS_DENIED")


def own_exam(db, account, exam_id):
    row = db.execute("SELECT owner_user_id FROM exams WHERE id = %s FOR UPDATE", (exam_id,)).fetchone()
    if row and row["owner_user_id"] != account["id"]:
        raise ApiError(403, "Это чужой экзамен", "EXAM_ACCESS_DENIED")
    return row


def save_tasks(db, exam_id, ids):
    db.execute("DELETE FROM exam_tasks WHERE exam_id = %s", (exam_id,))
    for task_id in ids:
        db.execute("INSERT INTO exam_tasks (exam_id, task_id) VALUES (%s, %s)", (exam_id, task_id))


@router.get("")
def list_exams(account=Depends(user), db=Depends(database)):
    return exams_of(db, account)


@router.post("", status_code=201)
def create(data: Exam, account=Depends(user), db=Depends(database)):
    check_tasks(db, account, data.taskIds)
    exam = db.execute("""
        INSERT INTO exams (owner_user_id, name, exam_date) VALUES (%s, %s, %s) RETURNING id
    """, (account["id"], data.name, data.date)).fetchone()
    save_tasks(db, exam["id"], data.taskIds)
    result = exams_of(db, account, exam["id"])[0]
    db.commit()
    return result


@router.put("/{exam_id}")
def update(exam_id: Id, data: Exam, account=Depends(user), db=Depends(database)):
    if not own_exam(db, account, exam_id):
        raise ApiError(404, "Экзамен не найден", "EXAM_NOT_FOUND")
    check_tasks(db, account, data.taskIds)
    db.execute("UPDATE exams SET name = %s, exam_date = %s WHERE id = %s", (data.name, data.date, exam_id))
    save_tasks(db, exam_id, data.taskIds)
    result = exams_of(db, account, exam_id)[0]
    db.commit()
    return result


@router.delete("/{exam_id}", status_code=204)
def delete(exam_id: Id, account=Depends(user), db=Depends(database)):
    if own_exam(db, account, exam_id):
        db.execute("DELETE FROM exams WHERE id = %s", (exam_id,))  # Связи с задачами уходят каскадом, задачи остаются.
        db.commit()
