from fastapi.testclient import TestClient

from app.main import app


def test_student_session(db):
    with TestClient(app) as client:
        credentials = {"username": "Review", "password": "Example123!"}
        assert client.post("/auth/register", json=credentials).status_code == 201
        assert client.post("/auth/login", json=credentials).status_code == 200
        assert client.get("/auth/me").json()["username"] == "Review"
        task = client.post("/tasks", json={"name": "Тема", "priority": 9}).json()
        exam = {"name": "Алгебра", "date": "2026-12-24", "taskIds": [task["id"]]}
        assert client.post("/exams", json=exam).status_code == 201
        assert client.get("/exams").json()[0]["taskIds"] == exam["taskIds"]
        assert client.post("/auth/logout").status_code == 204
        assert client.get("/tasks").status_code == 401
