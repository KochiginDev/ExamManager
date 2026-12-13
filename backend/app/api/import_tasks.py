import csv

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile

from app.services.access import admin, database, user
from app.services.task_import import parse_file, save_rows

router = APIRouter(tags=["Импорт"])
LIMIT = 10 * 1024 * 1024


def upload(file, db, owner):
    if not file or not file.filename:
        raise HTTPException(400, "Выберите файл")
    name = file.filename.lower()
    if not name.endswith((".json", ".csv")):
        raise HTTPException(400, "Загрузите CSV или JSON")
    data = file.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, "Файл больше 10 МБ")
    try:
        extension = ".csv" if name.endswith(".csv") else ".json"
        rows = parse_file(data, extension, owner)
        save_rows(db, rows)
    except (UnicodeError, RecursionError, csv.Error):
        raise HTTPException(400, "Проверьте структуру файла и кодировку UTF-8")
    except ValueError as error:
        raise HTTPException(400, str(error))


@router.post("/tasks/import", status_code=201, response_class=Response)
def my_import(file: UploadFile, account=Depends(user), db=Depends(database)):
    upload(file, db, account["id"])


@router.post("/admin/tasks/import", status_code=201, response_class=Response)
def admin_import(file: UploadFile, account=Depends(admin), db=Depends(database)):
    upload(file, db, None)
