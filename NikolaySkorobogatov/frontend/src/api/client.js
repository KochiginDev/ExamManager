

import { isTaskCompleted } from '../utils/taskFields';

// Серверные запросы, маршруты и вспомогательные функции задач.
// Запросы идут через локальный прокси. Cookie позволяет серверу узнать пользователя.
/** Отправляет HTTP-запрос через прокси, обрабатывает JSON и ошибки сессии. */
export async function api(path, method = 'GET', data, signal) {
  const isFile = data instanceof FormData;
  let response;
  try {
    response = await fetch('/api' + path, {
      method,
      signal,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(data && !isFile ? { 'Content-Type': 'application/json' } : {}) },
      body: isFile ? data : JSON.stringify(data),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Нет соединения с сервером. Проверь запуск бэкенда.');
  }
  const raw = await response.text();
  const json = response.headers.get('content-type')?.includes('application/json');
  let result = null;
  if (raw && json) {
    try { result = JSON.parse(raw); } catch {
      const error = new Error('Сервер вернул некорректный ответ.');
      error.status = response.status; throw error;
    }
  }
  if (!response.ok || (raw && !json)) {
    const fields = Object.values(result?.fieldErrors || {}).join(' ');
    const detail = typeof result?.detail === 'string' ? result.detail
      : Array.isArray(result?.detail) ? result.detail.map(item => item.msg).filter(Boolean).join(' ') : '';
    const routingError = response.status === 404 && path === '/auth/me'
      ? 'Сервер пока не поддерживает вход. Доступен демонстрационный план.' : '';
    const error = new Error(fields || result?.message || routingError || detail || 'Проверь, запущен ли сервер на порту 8080.');
    error.status = response.status;
    error.code = result?.error;
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('session-expired'));
    throw error;
  }
  return result;
}

/** Нормализует список и раздельно измеряет длительность HTTP-запроса. */
export async function fetchTaskList(path, signal) {
  const started = performance.now();
  const response = await api(path, 'GET', undefined, signal);
  const requestTimeMs = performance.now() - started;
  if (Array.isArray(response)) return { tasks: response, executionTimeMs: null, requestTimeMs };
  if (!Array.isArray(response?.result)) {
    throw new Error('Сервер вернул список задач в неожиданном формате.');
  }
  return { tasks: response.result, executionTimeMs: response.executionTimeMs, requestTimeMs };
}

// PUT задачи требует полный объект, включая поля, которые пользователь не менял.
/** Формирует полный объект для PUT, сохраняя неизменённые поля. */
export function taskUpdatePayload(current, changes = {}) {
  const task = {...current, ...changes};
  // Сохраняем формат ответа сервера и исходное значение при обновлении других полей.
  const completed = isTaskCompleted(task.status);
  const status = typeof current.status === 'boolean' ? completed
    : completed === isTaskCompleted(current.status) ? current.status
      : completed ? 'completed' : 'planned';
  return {name:task.name, description:task.description ?? null, priority:task.priority,
    status, deadline:task.deadline ?? null, estimatedDurationMinutes:task.estimatedDurationMinutes ?? null};
}

/** Читает актуальное состояние задачи и отправляет полное обновление. */
export async function updateTask(id, changes, base = '/tasks') {
  const current = await api(base + '/' + id);
  const payload = taskUpdatePayload(current, changes);
  await api(base + '/' + id, 'PUT', payload);
  return payload.status;
}
