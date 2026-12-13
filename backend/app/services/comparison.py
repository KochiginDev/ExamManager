from app.algorithms.bst import get_top_n_bst
from app.algorithms.sorting import get_top_n_sorted


def top(tasks, n, algorithm):
    if algorithm == "BST":
        return get_top_n_bst(tasks, n)
    return get_top_n_sorted(tasks, n, algorithm)
