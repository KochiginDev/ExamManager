import pytest

from app.algorithms.graph import can_add_dependency, has_cycle
from app.algorithms.recommendations import get_recommended_tasks
from app.algorithms.searching import linear_search_word, binary_search_word
from app.algorithms.sorting import sort_tasks
from app.services.comparison import top
from benchmarks.run import word_index


@pytest.mark.parametrize("data", [[], [3], [3, 1, 3, 2], list(range(100, 0, -1))])
def test_order(data):
    tasks = [{"id": i, "priority": value} for i, value in enumerate(data)]
    expected = sorted(tasks, key=lambda t: (-t["priority"], t["id"]))
    for method in ["MERGE", "INSERTION", "QUICK"]:
        assert sort_tasks(tasks, "PRIORITY", "DESC", method) == expected
    for n in (1, 5, 200):
        for method in ["BST", "INSERTION", "QUICK", "MERGE"]:
            assert top(tasks, n, method) == expected[:n]


def test_index():
    index = word_index([{"id": 1, "name": "План экзамена"}, {"id": 2, "name": "план"}])
    for find in [linear_search_word, binary_search_word]:
        assert set(find(index, "ПЛАН")) == {1, 2}
        assert find(index, "экзамена") == [1]
        assert find(index, "нет") == []


def test_long_chain():
    edges = [(i + 1, i) for i in range(50000)]
    assert not has_cycle(edges)
    assert not can_add_dependency(edges, 1, 0)
    assert not can_add_dependency(edges, 0, 50000)
    assert not get_recommended_tasks([{"id": 1, "status": True}])


def test_quick_deep_split():
    tasks = []
    for i in reversed(range(1100)):
        tasks.insert((len(tasks) + 1) // 2, {"id": i, "priority": 1})
    assert sort_tasks(tasks, algorithm="QUICK") == sort_tasks(tasks)
    assert top(tasks, 10, "QUICK") == top(tasks, 10, "BST")
