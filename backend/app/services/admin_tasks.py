from fastapi import HTTPException


def load_tasks(db, task_id=None, user_id=None):
    sql = """
        SELECT id, name, description, priority, status, deadline,
               estimated_duration_minutes AS "estimatedDurationMinutes", created_at AS "createdAt"
        FROM tasks
    """
    if task_id is not None:
        rows = db.execute(sql + " WHERE id = %s", (task_id,)).fetchall()
    elif user_id is not None:
        # Только задачи, где пользователь участник с любой ролью.
        rows = db.execute(sql + " WHERE id IN (SELECT task_id FROM task_members WHERE user_id = %s) ORDER BY id",
                          (user_id,)).fetchall()
    else:
        rows = db.execute(sql + " ORDER BY id").fetchall()
    tasks = {}
    for task in rows:
        task["members"] = []
        task["tags"] = []
        task["dependencies"] = []
        tasks[task["id"]] = task
    if not tasks:
        return []

    # Три запроса для всего списка вместо трёх запросов на каждую задачу.
    ids = list(tasks)
    members = db.execute("""
        SELECT m.task_id, u.id AS "userId", u.username, m.role
        FROM task_members m JOIN users u ON u.id = m.user_id WHERE m.task_id = ANY(%s)
    """, (ids,))
    for member in members:
        tasks[member.pop("task_id")]["members"].append(member)
    tags = db.execute("""
        SELECT tt.task_id, t.id, t.name, t.owner_user_id AS "ownerUserId"
        FROM task_tags tt JOIN tags t ON tt.tag_id = t.id WHERE tt.task_id = ANY(%s)
    """, (ids,))
    for tag in tags:
        tasks[tag.pop("task_id")]["tags"].append(tag)
    links = db.execute("""
        SELECT d.task_id, t.id, t.name, t.status
        FROM task_dependencies d JOIN tasks t ON t.id = d.dependency_task_id
        WHERE d.task_id = ANY(%s)
    """, (ids,))
    for link in links:
        tasks[link.pop("task_id")]["dependencies"].append(link)
    return rows


def task_details(db, task_id):
    tasks = load_tasks(db, task_id)
    if not tasks:
        raise HTTPException(404, "Задача не найдена")
    return tasks[0]


def summary(task, current_id):
    members = task.pop("members")
    task.pop("description")
    task["memberCount"] = len(members)
    task["currentUserRole"] = None
    task["owner"] = None
    for member in members:
        if member["role"] == "owner":
            task["owner"] = {"id": member["userId"], "username": member["username"]}
        if member["userId"] == current_id:
            task["currentUserRole"] = member["role"]
    return task


def remove_task(db, task_id):
    # Для цепочки A → B → C перед удалением B добавляем A → C.
    db.execute("SELECT id FROM tasks WHERE id = %s FOR UPDATE", (task_id,))
    db.execute("""
        INSERT INTO task_dependencies (task_id, dependency_task_id)
        SELECT child.task_id, parent.dependency_task_id
        FROM task_dependencies child JOIN task_dependencies parent
          ON child.dependency_task_id = parent.task_id
        WHERE parent.task_id = %s ON CONFLICT DO NOTHING
    """, (task_id,))
    db.execute("DELETE FROM tasks WHERE id = %s", (task_id,))


def contains(text, pattern):
    """Поиск КМП. После несовпадения не начинаем просмотр текста заново."""
    if not pattern:
        return True
    prefix = [0] * len(pattern)
    j = 0
    for i in range(1, len(pattern)):
        while j and pattern[i] != pattern[j]:
            j = prefix[j - 1]
        if pattern[i] == pattern[j]:
            j += 1
        prefix[i] = j
    j = 0
    for char in text:
        while j and char != pattern[j]:
            j = prefix[j - 1]
        if char == pattern[j]:
            j += 1
        if j == len(pattern):
            return True
    return False
