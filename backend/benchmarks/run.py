"""Из папки backend запусти python -m benchmarks.run."""
import csv
import random
from statistics import median
from time import perf_counter

from app.algorithms.searching import linear_search_word, binary_search_word
from app.algorithms.sorting import sort_tasks
from app.services.comparison import top


def word_index(tasks):
    words = {}
    for task in tasks:
        for word in task["name"].lower().split():
            words.setdefault(word, set()).add(task["id"])
    names = [{"name": word} for word in words]
    ordered = sort_tasks(names, "NAME")
    return [(item["name"], list(words[item["name"]])) for item in ordered]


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
    methods = ["MERGE", "QUICK", "INSERTION"]
    with open("results.csv", "w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["size", "linear", "binary", "prepare", *methods, "top_merge", "top_bst"])
        for size in [100, 500, 1000, 5000, 10000, 50000]:
            tasks = [{"id": i, "name": f"Тема{i}", "priority": randomizer.randint(0, 10)}
                     for i in range(1, size + 1)]
            randomizer.shuffle(tasks)
            index = word_index(tasks)
            # Эталоны готовим отдельно, вне замеров.
            ordered = sort_tasks(tasks, "PRIORITY", "ASC", "MERGE")
            best = sort_tasks(tasks, "PRIORITY", "DESC", "MERGE")[:10]
            row = [size, measure(linear_search_word, index, [], "нет"),
                   measure(binary_search_word, index, [], "нет"), measure(word_index, tasks, index)]
            for method in methods:
                row.append(measure(sort_tasks, tasks, ordered, "PRIORITY", "ASC", method))
            for method in ["MERGE", "BST"]:
                row.append(measure(top, tasks, best, 10, method))
            writer.writerow(row)
            file.flush()
            print(row, flush=True)


if __name__ == "__main__":
    run()
