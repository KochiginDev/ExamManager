

/** Адреса страниц личного рабочего пространства. */
export const workspacePaths = {
  today: '/today',
  calendar: '/calendar',
  exams: '/exams',
  tasks: '/tasks',
  plan: '/recommended',
  top: '/top-priority',
  stats: '/statistics',
  tags: '/tags',
};

/** Адреса административных страниц. */
export const adminPaths = {admin:'/admin',adminUsers:'/admin/users',adminTasks:'/admin/tasks',adminTags:'/admin/tags',adminStats:'/admin/statistics',adminAlgorithms:'/admin/algorithms'};

/** Подписи разделов административной навигации. */
export const adminTitles = {admin:'Обзор',adminUsers:'Пользователи',adminTasks:'Все задачи',adminTags:'Все теги',adminStats:'Общая статистика',adminAlgorithms:'Алгоритмы'};

/** Определяет административный раздел по адресу браузера. */
export function adminPageKey(path) {
  return Object.keys(adminPaths).find(key=>adminPaths[key]===path) || (/^\/admin\/tasks\/[1-9]\d*$/.test(path)?'adminTasks':null);
}

/** Нормализует адрес и ограничивает маршруты с учётом сессии и роли. */
export function resolvePage(path, user) {
  if (path === '/demo') return path;
  if (user) {
    if (path.startsWith('/app/')) path = path.slice(4);
    if (['/', '/login', '/register'].includes(path)) return workspacePaths.today;
    if (path === '/admin/top-priority') return workspacePaths.top;
    if (adminPageKey(path)) return user.role === 'ADMIN' ? path : workspacePaths.tasks;
    return Object.values(workspacePaths).includes(path) || /^\/tasks\/[1-9]\d*$/.test(path) ? path : workspacePaths.tasks;
  }
  return path === '/register' ? path : '/login';
}

/** Формирует адрес списка задач с параметрами сортировки. */
export function taskListPath(params, adminUserId, algorithm) {
  if (algorithm && adminUserId != null) {
    const adminParams = new URLSearchParams(params);
    adminParams.append('userIds', String(adminUserId));
    adminParams.set('algorithm', algorithm);
    return '/admin/tasks?' + adminParams;
  }
  return '/tasks?' + params;
}

/** Формирует запрос N наиболее приоритетных задач. */
export function topPriorityPath(n, adminUserId, algorithm) {
  const params = new URLSearchParams({ n });
  if (adminUserId != null) {
    params.set('userId', adminUserId);
    params.set('algorithm', algorithm);
    return '/admin/tasks/top-priority?' + params;
  }
  return '/tasks/top-priority?' + params;
}

/** Формирует запрос рекомендаций для всех или выбранных задач. */
export function recommendedPath(ids = null) {
  if (ids === null) return '/tasks/recommended';
  const unique = [...new Set(ids)];
  if (!unique.length || unique.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error('Выберите хотя бы одну доступную задачу.');
  return '/tasks/recommended?' + new URLSearchParams({taskIds: unique.join(',')});
}
