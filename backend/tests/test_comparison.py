import pytest

from app.services.comparison import sorts, top
from benchmarks.run import linear, binary


@pytest.mark.parametrize("data", [[], [3], [3, 1, 3, 2], list(range(100, 0, -1))])
def test_order(data):
    expected = sorted(data)  # Эталон используется только в тесте.
    for sort in sorts.values():
        assert sort(data.copy()) == expected
    for target in [-1, 1, 3, 8]:
        assert linear(data, target) == binary(expected, target)
    for n in (1, 5, 200):
        for method in ["BST", "INSERTION", "QUICK", "MERGE"]:
            assert top(data.copy(), n, method) == expected[:n]
