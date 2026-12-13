from fastapi import APIRouter, Depends

from app.services.access import admin, database, user
from app.services.statistics import statistics

router = APIRouter(tags=["Статистика"])


@router.get("/statistics/task")
def my_statistics(account=Depends(user), db=Depends(database)):
    return statistics(db, account["id"])


@router.get("/admin/statistics", dependencies=[Depends(admin)])
def all_statistics(db=Depends(database)):
    users = db.execute("SELECT count(*) AS total FROM users").fetchone()
    return {"users": users["total"], "tasks": statistics(db)}
