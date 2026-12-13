import re
from typing import Literal
from datetime import datetime

from app.algorithms.sorting import merge_sort


def _get(obj, key, default=None):
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _to_dt(val):
    if val is None or isinstance(val, datetime):
        return val
    if isinstance(val, str):
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    return None


def _build_lps(pattern: str) -> list[int]:
    lps = [0] * len(pattern)
    length = 0
    i = 1
    while i < len(pattern):
        if pattern[i] == pattern[length]:
            length += 1
            lps[i] = length
            i += 1
        elif length > 0:
            length = lps[length - 1]
        else:
            lps[i] = 0
            i += 1
    return lps


# поиск подстроки алгоритмом Кнута — Морриса — Пратта без учёта регистра
def kmp_contains(text: str, pattern: str) -> bool:
    if not pattern or "\x00" in pattern or "\x00" in text:
        return False

    t = text.lower()
    p = pattern.lower()
    if len(p) > len(t):
        return False

    lps = _build_lps(p)
    i = j = 0
    while i < len(t):
        if p[j] == t[i]:
            i += 1
            j += 1
            if j == len(p):
                return True
        elif j > 0:
            j = lps[j - 1]
        else:
            i += 1
    return False


SearchMode = Literal["KMP", "LINEAR", "BINARY"]


def words(text):
    # Дефис, запятая и другие знаки препинания разделяют слова.
    return re.findall(r"[^\W_]+", text.lower())


def word_index(tasks, ordered=True):
    ids = {}
    for task in tasks:
        for word in words(task["name"]):
            ids.setdefault(word, set()).add(task["id"])
    names = [{"name": word} for word in ids]
    if ordered:
        names = merge_sort(names, "NAME")
    return [(item["name"], list(ids[item["name"]])) for item in names]


def search_tasks_by_name(tasks, query, mode="KMP"):
    if not query.strip():
        return []
    if mode == "KMP":
        return [task for task in tasks if kmp_contains(task["name"], query)]

    # В индекс попадают только доступные пользователю задачи.
    index = word_index(tasks, ordered=mode == "BINARY")
    find = binary_search_word if mode == "BINARY" else linear_search_word
    matches = {task["id"] for task in tasks}
    terms = words(query)
    if not terms:
        return []
    for word in terms:
        matches.intersection_update(find(index, word))
    return [task for task in tasks if task["id"] in matches]


# линейный поиск точного слова в индексе (слово, список ID задач)
def linear_search_word(word_index: list[tuple[str, list[int]]], target: str) -> list[int]:
    if not target:
        return []
    q = target.strip().lower()
    for word, ids in word_index:
        if word.lower() == q:
            return list(ids)
    return []


# бинарный поиск точного слова в отсортированном индексе
def binary_search_word(word_index: list[tuple[str, list[int]]], target: str) -> list[int]:
    if not target or not word_index:
        return []
    q = target.strip().lower()
    left, right = 0, len(word_index) - 1
    while left <= right:
        mid = (left + right) // 2
        w = word_index[mid][0].lower()
        if w == q:
            return list(word_index[mid][1])
        if w < q:
            left = mid + 1
        else:
            right = mid - 1
    return []


# совместная фильтрация задач: теги по OR, остальные поля по AND
def filter_tasks(
    tasks,
    status=None,
    priority=None,
    deadline_from=None,
    deadline_to=None,
    tag_ids=None,
) -> list:
    dt_from = _to_dt(deadline_from)
    dt_to = _to_dt(deadline_to)
    tags_set = set(tag_ids) if tag_ids else set()

    res = []
    for task in tasks:
        if status is not None and _get(task, "status") != status:
            continue
        if priority is not None and _get(task, "priority") != priority:
            continue

        # если задана граница дедлайна, задачи без дедлайна отсекаем
        if dt_from is not None or dt_to is not None:
            dl = _to_dt(_get(task, "deadline"))
            if dl is None:
                continue
            if dt_from is not None and dl < dt_from:
                continue
            if dt_to is not None and dl > dt_to:
                continue

        if tags_set:
            raw_tags = _get(task, "tags") or []
            task_tags = {t if isinstance(t, int) else _get(t, "id") for t in raw_tags}
            if not (task_tags & tags_set):
                continue

        res.append(task)
    return res
