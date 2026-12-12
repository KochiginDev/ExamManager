// Only PRIORITY, DEADLINE and NAME are supported by the server's TaskSortField enum.
export const serverSortFields = new Set(['PRIORITY', 'DEADLINE', 'NAME']);
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
export function sortClientTasks(tasks, field, direction) {
  if (!['CREATED_AT', 'TAGS'].includes(field)) return tasks;
  const value = task => field === 'CREATED_AT' ? (task.createdAt ? Date.parse(task.createdAt) : null) : (task.tags?.length ? task.tags.map(tag => tag.name).sort(collator.compare).join(', ') : null);
  return [...tasks].sort((a,b) => {
    const av = value(a), bv = value(b);
    if (av == null || Number.isNaN(av)) return bv == null || Number.isNaN(bv) ? 0 : 1;
    if (bv == null || Number.isNaN(bv)) return -1;
    const diff = field === 'CREATED_AT' ? av - bv : collator.compare(av,bv);
    return direction === 'DESC' ? -diff : diff;
  });
}
