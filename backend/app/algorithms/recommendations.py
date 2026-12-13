from datetime import datetime
from app.algorithms.graph import TaskDependencyCycleError


def _get(obj, key, default=None):
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _to_dt(val):
    if val is None or isinstance(val, datetime):
        return val
    if isinstance(val, str):
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    return None


# ключ приоритета выбора следующей готовой задачи по правилам OpenAPI:
# приоритет убыв., дедлайн возр. (без дедлайна в конце), длительность возр. (без оценки в конце), ID возр.
def _rec_key(task):
    priority = _get(task, "priority", 0)
    dl = _to_dt(_get(task, "deadline"))
    dur = _get(task, "estimatedDurationMinutes")
    if dur is None:
        dur = _get(task, "estimated_duration_minutes")
    tid = _get(task, "id") or 0
    return (-priority, dl is None, dl or datetime.max, dur is None, dur or 0, tid)


# строит рекомендованный порядок выполнения незавершённых задач
def get_recommended_tasks(
    tasks: list,
    edges: list[tuple[int, int]] | None = None,
    selected_ids: list[int] | None = None,
) -> list:
    if not tasks:
        return []
    if selected_ids is not None and len(selected_ids) == 0:
        return []

    by_id = {}
    for t in tasks:
        tid = _get(t, "id")
        if tid is not None and tid not in by_id:
            by_id[tid] = t

    if selected_ids is not None:
        target_ids = {tid for tid in selected_ids if tid in by_id}
    else:
        target_ids = set(by_id.keys())

    if not target_ids:
        return []

    # собираем зависимости: из аргумента edges или из поля dependencies самих задач
    deps_map = {tid: set() for tid in target_ids}
    if edges is not None:
        for task_id, dep_id in edges:
            if task_id in deps_map:
                deps_map[task_id].add(dep_id)
    else:
        for tid in target_ids:
            raw_deps = _get(by_id[tid], "dependencies") or []
            for d in raw_deps:
                dep_id = d if isinstance(d, int) else _get(d, "id")
                if dep_id is not None:
                    deps_map[tid].add(dep_id)

    # учитываем только незавершённые задачи из выбранного набора
    active_ids = {tid for tid in target_ids if _get(by_id[tid], "status") not in ("completed", True)}
    if not active_ids:
        return []

    # определяем статус каждой зависимости (выполнена или нет)
    dep_status = {}
    for tid, t in by_id.items():
        dep_status[tid] = _get(t, "status")
    for tid in target_ids:
        for d in _get(by_id[tid], "dependencies") or []:
            if not isinstance(d, int):
                did = _get(d, "id")
                st = _get(d, "status")
                if did is not None and st is not None:
                    dep_status[did] = st

    # если задача зависит от невыполненной задачи вне active_ids, она и её потомки исключаются
    blocked = set()
    for tid in active_ids:
        for dep_id in deps_map.get(tid, set()):
            if dep_id not in active_ids and dep_status.get(dep_id) not in ("completed", True):
                blocked.add(tid)
                break

    adj = {tid: [] for tid in active_ids}
    for tid in active_ids:
        for dep_id in deps_map.get(tid, set()):
            if dep_id in active_ids:
                adj[dep_id].append(tid)

    # распространяем блокировку на все зависящие задачи
    stack = list(blocked)
    while stack:
        curr = stack.pop()
        for nxt in adj.get(curr, []):
            if nxt not in blocked:
                blocked.add(nxt)
                stack.append(nxt)

    valid_ids = active_ids - blocked
    if not valid_ids:
        return []

    # топологическая сортировка с выбором наилучшей доступной задачи на каждом шаге
    in_degree = {tid: 0 for tid in valid_ids}
    valid_adj = {tid: [] for tid in valid_ids}
    for tid in valid_ids:
        for dep_id in deps_map.get(tid, set()):
            if dep_id in valid_ids:
                valid_adj[dep_id].append(tid)
                in_degree[tid] += 1

    ready = [tid for tid, deg in in_degree.items() if deg == 0]
    res = []

    while ready:
        # выбираем лучшую готовую задачу без встроенного sort
        best_idx = 0
        best_key = _rec_key(by_id[ready[0]])
        for i in range(1, len(ready)):
            k = _rec_key(by_id[ready[i]])
            if k < best_key:
                best_key = k
                best_idx = i

        curr_id = ready.pop(best_idx)
        res.append(by_id[curr_id])

        for nxt in valid_adj[curr_id]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                ready.append(nxt)

    # если остались необработанные вершины, в графе незавершённых задач есть цикл
    if len(res) != len(valid_ids):
        raise TaskDependencyCycleError("Обнаружен цикл в зависимостях задач")

    return res
