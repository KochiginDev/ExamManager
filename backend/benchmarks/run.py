"""Из папки backend запусти python -m benchmarks.run."""
import csv
import random
from statistics import median
from time import perf_counter

from app.services.comparison import merge, sorts, top


def linear(items, target):
    for value in items:
        if value == target:
            return True
    return False


def binary(items, target):
    left = 0
    right = len(items) - 1
    while left <= right:
        middle = (left + right) // 2
        if items[middle] == target:
            return True
        if items[middle] < target:
            left = middle + 1
        else:
            right = middle - 1
    return False


def measure(function, items, expected, *args):
    times = []
    for _ in range(3):
        data = items.copy()
        start = perf_counter()
        result = function(data, *args)
        times.append((perf_counter() - start) * 1000)
        assert result == expected, function.__name__
    return round(median(times), 6)


def run():
    randomizer = random.Random(42)
    with open("results.csv", "w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["size", "linear", "binary", "prepare", *sorts, "top_merge", "top_bst"])
        for size in [100, 500, 1000, 5000, 10000, 50000]:
            ids = list(range(size))
            randomizer.shuffle(ids)
            # Эталон нужен только для проверки результата, вне замера.
            ordered = list(range(size))
            keys = [(-randomizer.randint(0, 10), i) for i in ids]
            expected = merge(keys)[:10]
            row = [size, measure(linear, ids, False, -1),
                   measure(binary, ordered, False, -1), measure(merge, ids, ordered)]
            for sort in sorts.values():
                row.append(measure(sort, ids, ordered))
            for method in ["MERGE", "BST"]:
                row.append(measure(top, keys, expected, 10, method))
            writer.writerow(row)
            print(row, flush=True)


if __name__ == "__main__":
    run()
