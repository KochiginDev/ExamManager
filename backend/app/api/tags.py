from typing import Literal

from fastapi import APIRouter, Depends
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.access import ApiError, database, user
from app.services.tasks import EDIT, Id, TaskId, require, require_quiet

router = APIRouter(tags=["Теги"])


class TagName(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=50)

    @field_validator("name", mode="before")
    @classmethod
    def clean(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Недопустимый символ")
            return value.strip()
        return value


def duplicate():
    return ApiError(409, "Личный тег с таким названием уже существует", "TAG_ALREADY_EXISTS")


def own_tag(db, account, tag_id):
    """Тег, который можно менять: только личный тег текущего пользователя."""
    tag = db.execute("SELECT id, owner_user_id FROM tags WHERE id = %s FOR UPDATE", (tag_id,)).fetchone()
    if tag and tag["owner_user_id"] != account["id"]:
        raise ApiError(403, "Нельзя менять общий или чужой тег", "TAG_ACCESS_DENIED")
    return tag


@router.post("/tags", status_code=201)
def create_tag(data: TagName, account=Depends(user), db=Depends(database)):
    try:
        tag = db.execute("""
            INSERT INTO tags (owner_user_id, name) VALUES (%s, %s)
            RETURNING id, name, owner_user_id AS "ownerUserId"
        """, (account["id"], data.name)).fetchone()
    except UniqueViolation:  # Индекс по владельцу и LOWER(name).
        raise duplicate()
    db.commit()
    return tag


@router.get("/tags")
def tags(scope: Literal["ASSIGNABLE", "VISIBLE"] = "ASSIGNABLE", account=Depends(user), db=Depends(database)):
    # ASSIGNABLE: общие и свои теги. VISIBLE: плюс чужие теги на доступных мне задачах.
    visible = ""
    if scope == "VISIBLE":
        visible = """OR t.id IN (SELECT tt.tag_id FROM task_tags tt
                                  JOIN task_members m ON m.task_id = tt.task_id WHERE m.user_id = %(me)s)"""
    return db.execute(f"""
        SELECT t.id, t.name, t.owner_user_id AS "ownerUserId" FROM tags t
        WHERE t.owner_user_id IS NULL OR t.owner_user_id = %(me)s {visible} ORDER BY t.id
    """, {"me": account["id"]}).fetchall()


@router.patch("/tags/{tag_id}", status_code=204)
def rename_tag(tag_id: Id, data: TagName, account=Depends(user), db=Depends(database)):
    if not own_tag(db, account, tag_id):
        raise ApiError(404, "Тег не найден", "TAG_NOT_FOUND")
    try:
        db.execute("UPDATE tags SET name = %s WHERE id = %s", (data.name, tag_id))
    except UniqueViolation:
        raise duplicate()
    db.commit()


@router.delete("/tags/{tag_id}", status_code=204)
def delete_tag(tag_id: Id, account=Depends(user), db=Depends(database)):
    if own_tag(db, account, tag_id):
        db.execute("DELETE FROM tags WHERE id = %s", (tag_id,))  # Привязки удаляются каскадом, задачи остаются.
        db.commit()


@router.post("/tasks/{task_id}/tags/{tag_id}", status_code=204)
def add_task_tag(task_id: TaskId, tag_id: Id, account=Depends(user), db=Depends(database)):
    require(db, account, task_id, EDIT)
    tag = db.execute("SELECT id, owner_user_id FROM tags WHERE id = %s FOR KEY SHARE", (tag_id,)).fetchone()
    if not tag:
        raise ApiError(404, "Тег не найден", "TAG_NOT_FOUND")
    if account["role"] != "ADMIN" and tag["owner_user_id"] not in (None, account["id"]):
        raise ApiError(403, "Нельзя назначить чужой личный тег", "TAG_ACCESS_DENIED")
    try:
        db.execute("INSERT INTO task_tags (task_id, tag_id) VALUES (%s, %s)", (task_id, tag_id))
    except UniqueViolation:
        raise ApiError(409, "Тег уже добавлен к задаче", "TAG_ALREADY_ADDED")
    db.commit()


@router.delete("/tasks/{task_id}/tags/{tag_id}", status_code=204)
def remove_task_tag(task_id: TaskId, tag_id: Id, account=Depends(user), db=Depends(database)):
    if require_quiet(db, account, task_id, EDIT):
        db.execute("DELETE FROM task_tags WHERE task_id = %s AND tag_id = %s", (task_id, tag_id))
        db.commit()
