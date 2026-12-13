import csv
import json
import re
from datetime import datetime
from io import StringIO
from pathlib import Path

from lxml import etree

FIELDS = ["name", "description", "priority", "deadline", "estimatedDurationMinutes"]
LINKS = {"taskKey", "dependencyKeys"}
SCHEMA = Path(__file__).parents[1] / "import" / "tasks.xsd"


def read_rows(text, extension, fields):
    if extension == ".json":
        rows = json.loads(text)
        if not isinstance(rows, list):
            raise ValueError("JSON должен содержать массив задач")
        for index, row in enumerate(rows):
            yield f"JSON[{index}]", row
        return

    reader = csv.reader(StringIO(text, newline=""), strict=True)
    header = next(reader, [])
    if len(set(header)) != len(header) or set(header) not in (set(fields), set(fields) | LINKS):
        raise ValueError("CSV: проверьте заголовки колонок")
    while True:
        place = f"CSV, строка {reader.line_num + 1}"
        values = next(reader, None)
        if values is None:
            break
        if len(values) != len(header):
            raise ValueError(f"{place}: неверное число колонок")
        row = dict(zip(header, values))
        for key in ["priority", "estimatedDurationMinutes", "ownerUserId"]:
            if key not in row:
                continue
            if key == "estimatedDurationMinutes" and row[key] == "":
                row[key] = None
            elif re.fullmatch(r"-?[0-9]+", row[key]):
                row[key] = int(row[key])
            else:
                raise ValueError(f"{place}: {key} должно быть целым числом")
        if not row["deadline"]:
            row["deadline"] = None
        if row.get("dependencyKeys"):
            row["dependencyKeys"] = row["dependencyKeys"].split(";")
        else:
            row["dependencyKeys"] = []
        yield place, row


def check_fields(row, fields, place, schema):
    if not isinstance(row, dict):
        raise ValueError(f"{place}: ожидалась задача")
    for field in fields:
        if field not in row:
            raise ValueError(f"{place}: нет поля {field}")
    if set(row) - set(fields) - LINKS:
        raise ValueError(f"{place}: лишние поля")
    if row["description"] is None:
        row["description"] = ""
    if not isinstance(row["name"], str) or not isinstance(row["description"], str):
        raise ValueError(f"{place}: name и description должны быть строками")
    row["name"] = row["name"].strip()
    if row["deadline"] is not None:
        date = row["deadline"]
        try:
            valid = isinstance(date, str) and datetime.fromisoformat(date).tzinfo is not None
        except ValueError:
            valid = False
        if not valid:
            raise ValueError(f"{place}: deadline должен включать часовой пояс")

    # Оба формата проверяем по одним правилам. XML существует только в памяти.
    tag = "adminTask" if "ownerUserId" in fields else "task"
    task = etree.Element(tag)
    for field in fields:
        value = row[field]
        if value is None and field in ("deadline", "estimatedDurationMinutes"):
            continue
        if field in ("priority", "estimatedDurationMinutes", "ownerUserId") and type(value) is not int:
            raise ValueError(f"{place}: {field} должно быть целым числом")
        try:
            etree.SubElement(task, field).text = str(value)
        except ValueError:
            raise ValueError(f"{place}: {field} содержит недопустимые символы")
    if schema.validate(task):
        return []
    return [f"{place}: {error.path.split('/')[-1]} — недопустимое значение"
            for error in schema.error_log]


def check_links(rows):
    # Сначала собираем все ключи. Зависимость может быть ниже в файле.
    keys = {}
    for row in rows:
        key = row.get("taskKey")
        if key is None:
            key = ""
        if not isinstance(key, str):
            raise ValueError(f"{row['place']}: неверный taskKey")
        key = key.strip()
        if key and (not re.fullmatch(r"[a-zA-Z0-9._-]+", key) or key in keys):
            raise ValueError(f"{row['place']}: неверный или повторный taskKey")
        row["taskKey"] = key
        if key:
            keys[key] = row

    for row in rows:
        links = row.get("dependencyKeys")
        if links is None:
            links = []
        if not isinstance(links, list) or (links and not row["taskKey"]):
            raise ValueError(f"{row['place']}: проверьте taskKey и dependencyKeys")
        seen = set()
        for key in links:
            if not isinstance(key, str) or key.strip() not in keys or key.strip() in seen:
                raise ValueError(f"{row['place']}: неизвестная или повторная зависимость")
            seen.add(key.strip())
        row["dependencyKeys"] = seen

    # Обход в глубину со стеком, чтобы длинная цепочка не переполнила память вызовов.
    done = set()
    path = set()
    for start in keys:
        stack = [(start, False)]
        while stack:
            key, leaving = stack.pop()
            if key in done:
                continue
            if leaving:
                path.remove(key)
                done.add(key)
            elif key in path:
                raise ValueError(f"{keys[key]['place']}: цикл зависимостей")
            else:
                path.add(key)
                stack.append((key, True))
                for other in keys[key]["dependencyKeys"]:
                    stack.append((other, False))


def parse_file(content, extension, owner):
    fields = FIELDS.copy()
    if owner is None:
        fields.append("ownerUserId")
    schema = etree.XMLSchema(file=str(SCHEMA))
    rows = []
    errors = []
    for place, row in read_rows(content.decode("utf-8-sig"), extension, fields):
        errors.extend(check_fields(row, fields, place, schema))
        row["place"] = place
        if owner is not None:
            row["ownerUserId"] = owner
        rows.append(row)
    if not rows:
        raise ValueError("В файле нет задач")
    if errors:
        raise ValueError("; ".join(errors))
    check_links(rows)
    return rows


def add_task(db, row):
    owner = row["ownerUserId"]
    task = db.execute("""
        INSERT INTO tasks (created_by, name, description, priority, deadline, estimated_duration_minutes)
        VALUES (%s, %s, %s, %s, %s, %s) RETURNING id
    """, (owner, row["name"], row["description"], row["priority"],
          row["deadline"], row["estimatedDurationMinutes"])).fetchone()
    db.execute("INSERT INTO task_members VALUES (%s, %s, 'owner')", (task["id"], owner))
    return task["id"]


def save_rows(db, rows):
    owners = list({row["ownerUserId"] for row in rows})
    users = db.execute("SELECT id FROM users WHERE id = ANY(%s) FOR KEY SHARE", (owners,))
    found = {user["id"] for user in users}
    for row in rows:
        if row["ownerUserId"] not in found:
            raise ValueError(f"{row['place']}: ownerUserId — пользователь не найден")

    ids = {}
    for row in rows:
        row["id"] = add_task(db, row)
        ids[row["taskKey"]] = row["id"]
    for row in rows:
        for key in row["dependencyKeys"]:
            db.execute("INSERT INTO task_dependencies VALUES (%s, %s)", (row["id"], ids[key]))
