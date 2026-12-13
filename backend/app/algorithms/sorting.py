from datetime import datetime


def _get(obj, key, default=None):
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _to_dt(val):
    if val is None or isinstance(val, datetime):
        return val
    if isinstance(val, str):
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    return None


# сравнение двух задач по выбранному полю и направлению
def _is_before(a, b, sort_by: str, direction: str) -> bool:
    field = sort_by.upper()
    desc = direction.upper() == "DESC"

    if field == "PRIORITY":
        va, vb = _get(a, "priority", 0), _get(b, "priority", 0)
        if va != vb:
            return va > vb if desc else va < vb

    elif field == "NAME":
        va = (_get(a, "name") or "").lower()
        vb = (_get(b, "name") or "").lower()
        if va != vb:
            return va > vb if desc else va < vb

    elif field == "DEADLINE":
        da = _to_dt(_get(a, "deadline"))
        db = _to_dt(_get(b, "deadline"))
        # задачи без дедлайна всегда идут в конец
        if da is None and db is not None:
            return False
        if da is not None and db is None:
            return True
        if da is not None and db is not None and da != db:
            return da > db if desc else da < db

    # при равенстве основного поля сортируем по возрастанию ID
    return (_get(a, "id") or 0) < (_get(b, "id") or 0)


# сортировка вставками
def insertion_sort(tasks: list, sort_by: str = "PRIORITY", direction: str = "ASC") -> list:
    arr = list(tasks)
    # При сравнении приоритетов один раз вычисляем ключи для всех задач.
    if sort_by.upper() == "PRIORITY":
        sign = -1 if direction.upper() == "DESC" else 1
        pairs = [(sign * _get(t, "priority", 0), _get(t, "id", 0), i) for i, t in enumerate(arr)]
        for i in range(1, len(pairs)):
            cur = pairs[i]
            j = i
            while j > 0 and cur < pairs[j - 1]:
                pairs[j] = pairs[j - 1]
                j -= 1
            pairs[j] = cur
        return [arr[i] for _, _, i in pairs]

    for i in range(1, len(arr)):
        cur = arr[i]
        j = i - 1
        while j >= 0 and _is_before(cur, arr[j], sort_by, direction):
            arr[j + 1] = arr[j]
            j -= 1
        arr[j + 1] = cur
    return arr


def _merge(left: list, right: list, sort_by: str, direction: str) -> list:
    res = []
    i = j = 0
    while i < len(left) and j < len(right):
        if _is_before(left[i], right[j], sort_by, direction):
            res.append(left[i])
            i += 1
        else:
            res.append(right[j])
            j += 1
    res.extend(left[i:])
    res.extend(right[j:])
    return res


# сортировка слиянием
def merge_sort(tasks: list, sort_by: str = "PRIORITY", direction: str = "ASC") -> list:
    arr = list(tasks)
    if len(arr) <= 1:
        return arr
    mid = len(arr) // 2
    left = merge_sort(arr[:mid], sort_by, direction)
    right = merge_sort(arr[mid:], sort_by, direction)
    return _merge(left, right, sort_by, direction)


# быстрая сортировка
def quick_sort(tasks: list, sort_by: str = "PRIORITY", direction: str = "ASC", depth=0) -> list:
    arr = list(tasks)
    if len(arr) <= 1:
        return arr

    # При неудачном выборе опорных элементов не переполняем стек.
    if depth >= 64:
        return merge_sort(arr, sort_by, direction)
    pivot = arr[len(arr) // 2]
    less, equal, greater = [], [], []
    for item in arr:
        if _is_before(item, pivot, sort_by, direction):
            less.append(item)
        elif _is_before(pivot, item, sort_by, direction):
            greater.append(item)
        else:
            equal.append(item)

    return (
        quick_sort(less, sort_by, direction, depth + 1)
        + equal
        + quick_sort(greater, sort_by, direction, depth + 1)
    )


# выбор алгоритма сортировки по имени из настроек или параметров запроса
def sort_tasks(
    tasks: list,
    sort_by: str = "PRIORITY",
    direction: str = "ASC",
    algorithm: str = "MERGE",
) -> list:
    algo = (algorithm or "MERGE").upper()
    if algo == "INSERTION":
        return insertion_sort(tasks, sort_by, direction)
    if algo == "QUICK":
        return quick_sort(tasks, sort_by, direction)
    return merge_sort(tasks, sort_by, direction)


# сравнение задач для Top N: приоритет убыв., дедлайн возр. (None в конце), ID возр.
def _is_higher_top_n(a, b) -> bool:
    pa, pb = _get(a, "priority", 0), _get(b, "priority", 0)
    if pa != pb:
        return pa > pb

    da = _to_dt(_get(a, "deadline"))
    db = _to_dt(_get(b, "deadline"))
    if da is None and db is not None:
        return False
    if da is not None and db is None:
        return True
    if da is not None and db is not None and da != db:
        return da < db

    return (_get(a, "id") or 0) < (_get(b, "id") or 0)


def _merge_top_n(left: list, right: list) -> list:
    res = []
    i = j = 0
    while i < len(left) and j < len(right):
        if _is_higher_top_n(left[i], right[j]):
            res.append(left[i])
            i += 1
        else:
            res.append(right[j])
            j += 1
    res.extend(left[i:])
    res.extend(right[j:])
    return res


def _sort_for_top_n(tasks: list, algorithm: str, depth=0) -> list:
    arr = list(tasks)
    algo = (algorithm or "MERGE").upper()

    if algo == "INSERTION":
        for i in range(1, len(arr)):
            cur = arr[i]
            j = i - 1
            while j >= 0 and _is_higher_top_n(cur, arr[j]):
                arr[j + 1] = arr[j]
                j -= 1
            arr[j + 1] = cur
        return arr

    if algo == "QUICK" and depth < 64:
        if len(arr) <= 1:
            return arr
        pivot = arr[len(arr) // 2]
        less, equal, greater = [], [], []
        for item in arr:
            if _is_higher_top_n(item, pivot):
                less.append(item)
            elif _is_higher_top_n(pivot, item):
                greater.append(item)
            else:
                equal.append(item)
        return _sort_for_top_n(less, "QUICK", depth + 1) + equal + _sort_for_top_n(greater, "QUICK", depth + 1)

    if len(arr) <= 1:
        return arr
    mid = len(arr) // 2
    return _merge_top_n(_sort_for_top_n(arr[:mid], "MERGE"), _sort_for_top_n(arr[mid:], "MERGE"))


# получение первых N задач через полную сортировку
def get_top_n_sorted(tasks: list, n: int, algorithm: str = "MERGE") -> list:
    if n <= 0 or not tasks:
        return []
    ordered = _sort_for_top_n(tasks, algorithm)
    return ordered[:n]
