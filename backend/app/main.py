import psycopg
from fastapi import FastAPI, HTTPException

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
