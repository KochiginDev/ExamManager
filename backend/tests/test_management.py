from hashlib import sha256
import json
from pathlib import Path

import psycopg
import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def db():
    with psycopg.connect(autocommit=True) as connection:
        if connection.info.dbname != "exam_test" or connection.info.host != "test-db":
            pytest.fail("Запусти тесты через compose.test.yml в отдельной базе")
        connection.execute("SET search_path TO exam_manager")
        connection.execute("TRUNCATE users, tasks, tags RESTART IDENTITY CASCADE")
        connection.execute("UPDATE algorithm_settings SET sort_algorithm='MERGE', top_n_algorithm='BST'")
        for name, role in [("student", "USER"), ("teacher", "ADMIN"), ("other", "USER")]:
            connection.execute("INSERT INTO users (username, password_hash, role) VALUES (%s, 'test', %s)",
                               (name, role))
            connection.execute("""
                INSERT INTO sessions (token_hash, user_id, expires_at)
                SELECT %s, id, now() + interval '1 hour' FROM users WHERE username = %s
            """, (sha256(name.encode()).hexdigest(), name))
        yield connection


@pytest.fixture
def client(db):
    with TestClient(app) as client:
        client.cookies.set("JSESSIONID", "student")
        yield client


@pytest.fixture
def admin(client):
    client.cookies.set("JSESSIONID", "teacher")
    return client


def upload(client, filename, data=None, path="/tasks/import"):
    if data is None:
        data = (Path("samples") / filename).read_bytes()
    return client.post(path, files={"file": (filename, data)})


@pytest.mark.parametrize("filename,count", [
    ("10-tasks.csv", 10), ("10-tasks.json", 10), ("100-tasks.csv", 100), ("100-tasks.json", 100),
    ("chain.csv", 3), ("chain.json", 3), ("invalid-header.csv", 0), ("invalid-cycle.json", 0),
    ("invalid-priority.json", 0), ("empty.json", 0), ("broken.json", 0)
])
def test_examples(client, db, filename, count):
    response = upload(client, filename)
    if count:
        assert response.status_code == 201, response.text
        assert response.content == b""
    else:
        assert response.status_code == 400
        assert response.json()["error"] == "IMPORT_VALIDATION_ERROR"
    assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == count
    assert db.execute("SELECT count(*) FROM task_members WHERE user_id=1 AND role='owner'").fetchone()[0] == count
    links = db.execute("SELECT count(*) FROM task_dependencies").fetchone()[0]
    assert links == (2 if filename.startswith("chain") else 0)


def test_statistics(client, db):
    upload(client, "10-tasks.csv")
    db.execute("UPDATE tasks SET status='completed' WHERE priority=2")
    db.execute("UPDATE tasks SET status='started' WHERE priority=0")
    db.execute("INSERT INTO task_members VALUES (1, 3, 'viewer')")
    stats = client.get("/statistics/task").json()
    assert [stats[key] for key in ["total", "planned", "completed", "started"]] == [10, 8, 1, 1]
    assert stats["priorityDistribution"]["10"] == 0
    assert sum(stats["priorityDistribution"].values()) == 10
    client.cookies.set("JSESSIONID", "other")
    assert client.get("/statistics/task").json()["total"] == 1
    client.cookies.set("JSESSIONID", "teacher")
    assert client.get("/admin/statistics").json() == {"users": 3, "tasks": stats}


def test_access(client, db):
    for path in ["users", "statistics", "tasks", "tags", "settings/algorithms", "tasks/top-priority"]:
        assert client.get("/admin/" + path).status_code == 403
    assert upload(client, "chain.csv", path="/admin/tasks/import").status_code == 403
    db.execute("UPDATE users SET blocked=true WHERE id=1")
    assert client.get("/statistics/task").status_code == 401
    client.cookies.clear()
    assert upload(client, "chain.csv").status_code == 401
    assert client.get("/admin/tasks").status_code == 401


def test_users(admin, db):
    data = {"username": "New", "password": "Sample123!"}
    response = admin.post("/admin/users", json=data)
    assert response.status_code == 201
    assert response.json() == {"id": 4, "username": "New", "role": "USER"}
    assert "password" not in admin.get("/admin/users").text
    password = db.execute("SELECT password_hash FROM users WHERE id=4").fetchone()[0]
    assert PasswordHasher().verify(password, data["password"])
    assert admin.post("/admin/users", json=data).status_code == 409
    assert admin.delete("/admin/users/4").status_code == 204
    assert admin.put("/admin/users/1/role", json={"role": "ADMIN"}).status_code == 204
    admin.cookies.set("JSESSIONID", "student")
    assert admin.get("/admin/users").status_code == 401


def test_settings(admin):
    path = "/admin/settings/algorithms"
    settings = {"sortAlgorithm": "QUICK", "topNAlgorithm": "BST"}
    assert admin.put(path, json=settings).status_code == 204
    assert admin.put(path, json={"sortAlgorithm": "BAD"}).status_code == 400
    assert admin.get(path).json() == settings


def test_admin_import(admin, db):
    rows = json.loads(Path("samples/chain.json").read_text())
    for i, row in enumerate(rows):
        row["ownerUserId"] = i + 1
    path = "/admin/tasks/import"
    rows[2]["ownerUserId"] = 9999
    response = upload(admin, "file.json", json.dumps(rows), path)
    assert response.status_code == 400
    assert "JSON[2]" in response.text
    assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == 0
    rows[2]["ownerUserId"] = 3
    assert upload(admin, "file.json", json.dumps(rows[::-1]), path).status_code == 201
    assert admin.delete("/admin/users/1").status_code == 409
    assert admin.get("/admin/tasks/top-priority").json()["result"][0]["priority"] == 9
    assert admin.get("/admin/tasks/1").json()["dependencies"][0]["id"] == 2
    update = {"name": "A", "priority": 2, "status": "completed"}
    assert admin.put("/admin/tasks/1", json=update).status_code == 409
    assert admin.delete("/admin/tasks/2").status_code == 204
    assert admin.get("/admin/tasks/1").json()["dependencies"][0]["id"] == 3


def test_task_and_tags(admin, db):
    task = {"name": "Тема", "priority": 0, "ownerUserId": 1}
    response = admin.post("/admin/tasks", json=task)
    assert response.status_code == 201, response.text
    assert response.json()["members"][0]["userId"] == 1
    db.execute("INSERT INTO tags (name,owner_user_id) VALUES ('Теория',1)")
    db.execute("INSERT INTO task_tags VALUES (1,1)")
    assert admin.get("/admin/tags").json()[0]["ownerUsername"] == "student"
    assert admin.get("/admin/tasks?tagIds=1&userIds=1,3&priority=0").json()["result"][0]["id"] == 1
    assert admin.get("/admin/tasks?userIds=3").json()["result"] == []
    change = {"name": "Итог", "priority": 10, "status": "completed"}
    assert admin.put("/admin/tasks/1", json=change).status_code == 204
    assert admin.get("/admin/tasks/1").json()["status"] == "completed"


def test_comparison(admin):
    upload(admin, "10-tasks.json")
    for method in ["MERGE", "INSERTION", "QUICK", "BST"]:
        data = admin.get("/admin/tasks/top-priority?n=3&algorithm=" + method).json()
        assert [t["priority"] for t in data["result"]] == [9, 8, 7]
        assert data["executionTimeMs"] >= 0
        if method != "BST":
            data = admin.get("/admin/tasks?query=чЁТ&sortBy=PRIORITY&algorithm=" + method).json()
            assert [t["priority"] for t in data["result"]] == [1, 3, 5, 7, 9]


def test_rollback(client, db):
    # Ошибка в БД на последней записи должна отменить и предыдущие вставки.
    db.execute("ALTER TABLE tasks ADD CONSTRAINT test_limit CHECK (priority < 9)")
    try:
        with pytest.raises(psycopg.errors.CheckViolation):
            upload(client, "10-tasks.json")
        assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM task_members").fetchone()[0] == 0
    finally:
        db.execute("ALTER TABLE tasks DROP CONSTRAINT test_limit")


def test_multiline_csv(admin):
    header = "name,description,priority,deadline,estimatedDurationMinutes,ownerUserId\n"
    data = header + 'A,"строка 1,\nстрока 2",5,,,1\nB,,7,,,3\n'
    response = upload(admin, "file.csv", data.encode("utf-8-sig"), "/admin/tasks/import")
    assert response.status_code == 201, response.text
    assert admin.get("/admin/tasks/1").json()["description"] == "строка 1,\nстрока 2"
    bad = data.replace("B,,7", "B,,12")
    response = upload(admin, "file.csv", bad, "/admin/tasks/import")
    assert response.status_code == 400
    assert "строка 4" in response.text and "priority" in response.text
    assert admin.get("/admin/statistics").json()["tasks"]["total"] == 2


@pytest.mark.parametrize("changes", [
    {"taskKey": "b"}, {"dependencyKeys": ["unknown"]}, {"dependencyKeys": ["b", "b"]},
    {"dependencyKeys": ["a"]}, {"priority": 1.5}, {"priority": True},
    {"ownerUserId": 2}, {"deadline": "2026-12-20T18:00:00"}, {"name": "  "},
    {"estimatedDurationMinutes": 0}
])
def test_bad_row(client, changes):
    rows = json.loads(Path("samples/chain.json").read_text())
    rows[0].update(changes)
    assert upload(client, "test.json", json.dumps(rows)).status_code == 400
    assert client.get("/statistics/task").json()["total"] == 0


def test_file_errors(client):
    assert client.post("/tasks/import").status_code == 400
    assert client.post("/tasks/import", json=[]).status_code == 415
    assert upload(client, "wrong.txt", b"[]").status_code == 400
    assert upload(client, "big.csv", b"a" * (10 * 1024 * 1024 + 1)).status_code == 413
    assert client.get("/statistics/task").json()["total"] == 0


def test_sessions(admin, db):
    assert admin.put("/admin/users/2/role", json={"role": "ADMIN"}).status_code == 204
    assert admin.get("/admin/users").status_code == 200
    db.execute("UPDATE sessions SET expires_at = now() - interval '1 minute'")
    assert admin.get("/admin/users").status_code == 401


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200
