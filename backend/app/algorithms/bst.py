from datetime import datetime


def _get(obj, key, default=None):
    return obj.get(key, default) if isinstance(obj, dict) else getattr(obj, key, default)


def _to_dt(val):
    if val is None or isinstance(val, datetime):
        return val
    if isinstance(val, str):
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    return None


# ключ сравнения для Top N: приоритет убыв., дедлайн возр. (без дедлайна в конце), ID возр.
def _task_key(task):
    priority = _get(task, "priority", 0)
    dl = _to_dt(_get(task, "deadline"))
    tid = _get(task, "id") or 0
    return (-priority, dl is None, dl or datetime.max, tid)


class _AVLNode:
    def __init__(self, key, task):
        self.key = key
        self.task = task
        self.left = None
        self.right = None
        self.height = 1


# двоичное дерево поиска (AVL) для выборки первых N приоритетных задач
class TaskAVLTree:
    def __init__(self):
        self.root = None

    def _height(self, node) -> int:
        return node.height if node else 0

    def _balance(self, node) -> int:
        return self._height(node.left) - self._height(node.right) if node else 0

    def _rotate_right(self, y):
        x = y.left
        t2 = x.right
        x.right = y
        y.left = t2
        y.height = 1 + max(self._height(y.left), self._height(y.right))
        x.height = 1 + max(self._height(x.left), self._height(x.right))
        return x

    def _rotate_left(self, x):
        y = x.right
        t2 = y.left
        y.left = x
        x.right = t2
        x.height = 1 + max(self._height(x.left), self._height(x.right))
        y.height = 1 + max(self._height(y.left), self._height(y.right))
        return y

    def _insert_node(self, node, key, task):
        if not node:
            return _AVLNode(key, task)

        if key < node.key:
            node.left = self._insert_node(node.left, key, task)
        else:
            node.right = self._insert_node(node.right, key, task)

        node.height = 1 + max(self._height(node.left), self._height(node.right))
        bal = self._balance(node)

        if bal > 1 and key < node.left.key:
            return self._rotate_right(node)
        if bal < -1 and key >= node.right.key:
            return self._rotate_left(node)
        if bal > 1 and key >= node.left.key:
            node.left = self._rotate_left(node.left)
            return self._rotate_right(node)
        if bal < -1 and key < node.right.key:
            node.right = self._rotate_right(node.right)
            return self._rotate_left(node)

        return node

    # вставка задачи в дерево
    def insert(self, task):
        key = _task_key(task)
        self.root = self._insert_node(self.root, key, task)

    def _collect_in_order(self, node, n: int, res: list):
        if not node or len(res) >= n:
            return
        self._collect_in_order(node.left, n, res)
        if len(res) < n:
            res.append(node.task)
            self._collect_in_order(node.right, n, res)

    # обход дерева для получения первых N задач
    def get_top_n(self, n: int) -> list:
        if n <= 0 or not self.root:
            return []
        res = []
        self._collect_in_order(self.root, n, res)
        return res


# построение дерева по списку задач и выборка первых N
def get_top_n_bst(tasks: list, n: int) -> list:
    if n <= 0 or not tasks:
        return []
    tree = TaskAVLTree()
    for task in tasks:
        tree.insert(task)
    return tree.get_top_n(n)
