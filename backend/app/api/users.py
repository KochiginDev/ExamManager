from fastapi import APIRouter, Depends, HTTPException, Query

from app.services.access import database, user
from app.services.admin_tasks import contains

router = APIRouter(prefix="/users", tags=["Пользователи"])


@router.get("/search")
def search(query: str = Query(min_length=1, max_length=50), account=Depends(user), db=Depends(database)):
    # Пробелы в запросе значимы, но запрос только из пробелов не принимаем.
    if not query.strip() or "\x00" in query:
        raise HTTPException(400, "Проверьте строку поиска")
    needle = query.casefold()
    found = []
    for row in db.execute("SELECT id, username FROM users ORDER BY id"):
        if contains(row["username"].casefold(), needle):  # Алгоритм Кнута — Морриса — Пратта.
            found.append(row)
            if len(found) == 10:
                break
    return found
