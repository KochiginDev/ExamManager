def statistics(db, user_id=None):
    counts = {"total": 0, "planned": 0, "started": 0, "completed": 0}
    priorities = {str(i): 0 for i in range(11)}
    sql = "SELECT status, priority, count(*) AS amount FROM tasks"
    args = ()
    if user_id is not None:
        sql += " WHERE id IN (SELECT task_id FROM task_members WHERE user_id = %s)"
        args = (user_id,)
    sql += " GROUP BY status, priority"
    for row in db.execute(sql, args):
        counts["total"] += row["amount"]
        counts[row["status"]] += row["amount"]
        priorities[str(row["priority"])] += row["amount"]
    counts["priorityDistribution"] = priorities
    return counts
