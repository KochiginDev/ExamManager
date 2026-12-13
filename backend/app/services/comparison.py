"""Сравнение в админке. На входе числа или пары (ключ, id)."""


def insertion(items):
    for i in range(1, len(items)):
        value = items[i]
        j = i
        while j > 0 and items[j - 1] > value:
            items[j] = items[j - 1]
            j -= 1
        items[j] = value
    return items


def quick(items):
    if len(items) < 2:
        return items
    pivot = items[len(items) // 2]
    less, equal, more = [], [], []
    for value in items:
        if value < pivot:
            less.append(value)
        elif value > pivot:
            more.append(value)
        else:
            equal.append(value)
    return quick(less) + equal + quick(more)


def merge(items):
    if len(items) < 2:
        return items
    middle = len(items) // 2
    left = merge(items[:middle])
    right = merge(items[middle:])
    result = []
    i = j = 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            result.append(left[i])
            i += 1
        else:
            result.append(right[j])
            j += 1
    return result + left[i:] + right[j:]


sorts = {"MERGE": merge, "QUICK": quick, "INSERTION": insertion}


# В ключ входит id, поэтому даже задачи с одинаковым приоритетом различаются.
class Node:
    def __init__(self, value):
        self.value = value
        self.left = None
        self.right = None
        self.height = 1

    def update(self):
        self.height = 1 + max(height(self.left), height(self.right))


def height(node):
    if node is None:
        return 0
    return node.height


def turn_right(root):
    child = root.left
    root.left = child.right
    child.right = root
    root.update()
    child.update()
    return child


def turn_left(root):
    child = root.right
    root.right = child.left
    child.left = root
    root.update()
    child.update()
    return child


def add(root, value):
    if root is None:
        return Node(value)
    if value < root.value:
        root.left = add(root.left, value)
    else:
        root.right = add(root.right, value)
    root.update()

    # Поворачиваем ветки, если одна стала выше другой на два уровня.
    balance = height(root.left) - height(root.right)
    if balance > 1:
        if value > root.left.value:
            root.left = turn_left(root.left)
        return turn_right(root)
    if balance < -1:
        if value < root.right.value:
            root.right = turn_right(root.right)
        return turn_left(root)
    return root


def first(root, n, result):
    if root is None or len(result) >= n:
        return
    first(root.left, n, result)
    if len(result) < n:
        result.append(root.value)
        first(root.right, n, result)


def top(items, n, algorithm):
    if algorithm != "BST":
        return sorts[algorithm](items)[:n]
    root = None
    for value in items:
        root = add(root, value)
    result = []
    first(root, n, result)
    return result
