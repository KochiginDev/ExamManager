class TaskDependencyCycleError(Exception):
    pass


# строит список смежности (предшественник -> список зависящих задач)
# пара (task_id, dependency_task_id) означает: сначала dependency_task_id, потом task_id
def build_adjacency_list(edges: list[tuple[int, int]]) -> dict[int, list[int]]:
    adj = {}
    seen = set()
    for task_id, dep_id in edges:
        adj.setdefault(dep_id, [])
        adj.setdefault(task_id, [])
        if (task_id, dep_id) not in seen:
            seen.add((task_id, dep_id))
            adj[dep_id].append(task_id)
    return adj


# проверяет через DFS, достижима ли вершина target из start
def has_path_dfs(adj: dict[int, list[int]], start: int, target: int) -> bool:
    if start == target:
        return True
    visited = set()
    stack = [start]

    while stack:
        curr = stack.pop()
        if curr == target:
            return True
        if curr in visited:
            continue
        visited.add(curr)
        for nxt in adj.get(curr, []):
            if nxt not in visited:
                stack.append(nxt)
    return False


# проверяет, можно ли добавить зависимость: task_id будет зависеть от dependency_task_id
def can_add_dependency(edges: list[tuple[int, int]], task_id: int, dependency_task_id: int) -> bool:
    if task_id == dependency_task_id or (task_id, dependency_task_id) in edges:
        return False
    adj = build_adjacency_list(edges)
    # если из task_id уже можно дойти до dependency_task_id, новое ребро замкнёт цикл
    return not has_path_dfs(adj, task_id, dependency_task_id)


# проверяет набор связей на наличие циклов (для импорта CSV/JSON)
def has_cycle(edges: list[tuple[int, int]]) -> bool:
    adj = build_adjacency_list(edges)
    # 0 - не посещена, 1 - в текущем пути обхода, 2 - полностью проверена
    state = {}

    for node in adj:
        if state.get(node, 0) != 0:
            continue
        stack = [(node, 0)]
        state[node] = 1

        while stack:
            curr, idx = stack[-1]
            neighbors = adj.get(curr, [])
            if idx < len(neighbors):
                stack[-1] = (curr, idx + 1)
                nxt = neighbors[idx]
                st = state.get(nxt, 0)
                if st == 1:
                    return True
                if st == 0:
                    state[nxt] = 1
                    stack.append((nxt, 0))
            else:
                state[curr] = 2
                stack.pop()
    return False


# возвращает новые пары (task_id, dependency_task_id) при удалении промежуточной задачи
def get_relinked_edges_on_delete(
    edges: list[tuple[int, int]],
    deleted_task_id: int,
) -> list[tuple[int, int]]:
    parents = []   # задачи, от которых зависела deleted_task_id
    children = []  # задачи, которые зависели от deleted_task_id
    existing = set(edges)

    for task_id, dep_id in edges:
        if task_id == deleted_task_id and dep_id != deleted_task_id:
            parents.append(dep_id)
        elif dep_id == deleted_task_id and task_id != deleted_task_id:
            children.append(task_id)

    new_edges = []
    seen = set()
    for child in children:
        for parent in parents:
            pair = (child, parent)
            if child != parent and pair not in existing and pair not in seen:
                seen.add(pair)
                new_edges.append(pair)
    return new_edges
