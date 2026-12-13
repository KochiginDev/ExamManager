import pytest


def create(client, name, priority, **fields):
    data = {"name": name, "priority": priority, **fields}
    response = client.post("/tasks", json=data)
    assert response.status_code == 201
    return response.json()["id"]


def ids(client, url):
    response = client.get(url)
    assert response.status_code == 200
    return [task["id"] for task in response.json()]


def test_search(client):
    first = create(client, "Подготовить отчёт", 4)
    create(client, "Пределы", 8)
    assert ids(client, "/tasks/search?name=ЧЁТ") == [first]
    assert ids(client, "/tasks/search?name=пусто") == []
    for value in ["", "  ", "x" * 256, "\x00"]:
        assert client.get("/tasks/search", params={"name": value}).status_code == 400
    client.cookies.set("JSESSIONID", "other")
    assert ids(client, "/tasks/search?name=ЧЁТ") == []


@pytest.mark.parametrize("method", ["MERGE", "QUICK", "INSERTION", "BST"])
def test_settings_and_top(client, db, method):
    db.execute("UPDATE algorithm_settings SET top_n_algorithm=%s, sort_algorithm=%s",
               (method, method if method != "BST" else "MERGE"))
    create(client, "А", 4)
    create(client, "Б", 8)
    create(client, "В", 8, deadline="2026-12-20T12:00:00Z")
    assert ids(client, "/tasks/top-priority?n=2") == [3, 2]
    assert ids(client, "/tasks/top-priority?n=50") == [3, 2, 1]
    assert ids(client, "/tasks?sortBy=PRIORITY&direction=DESC") == [2, 3, 1]
    assert ids(client, "/tasks?sortBy=DEADLINE&direction=DESC") == [3, 1, 2]
    assert client.get("/tasks/top-priority?n=0").status_code == 400
    client.cookies.set("JSESSIONID", "other")
    assert ids(client, "/tasks/top-priority") == []


def test_plan(client):
    create(client, "Первая", 1)
    create(client, "Вторая", 7)
    create(client, "Третья", 10)
    path = "/tasks/recommended"
    assert client.post("/tasks/2/dependencies/1").status_code == 204
    assert client.post("/tasks/3/dependencies/2").status_code == 204
    assert ids(client, path) == [1, 2, 3]
    assert ids(client, path + "?taskIds=2,3") == []
    assert ids(client, path + "?taskIds=") == []
    assert ids(client, path + "?taskIds=1,2&taskIds=2,777") == [1, 2]
    assert client.post("/tasks/1/dependencies/1").status_code == 400
    assert client.post("/tasks/2/dependencies/1").status_code == 409
    cycle = client.post("/tasks/1/dependencies/3")
    assert cycle.status_code == 409 and cycle.json()["error"] == "TASK_DEPENDENCY_CYCLE"
    done = {"name": "Готово", "priority": 1, "status": "completed"}
    assert client.put("/tasks/2", json=done).status_code == 409
    assert client.put("/tasks/1", json=done).status_code == 204
    assert ids(client, path + "?taskIds=2,3") == [2, 3]
    for _ in range(2):
        assert client.delete("/tasks/3/dependencies/2").status_code == 204
    assert ids(client, path) == [3, 2]


def test_permissions(client):
    create(client, "Теория", 3)
    create(client, "Практика", 10)
    link = "/tasks/2/dependencies/1"
    client.post("/tasks/2/members", json={"userId": 3, "role": "viewer"})
    client.cookies.set("JSESSIONID", "other")
    assert client.post(link).status_code == 403
    assert client.delete(link).status_code == 403
    client.cookies.set("JSESSIONID", "student")
    client.patch("/tasks/2/members/3", json={"role": "editor"})
    client.cookies.set("JSESSIONID", "other")
    assert client.post(link).status_code == 403
    client.cookies.set("JSESSIONID", "teacher")
    assert client.post(link).status_code == 204
    client.cookies.set("JSESSIONID", "other")
    assert ids(client, "/tasks/recommended") == []
    assert client.delete(link).status_code == 204
    assert ids(client, "/tasks/recommended") == [2]
