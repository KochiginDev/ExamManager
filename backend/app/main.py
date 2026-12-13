import psycopg
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api import admin, admin_tasks, auth, exams, import_tasks, statistics, tags, tasks, users
from app.services.access import ApiError

app = FastAPI(title="ExamManager")


@app.get("/")
def home():
    return {"message": "Сервер работает"}


@app.get("/health")
def health():
    # Данные для подключения передаёт Docker.
    try:
        with psycopg.connect(connect_timeout=3) as db:
            db.execute("SELECT 1")
    except psycopg.Error:
        raise HTTPException(status_code=503, detail="База данных недоступна")

    return {"status": "ok"}


# Фиксированные пути /import и /top-priority должны идти перед /{task_id}.
app.include_router(import_tasks.router)
app.include_router(statistics.router)
app.include_router(admin.router)
app.include_router(admin_tasks.router)
app.include_router(auth.router)
app.include_router(users.router)
# В tasks.py фиксированные пути (/search, /top-priority, /recommended) пишем выше /{task_id}.
app.include_router(tasks.router)
app.include_router(tags.router)
app.include_router(exams.router)


@app.exception_handler(HTTPException)
async def error(request, exc):
    codes = {400: "VALIDATION_ERROR", 401: "UNAUTHORIZED", 403: "FORBIDDEN",
             415: "UNSUPPORTED_MEDIA_TYPE", 404: "NOT_FOUND", 409: "DATA_INTEGRITY_VIOLATION", 413: "FILE_TOO_LARGE"}
    code = getattr(exc, "code", None) or codes.get(exc.status_code, "ERROR")
    if exc.status_code == 400 and request.url.path.endswith("/import"):
        code = "IMPORT_VALIDATION_ERROR"
    if exc.status_code == 409 and request.url.path.startswith("/admin/tasks/"):
        code = "TASK_COMPLETION_BLOCKED"
    if exc.status_code == 404 and exc.detail == "Пользователь не найден":
        code = "USER_NOT_FOUND"
    body = {"status": exc.status_code, "error": code, "message": exc.detail, **getattr(exc, "extra", {})}
    return JSONResponse(body, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    content_type = request.headers.get("content-type", "").split(";")[0]
    if request.method in ("POST", "PUT", "PATCH") and content_type:
        expected = "multipart/form-data" if request.url.path.endswith("/import") else "application/json"
        if content_type != expected:
            return await error(request, HTTPException(415, "Неподдерживаемый тип данных"))
    if request.url.path == "/auth/login":
        # Пустое тело, лишние поля и битый JSON при входе дают тот же ответ, что неверный пароль.
        return await error(request, ApiError(401, "Неверный логин или пароль", "INVALID_CREDENTIALS"))
    field = exc.errors()[0]["loc"][-1]
    return await error(request, HTTPException(400, f"Проверьте поле {field}"))
