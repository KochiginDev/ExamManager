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
    done = {"name": "Готово", "priority": 1, "status": True}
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


@pytest.mark.parametrize("method", ["LINEAR", "BINARY"])
def test_word_search(client, method):
    create(client, "Мат, мат! Логика", 1)
    create(client, "Матрица", 8)
    create(client, "Шах и мат", 5)
    path = "/tasks/search?searchAlgorithm=" + method
    assert ids(client, path + "&name=МАТ") == [1, 3]
    assert ids(client, path + "&name=логика мат") == [1]
    assert ids(client, path + "&name=трица") == []
    assert ids(client, "/tasks/search?name=мат") == [1, 2, 3]
    client.cookies.set("JSESSIONID", "other")
    assert ids(client, path + "&name=мат") == []
    client.cookies.set("JSESSIONID", "teacher")
    response = client.get("/admin/tasks", params={"query": "мат", "searchAlgorithm": method,
                                                  "sortBy": "PRIORITY", "direction": "DESC"})
    assert [task["id"] for task in response.json()["result"]] == [3, 1]


@pytest.mark.parametrize("base", ["/tasks", "/admin/tasks"])
def test_reopen(admin, base):
    create(admin, "Теория", 3)
    create(admin, "Практика", 8)
    link = "/tasks/2/dependencies/1"
    assert admin.post(link).status_code == 204
    for i in [1, 2]:
        data = {"name": str(i), "priority": 5, "status": True}
        assert admin.put(f"{base}/{i}", json=data).status_code == 204
    data = {"name": "Изменение", "priority": 5, "status": False}
    response = admin.put(base + "/1", json=data)
    assert response.status_code == 409
    assert response.json()["error"] == "TASK_REOPEN_BLOCKED"
    assert admin.get(base + "/1").json()["name"] == "1"
    assert admin.get(base + "/2").json()["dependencies"][0]["status"] is True
    assert admin.put(base + "/2", json=data).status_code == 204
    assert admin.put(base + "/1", json=data).status_code == 204


def test_new_dependency_after_completion(client):
    create(client, "Теория", 3)
    create(client, "Практика", 7)
    data = {"name": "Готово", "priority": 5, "status": True}
    assert client.put("/tasks/2", json=data).status_code == 204
    assert client.post("/tasks/2/dependencies/1").status_code == 409
    assert client.get("/tasks/2").json()["dependencies"] == []
    assert client.put("/tasks/1", json=data).status_code == 204
    assert client.post("/tasks/2/dependencies/1").status_code == 204


def test_dates_and_filters(client):
    start = "2026-12-20T12:00:00Z"
    end = "2026-12-22T12:00:00Z"
    create(client, "А", 4, deadline=start)
    create(client, "Б", 4, deadline="2026-12-23T12:00:00Z")
    create(client, "В", 3, deadline=start)
    create(client, "Г", 4, deadline=start)
    data = {"name": "Г", "priority": 4, "deadline": start, "status": True}
    assert client.put("/tasks/4", json=data).status_code == 204
    url = f"/tasks?priority=4&deadlineFrom={start}&deadlineTo={end}"
    assert ids(client, url + "&status=false") == [1]
    assert ids(client, url + "&status=true") == [4]
    assert ids(client, f"/tasks?deadlineFrom={start}&deadlineTo={start}") == [1, 3, 4]


@pytest.mark.parametrize("path", ["/tasks", "/admin/tasks"])
def test_bad_filters(admin, path):
    dates = {"deadlineFrom": "2026-12-24T00:00:00Z", "deadlineTo": "2026-12-10T00:00:00Z"}
    assert admin.get(path, params=dates).status_code == 400
    assert admin.get(path + "?status=invalid").status_code == 400


@pytest.mark.parametrize("method", ["MERGE", "INSERTION", "QUICK"])
def test_all_sort_fields(client, db, method):
    db.execute("UPDATE algorithm_settings SET sort_algorithm=%s", (method,))
    create(client, "Б", 2, deadline="2026-12-20T12:00:00Z")
    create(client, "А", 10, deadline="2026-12-23T12:00:00Z")
    create(client, "В", 1, deadline="2026-12-22T12:00:00Z")
    for field, expected in [("NAME", [2, 1, 3]), ("PRIORITY", [3, 1, 2]), ("DEADLINE", [1, 3, 2])]:
        path = "/tasks?sortBy=" + field
        assert ids(client, path) == expected
        assert ids(client, path + "&direction=DESC") == expected[::-1]
