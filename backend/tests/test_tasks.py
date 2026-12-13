import pytest


def test_task_fields(client):
    data = {"name": "Тема", "priority": 4}
    response = client.post("/tasks", json=data)
    assert response.status_code == 201
    task = response.json()
    assert type(task["id"]) is int and type(task["priority"]) is int
    assert task["name"] == "Тема"
    assert task["status"] is False
    assert task["deadline"] == ""
    url = f"/tasks/{task['id']}"
    data.update(name="Новая тема", status=True, deadline="2026-12-24T10:00:00Z")
    assert client.put(url, json=data).status_code == 204
    updated = client.get(url).json()
    assert updated["name"] == "Новая тема"
    assert updated["status"] is True
    assert updated["deadline"].startswith("2026-12-24T10:00:00")
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404


def test_old_status_is_preserved(client, db):
    data = {"name": "Тема", "priority": 3}
    client.post("/tasks", json=data)
    db.execute("UPDATE tasks SET status='started' WHERE id=1")
    assert client.get("/tasks/1").json()["status"] is False
    data.update(name="Тема 2", status=False, deadline="")
    assert client.put("/tasks/1", json=data).status_code == 204
    assert db.execute("SELECT status FROM tasks WHERE id=1").fetchone()[0] == "started"


@pytest.mark.parametrize("fields", [
    {"priority": 11}, {"priority": 1.5}, {"priority": True},
    {"name": " "}, {"deadline": "abc"}, {"deadline": "2026-12-01T10:00:00"}
])
def test_bad_inputs(client, fields):
    data = {"name": "А", "priority": 4, **fields}
    assert client.post("/tasks", json=data).status_code == 400
    assert client.get("/tasks").json() == []


def test_boolean_required(client):
    data = {"name": "А", "priority": 4}
    client.post("/tasks", json=data)
    for status in ["completed", "false", 1, None]:
        assert client.put("/tasks/1", json={**data, "status": status}).status_code == 400
    assert client.get("/tasks/1").json()["status"] is False
