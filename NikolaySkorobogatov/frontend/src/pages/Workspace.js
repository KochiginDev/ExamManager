import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fetchTaskList, updateTask } from '../api/client';
import { ImportTasks } from '../components/ImportTasks';
import { MembersDisclosure } from '../components/Members';
import { TaskDescription, TaskDetails, TaskLinkDisclosure } from '../components/TaskDetails';
import { TaskForm } from '../components/TaskForm';
import { DurationLabel, TaskStatusPicker } from '../components/TaskStatus';
import { AdminNavigation } from '../components/admin/AdminNavigation';
import { AlgorithmComparison } from '../components/admin/AlgorithmComparison';
import { BrandLogo, ConfirmDialog, ExecutionTime } from '../components/common';
import { Insights } from './Insights';
import { Preparation } from './Preparation';
import { TagManager } from './TagManager';
import { checkDependencyPermissions, planDependencyChanges, relativeEdges, relativeRemovals, writeDependencyChanges } from '../utils/dependencies';
import { taskListPath } from '../utils/routes';
import { algorithms, deadlineBoundary, isTaskCompleted, milliseconds, roleLabels, serverSortFields, sortClientTasks, statuses } from '../utils/taskFields';

/** Управляет рабочим пространством, списками, запросами и сохранением задач. */
export function Workspace({ user, onLogout, tab, onTabChange, routeTaskId, onTaskRoute, adminArea=false, initialAdminUserId='' }) {
  const [adminFilter,setAdminFilter]=useState(()=>initialAdminUserId?[initialAdminUserId]:[]);
  const [adminFilterQuery,setAdminFilterQuery]=useState('');
  const tasksBase=adminArea?'/admin/tasks':'/tasks';
  const adminUserId = user.role === 'ADMIN' ? user.id : null;
  const [tasks, setTasks] = useState([]);
  const [allTasks, setAllTasks] = useState([]);
  const [listReady, setListReady] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [assignableTags, setAssignableTags] = useState([]);
  const [visibleTags, setVisibleTags] = useState([]);
  const [tagsError, setTagsError] = useState('');
  const tagRequest = useRef(0);
  const [tagFilter, setTagFilter] = useState('');
  const [directory, setDirectory] = useState(null);
  const allUserIds = (directory || []).map(item => String(item.id));
  const allUsersSelected = allUserIds.length > 0 && allUserIds.every(id => adminFilter.includes(id));
  const selectedUserCount = allUserIds.filter(id => adminFilter.includes(id)).length;
  const [directoryError,setDirectoryError]=useState('');
  const [directoryRevision,setDirectoryRevision]=useState(0);
  useEffect(() => { if (user.role !== 'ADMIN') return; const controller=new AbortController();setDirectoryError('');api('/admin/users','GET',undefined,controller.signal).then(items=>{if(!controller.signal.aborted)setDirectory(items);}).catch(err=>{if(!controller.signal.aborted)setDirectoryError(err.message);});return()=>controller.abort(); }, [user.role,directoryRevision]);
  const [details, setDetails] = useState(null);
  const detailRequest = useRef(0);
  const [detailError, setDetailError] = useState('');
  const [deleteTask, setDeleteTask] = useState(null);
  const [editor, setEditor] = useState(null);
  const [saveNotice, setSaveNotice] = useState(null);
  const [reopeningSavedTask, setReopeningSavedTask] = useState(false);
  const reopeningRequest = useRef(false);
  const [dataRevision, setDataRevision] = useState(0);
  const [syncError, setSyncError] = useState('');
  const [query, setQuery] = useState('');
  const [searchAlgorithm, setSearchAlgorithm] = useState('KMP');
  const [activeTool, setActiveTool] = useState(null);
  const [listLoading, setListLoading] = useState(true);
  const [listLoadError, setListLoadError] = useState('');
  const loadController = useRef(null);
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [deadlineFrom, setDeadlineFrom] = useState('');
  const [deadlineTo, setDeadlineTo] = useState('');
  const [sort, setSort] = useState(adminUserId != null ? 'PRIORITY' : '');
  const [direction, setDirection] = useState('ASC');
  const [sortAlgorithm, setSortAlgorithm] = useState('MERGE');
  const effectiveSortAlgorithm = sortAlgorithm === 'COMPARE' ? 'MERGE' : sortAlgorithm;
  const [timings, setTimings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusFeedback, setStatusFeedback] = useState(null);
  const [statusChanging, setStatusChanging] = useState(null);
  const statusRequest = useRef(false);
  const [importNotice, setImportNotice] = useState('');
  useEffect(() => { if (!importNotice) return; const timer = setTimeout(() => setImportNotice(''), 3500); return () => clearTimeout(timer); }, [importNotice]);
  const [taskRoles, setTaskRoles] = useState({});
  const [permissionFeedback, setPermissionFeedback] = useState(null);
  const [checkingPermission, setCheckingPermission] = useState(null);
  const requestNumber = useRef(0);
  const invalidDateRange = Boolean(deadlineFrom && deadlineTo && deadlineFrom > deadlineTo);
  const filterActive = Boolean(status || priority !== '' || tagFilter || deadlineFrom || deadlineTo);
  const toolArea = useRef(null);
  useEffect(() => {
    if (!activeTool) return;
    // Закрывает панель при клике за её пределами, сохраняя параметры.
    function closeOutside(event) { if (!toolArea.current?.contains(event.target)) setActiveTool(null); }
    // Закрывает панель клавишей Escape и возвращает фокус.
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setActiveTool(null);
        toolArea.current?.querySelector(`[data-tool="${activeTool}"]`)?.focus();
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeOnEscape); };
  }, [activeTool]);

  // Формирует параметры списка и поиска, отменяет устаревшие запросы и объединяет результаты.
  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const request = ++requestNumber.current;
    setListLoading(true);
    setListLoadError('');
    setTimings(null);
    const params = new URLSearchParams();
    if (tagFilter) params.set('tagIds', tagFilter);
    if (priority !== '') params.set('priority', priority);
    if (!invalidDateRange) {
      if (deadlineFrom) params.set('deadlineFrom', deadlineBoundary(deadlineFrom, false));
      if (deadlineTo) params.set('deadlineTo', deadlineBoundary(deadlineTo, true));
    }
    const hasFilters = params.size > 0;
    let listLabel = hasFilters ? 'Фильтрация' : 'Обработка списка';
    if (serverSortFields.has(sort)) {
      params.set('sortBy', sort);
      params.set('direction', direction);
      listLabel = 'Сортировка: ' + algorithms[effectiveSortAlgorithm];
    }
    const name = query.trim() ? query : '';
    if (name && (adminArea || (adminUserId != null && serverSortFields.has(sort)))) {
      params.set('query', name);
      params.set('searchAlgorithm', searchAlgorithm);
    }
    if(adminArea){
      adminFilter.forEach(id=>params.append('userIds',id));
      if(serverSortFields.has(sort))params.set('algorithm',effectiveSortAlgorithm);
    }
    const requests = [
      fetchTaskList(tasksBase, controller.signal),
      params.size ? fetchTaskList(adminArea?tasksBase+'?'+params:taskListPath(params, adminUserId, serverSortFields.has(sort) ? effectiveSortAlgorithm : null), controller.signal) : null,
      !adminArea&&name ? fetchTaskList('/tasks/search?' + new URLSearchParams({ name, searchAlgorithm }), controller.signal) : null,
      adminArea&&name ? fetchTaskList('/admin/tasks?' + new URLSearchParams([['query',name],['searchAlgorithm',searchAlgorithm],...adminFilter.map(id=>['userIds',id])]), controller.signal) : null,
    ];
    try {
      const [all, filtered, matches, adminSearch] = await Promise.all(requests);
      // При быстром вводе ответ на предыдущий запрос может прийти последним.
      if (request !== requestNumber.current) return;
      const list = filtered || all;
      const matchedIds = matches && new Set(matches.tasks.map(task => task.id));
      setAllTasks(all.tasks);
      setTaskRoles(Object.fromEntries(all.tasks.map(task => [task.id,task.currentUserRole])));
      setListReady(true);
      const visible = list.tasks.filter(task => (!matchedIds || matchedIds.has(task.id))
        && (!status || String(isTaskCompleted(task.status)) === status));
      setTasks(sortClientTasks(visible, sort, direction));
      setTimings({ listLabel, list: list.executionTimeMs, search: (adminSearch || matches)?.requestTimeMs, request: list.requestTimeMs, params: params.toString() });
    } catch (err) {
      if (err.name !== 'AbortError' && request === requestNumber.current) {
        setListLoadError(err.message);
        throw err;
      }
    } finally { if (request === requestNumber.current) setListLoading(false); }
  }, [status, tagFilter, priority, deadlineFrom, deadlineTo, invalidDateRange, sort, direction, effectiveSortAlgorithm, query, searchAlgorithm, adminUserId, adminArea, adminFilter, tasksBase]);

  // После асинхронной записи используем текущие фильтры, а не значения при её начале.
  const latestLoad = useRef(load);
  useEffect(() => { latestLoad.current = load; }, [load]);

  // Теги для назначения и для фильтрации — разные серверные справочники.
  // Обновляет доступные для назначения и видимые теги.
  const reloadTags = useCallback(async () => {
    const request = ++tagRequest.current;
    try {
      const [assignable, visible] = adminArea ? await api('/admin/tags').then(items=>[items,items]) : await Promise.all([api('/tags?scope=ASSIGNABLE'),api('/tags?scope=VISIBLE')]);
      if (request !== tagRequest.current) return;
      setAssignableTags(assignable);
      setVisibleTags([...visible].sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.id - b.id));
      // Сбросить фильтр только после успешной загрузки, если тег больше недоступен.
      setTagFilter(current => current && !visible.some(tag => String(tag.id) === current) ? '' : current);
      setTagsError('');
    } catch (err) {
      if (request !== tagRequest.current) return;
      setTagsError('Не удалось загрузить теги: ' + err.message);
      throw err;
    }
  }, [adminArea]);

  useEffect(() => {
    reloadTags().catch(() => {}); // Ошибка отображается отдельно от списка задач.
    return () => { tagRequest.current += 1; };
  }, [reloadTags, tab]);
  useEffect(() => {
    setListLoading(true);
    const timer = setTimeout(() => { setError(''); load().catch(() => {}); }, query.trim() ? 250 : 0);
    return () => { clearTimeout(timer); loadController.current?.abort(); requestNumber.current += 1; };
  }, [load, query, tab]);

  useEffect(() => {
    if (!statusFeedback?.success) return undefined;
    const timeout = setTimeout(() => {
      setStatusFeedback(current => current === statusFeedback ? null : current);
    }, 3000);
    return () => clearTimeout(timeout);
  }, [statusFeedback]);

  // После успешного импорта перечитывает данные и показывает уведомление.
  async function refreshImported() {
    setBusy(true); setImportNotice('Задачи успешно загружены.');
    try { await refreshAfterMutation('Импорт выполнен.'); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!routeTaskId) { detailRequest.current += 1; setDetails(null); setDetailError(''); return; }
    const request = ++detailRequest.current;
    const controller = new AbortController();
    setDetailError('');
    setDetails(null);
    api('/tasks/' + routeTaskId, 'GET', undefined, controller.signal).then(full => {
      if (request === detailRequest.current) setDetails(full);
    }).catch(err => {
      if (request === detailRequest.current && err.name !== 'AbortError') { setDetails(null); setDetailError(err.message); }
    });
    return () => { detailRequest.current += 1; controller.abort(); };
  }, [routeTaskId, dataRevision]);

  // Закрывает маршрут подробностей и инвалидирует запрос.
  function closeDetails() {
    onTaskRoute(null);
    detailRequest.current += 1;
    setDetails(null);
    setDetailError('');
  }

  // Проверяет права и отправляет полное обновление статуса.
  async function changeTaskStatus(task, nextStatus) {
    if (statusRequest.current || busy || checkingPermission !== null || isTaskCompleted(task.status) === nextStatus) return;
    statusRequest.current = true;
    setStatusChanging(task.id);
    setStatusFeedback(null);
    try {
      const members = await api('/tasks/' + task.id + '/members');
      const role = members.find(member => member.userId === user.id)?.role;
      setTaskRoles(current => ({...current, [task.id]: role}));
      if (user.role !== 'ADMIN' && !['owner', 'editor'].includes(role)) throw new Error('Изменять статус может только владелец или редактор задачи.');
      // Сервер проверяет, можно ли завершить задачу с её текущими зависимостями.
      const savedStatus = await updateTask(task.id, {status: nextStatus},tasksBase);
      const update = item => ({...item, status: item.id === task.id ? savedStatus : item.status,
        dependencies: (item.dependencies || []).map(dep => dep.id === task.id ? {...dep,status:savedStatus} : dep)});
      setTasks(rows => rows.map(update)); setAllTasks(rows => rows.map(update));
      setDetails(current => current ? update(current) : current);
      setStatusFeedback({id:task.id, message:'Статус сохранён.', success:true});
      await refreshAfterMutation('Статус сохранён.', false, false);
    } catch (err) { setStatusFeedback({id:task.id, message:err.message, error:true}); }
    finally { statusRequest.current = false; setStatusChanging(null); }
  }

  // Проверяет права перед открытием формы редактирования или подтверждения удаления.
  async function runCardAction(task, action) {
    if (busy || reopeningRequest.current || checkingPermission !== null || statusRequest.current) return;
    const knownRole = details?.id === task.id
      ? details.members.find(member => member.userId === user.id)?.role
      : taskRoles[task.id];
    setPermissionFeedback(null);

    // Объясняет ограничение роли без выполнения запрещённого действия.
    function showRestriction(role) {
      if (user.role === 'ADMIN') return false;
      if (role === 'viewer') {
        setPermissionFeedback({ id: task.id, message: 'У тебя роль «Читатель». Эту задачу можно только просматривать.' });
        return true;
      }
      if (action === 'delete' && role === 'editor') {
        setPermissionFeedback({ id: task.id, message: 'Удалить задачу может только её владелец.' });
        return true;
      }
      return false;
    }

    if (showRestriction(knownRole)) return;
    setCheckingPermission(task.id);
    try {
      const full = action === 'edit' ? await api(tasksBase + '/' + task.id) : null;
      const members = full?.members || await api('/tasks/' + task.id + '/members');
      const role = members.find(member => member.userId === user.id)?.role;
      setTaskRoles(current => ({ ...current, [task.id]: role }));
      if (showRestriction(role)) return;
      if (user.role !== 'ADMIN' && role !== 'owner' && role !== 'editor') {
        setPermissionFeedback({ id: task.id, message: 'Не удалось подтвердить права на изменение этой задачи.' });
        return;
      }
      if (action === 'edit') {
        // При повторном редактировании не показываем результат прошлой операции.
        setStatusFeedback(current => current?.id === task.id ? null : current);
      }
      if (action === 'edit') setEditor({ task: full });
      if (action === 'delete') setDeleteTask(task);
    } catch (err) {
      setPermissionFeedback({ id: task.id, message: err.message });
    } finally { setCheckingPermission(null); }
  }

  // Единая точка обновления после записи: список, раскрытые описания,
  // подробности задачи, роли, рекомендации и статистика.
  // Ошибка чтения не должна выглядеть как ошибка записи на сервер.
  // Сбрасывает устаревшие запросы и перечитывает связанные данные.
  async function refreshData({ tags = true, roles = true } = {}) {
    // Ответ, запущенный до изменения, больше не должен обновлять список.
    loadController.current?.abort();
    requestNumber.current += 1;
    // Состав участников может измениться при сохранении задачи. Сбрасываем
    // кеш после таких операций, но не после изменения статуса или связей.
    if (roles) {
      setTaskRoles({});
    }
    setListLoading(true);
    setDataRevision(n => n + 1);
    const problems = [];
    if (tags) {
      try { await reloadTags(); } catch (err) { problems.push('Обновление тегов: ' + err.message); }
    }
    try { await latestLoad.current(); } catch (err) { problems.push('Обновление списка: ' + err.message); }
    return problems;
  }

  // Отделяет результат записи от ошибки последующего обновления.
  async function refreshAfterMutation(message, tags = true, roles = true) {
    setSyncError('');
    const problems = await refreshData({tags, roles});
    if (problems.length) setSyncError(message + ' Не удалось обновить данные: ' + problems.join('; '));
  }

  // Обновляет данные после сохранения формы.
  async function refreshAfterSave() {
    setSyncError('');
    return refreshData();
  }

  // Повторно читает сохранённую задачу для безопасного продолжения редактирования.
  async function reopenSavedTask() {
    if (!saveNotice?.id || reopeningRequest.current || editor) return;
    const id = saveNotice.id;
    reopeningRequest.current = true;
    setReopeningSavedTask(true);
    try {
      // Повторно читаем серверное состояние, а не воспроизводим старый запрос создания.
      const [full] = await Promise.all([api(tasksBase + '/' + id), latestLoad.current(), reloadTags()]);
      const role = full.members?.find(member => member.userId === user.id)?.role;
      if (user.role !== 'ADMIN' && !['owner', 'editor'].includes(role)) throw new Error('Нет прав редактировать эту задачу.');
      setTaskRoles(current => ({...current, [id]: role}));
      setEditor({task: full});
    } catch (err) {
      setSaveNotice(current => current?.id === id ? {...current, reopenError: err.message} : current);
    } finally { reopeningRequest.current = false; setReopeningSavedTask(false); }
  }

  // Сохраняет основные поля, затем изменения тегов, связей, участников и статуса.
  async function save(values, { selectedTags, newTags, newMembers, dependencies, successors, initialBefore, initialAfter, memberChanges, ownerId }) {
    setError('');
    const { status: nextStatus, ...baseValues } = values;
    let saved = editor.task;
    const creating = !saved;
    const reopenFirst = isTaskCompleted(saved?.status) && nextStatus === false;
    // Временный ID 0 используется только для проверки графа до создания задачи.
    const anchor = saved?.id ?? 0;
    const desiredEdges = relativeEdges(anchor, dependencies, successors);
    const removedEdges = relativeRemovals(anchor, initialBefore, initialAfter, dependencies, successors);
    let dependencyPlan = { additions: [], removals: [] };
    if (desiredEdges.length || removedEdges.length) {
      const list = await fetchTaskList(tasksBase);
      const current = saved ? await api(tasksBase + '/' + anchor) : {id: anchor, dependencies: []};
      dependencyPlan = planDependencyChanges([...list.tasks, current], desiredEdges, removedEdges);
      await checkDependencyPermissions(dependencyPlan, user, saved ? null : anchor);
    }
    try {
      if (saved) {
        if (Object.keys(baseValues).length || reopenFirst) await updateTask(saved.id, {...baseValues,...(reopenFirst?{status:nextStatus}:{})},tasksBase);
      } else {
        saved = await api(tasksBase, 'POST', adminArea?{...baseValues,ownerUserId:ownerId}:baseValues);
        if (!Number.isSafeInteger(saved?.id) || saved.id < 1) throw new Error('Сервер не вернул идентификатор созданной задачи.');
      }
    } catch (err) {
      // При явном отказе запрос можно исправить в форме. При потере ответа
      // результат записи неизвестен: не предлагаем отправить POST повторно.
      if (err.status >= 400 && err.status < 500 && err.status !== 408) throw err;
      const id = creating ? null : saved.id;
      const refreshProblems = await refreshAfterSave();
      setSaveNotice({id, title: creating ? 'Не удалось подтвердить создание задачи «' + baseValues.name + '».' : 'Не удалось подтвердить изменение задачи «' + saved.name + '».',
        problems: [err.message], refreshProblems, uncertain: true});
      setEditor(null);
      return;
    }

    const problems = [];
    const attempt = async (label, action) => {
      try { return {ok: true, value: await action()}; }
      catch (err) { problems.push(label + ': ' + err.message); return {ok: false}; }
    };
    const base = '/tasks/' + saved.id;
    const oldTags = new Set((saved.tags || []).map(tag => tag.id));
    const desired = new Set(selectedTags);
    const tagNames = new Map([...assignableTags, ...(saved.tags || [])].map(tag => [tag.id, tag.name]));
    const tagLabel = id => tagNames.has(id) ? '«' + tagNames.get(id) + '»' : '(ID ' + id + ')';
    for (const name of newTags) {
      const result = await attempt('Создание тега «' + name + '»', () => api('/tags', 'POST', { name }));
      if (result.ok && result.value?.id != null) { desired.add(result.value.id); tagNames.set(result.value.id, name); }
      else if (result.ok) problems.push('Не удалось получить ID тега «' + name + '».');
    }
    for (const id of oldTags) if (!desired.has(id)) await attempt('Удаление тега ' + tagLabel(id) + ' из задачи', () => api(base + '/tags/' + id, 'DELETE'));
    for (const id of desired) if (!oldTags.has(id)) await attempt('Добавление тега ' + tagLabel(id) + ' к задаче', () => api(base + '/tags/' + id, 'POST'));
    const links = await attempt('Сохранение связей', () => writeDependencyChanges(dependencyPlan, anchor, saved.id));
    for (const [id, role] of Object.entries(memberChanges || {})) {
      const member = (saved.members || []).find(item => String(item.userId) === id);
      await attempt((role === null ? 'Удаление участника ' : 'Изменение роли участника ') + (member?.username || id), () => role === null ? api(base + '/members/' + id, 'DELETE') : api(base + '/members/' + id, 'PATCH', { role }));
    }
    for (const member of newMembers) await attempt('Добавление участника ' + (member.username || member.userId), () => api(base + '/members', 'POST', { userId: member.userId, role: member.role }));
    if (reopenFirst) setStatusFeedback({id:saved.id,message:'Статус сохранён.',success:true});
    else if (nextStatus === true && !isTaskCompleted(saved.status)) {
      if (nextStatus && !links.ok) problems.push('Статус не изменён: сначала проверьте несохранённые связи.');
      else {
        const result = await attempt('Изменение статуса', () => updateTask(saved.id, { status: nextStatus },tasksBase));
        if (result.ok) setStatusFeedback({ id: saved.id, message: 'Статус сохранён.', success: true });
      }
    }
    const refreshProblems = await refreshAfterSave();
    setSaveNotice(problems.length || refreshProblems.length ? {
      id: saved.id,
      title: 'Задача «' + (baseValues.name || saved.name) + '» ' + (creating ? 'создана.' : 'сохранена.'),
      problems, refreshProblems
    } : null);
    setEditor(null);
  }

  const assignableIds = new Set(assignableTags.map(tag => tag.id));
  const filterAssignableTags = visibleTags.filter(tag => assignableIds.has(tag.id));
  const filterSharedTags = visibleTags.filter(tag => !assignableIds.has(tag.id));
  return <main className="workspace stack">
    <header className="row workspace-header"><strong className="app-brand"><BrandLogo size={32}/><span>ExamManager</span></strong><span className="workspace-account">{user.username}{adminArea?' · Администратор':''}</span><button className="secondary" onClick={onLogout}>Выйти</button></header>
    {adminArea ? <AdminNavigation tab="adminTasks" onTabChange={onTabChange}/> : <nav aria-label="Разделы" className="row workspace-nav">{Object.entries({ today: 'Сегодня', calendar: 'Календарь', exams: 'Экзамены', tasks: 'Задачи', plan: 'Рекомендуемый порядок', top: 'Высший приоритет', stats: 'Статистика', tags: 'Теги' }).map(([key, title]) =>
      <button key={key} aria-pressed={tab === key} className={tab === key ? '' : 'secondary'} onClick={() => onTabChange(key)}>{title}</button>)}{user.role==='ADMIN' && <button className="secondary" onClick={()=>onTabChange('admin')}>Администрирование</button>}</nav>}
    {adminArea&&directoryError&&<div className="row"><p role="alert">{directoryError}</p><button type="button" className="secondary" onClick={()=>setDirectoryRevision(n=>n+1)}>Загрузить пользователей</button></div>}
    {error && !details && <p role="alert">{error}</p>}
    {syncError && <section className="panel stack" role="alert"><p>{syncError}</p><div className="row"><button type="button" className="secondary" onClick={() => refreshAfterMutation('Повторная загрузка.')}>Обновить данные</button><button type="button" className="secondary" onClick={() => setSyncError('')}>Закрыть</button></div></section>}
    {saveNotice && <section className="panel stack" role="alert">
      <strong>{saveNotice.title}</strong>
      {saveNotice.uncertain ? <p>{saveNotice.id ? 'Проверьте фактическое состояние задачи перед повторным изменением.' : 'Проверьте список задач и поиск перед повторным созданием, чтобы не получить дубликат.'}</p> : saveNotice.problems.length > 0 && <p>Основные данные сохранены. Некоторые дополнительные операции не подтверждены:</p>}
      {saveNotice.problems.length > 0 && <ul>{saveNotice.problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>}
      {saveNotice.refreshProblems.length > 0 && <><p>Не удалось обновить данные на экране:</p><ul>{saveNotice.refreshProblems.map((problem, index) => <li key={index}>{problem}</li>)}</ul></>}
      {saveNotice.reopenError && <p>Не удалось открыть задачу: {saveNotice.reopenError}</p>}
      <div className="row">
        {saveNotice.id != null && tab === 'tasks' && !routeTaskId && <button type="button" className="secondary" disabled={reopeningSavedTask || busy || !!editor || checkingPermission !== null || statusChanging !== null} onClick={reopenSavedTask}>{reopeningSavedTask ? 'Загружаю…' : 'Открыть задачу для проверки'}</button>}
        <button type="button" className="secondary" disabled={reopeningSavedTask} onClick={async () => {
          const notice = saveNotice;
          setReopeningSavedTask(true);
          try { const refreshProblems = await refreshAfterSave(); setSaveNotice(current => current === notice ? {...current, refreshProblems} : current); }
          finally { setReopeningSavedTask(false); }
        }}>Обновить данные</button>
        <button type="button" className="secondary" disabled={reopeningSavedTask} onClick={() => setSaveNotice(null)}>Закрыть</button>
      </div>
    </section>}
    {tagsError && tab === 'tasks' && !routeTaskId && <div className="row"><p role="alert">{tagsError}</p><button type="button" className="secondary" onClick={() => reloadTags().catch(() => {})}>Повторить загрузку тегов</button></div>}
    {statusFeedback && (tab !== 'tasks' || routeTaskId || !tasks.some(task => task.id === statusFeedback.id)) && <p className="status-feedback" role={statusFeedback.error ? 'alert' : 'status'}>{statusFeedback.message}</p>}
    {importNotice && <div className="row import-notice" role="status"><span>{importNotice}</span><button type="button" className="secondary" onClick={() => setImportNotice('')}>Закрыть</button></div>}
    {routeTaskId ? (details ? <TaskDetails task={details} onClose={closeDetails} onStatusChange={changeTaskStatus} statusBusy={statusChanging !== null || busy} readOnly={user.role !== 'ADMIN' && !['owner','editor'].includes(details.members.find(member => member.userId === user.id)?.role)}/> : <section className="panel stack"><p role={detailError ? 'alert' : 'status'}>{detailError || 'Загружаю задачу…'}</p>{detailError && <button className="secondary" onClick={() => setDataRevision(n => n + 1)}>Повторить загрузку</button>}<button className="secondary" onClick={closeDetails}>Назад</button></section>) : ['today', 'calendar', 'exams'].includes(tab) ? <Preparation tab={tab}
      tasks={allTasks} tasksReady={listReady && !listLoading} tasksError={listLoadError} dataRevision={dataRevision} userId={user.id}
      weekOffset={weekOffset} onWeekChange={setWeekOffset}
      onOpenTask={onTaskRoute} onTabChange={onTabChange} onReloadTasks={() => latestLoad.current().catch(() => {})}/>
      : tab === 'tags' ? <TagManager user={user} onChanged={() => refreshAfterMutation('Теги сохранены.', true, false)} /> : tab !== 'tasks' ? <Insights key={tab} tab={tab} adminUserId={adminUserId} allTasks={allTasks} listReady={listReady && !listLoading && !listLoadError} listError={listLoadError} dataRevision={dataRevision} onReloadList={() => latestLoad.current().catch(() => {})}/> : <>
      {!listReady ? (listLoadError || error ? <section className="panel stack"><p role="alert">{listLoadError || error}</p><button className="secondary" onClick={() => load().catch(() => {})}>Повторить загрузку</button></section> : <p role="status">Загружаю задачи…</p>) : !allTasks.length && !listLoadError ? <section className="panel empty-tasks">
        <svg className="empty-icon" viewBox="0 0 80 80" aria-hidden="true"><rect x="16" y="12" width="48" height="60" rx="8" fill="none" stroke="currentColor" strokeWidth="3"/><rect x="29" y="7" width="22" height="12" rx="4" fill="currentColor"/><path d="M25 33h6m6 0h18M25 45h6m6 0h18M25 57h6m6 0h18" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/><circle cx="63" cy="62" r="12" fill="currentColor"/><path d="M57 62h12m-6-6v12" stroke="white" strokeWidth="2"/></svg>
        <h1>{adminArea?'В системе пока нет задач':'У вас пока нет задач'}</h1><p>Создайте задачу или загрузите задачи из файла.</p>
        <div className="row empty-actions"><button disabled={reopeningSavedTask || (adminArea && !directory)} onClick={() => setEditor({ task: null })}>+ Добавить задачу</button><ImportTasks admin={adminArea} currentUserId={user.id} onImported={refreshImported} /></div>
      </section> : <section className={"panel task-tools"+(adminUserId != null ? " admin-timing-panel" : "")} aria-labelledby="tasks-heading">
        <div className="row heading task-tools-header">
          <h1 id="tasks-heading">{adminArea?'Все задачи':'Задачи'} <span className="task-total" aria-label={'Всего задач: '+allTasks.length} title="Всего задач">{allTasks.length}</span></h1>
          <div className="row task-tools-actions">
            <ImportTasks admin={adminArea} currentUserId={user.id} onImported={refreshImported} compact />
            <button type="button" disabled={reopeningSavedTask || (adminArea && !directory)} onClick={() => setEditor({ task: null })}>+ Новая задача</button>
          </div>
        </div>
        {adminArea && <details className="admin-user-multi">
          <summary>Участники задачи <span>{selectedUserCount ? <span className="task-total" aria-label={'Выбрано пользователей: '+selectedUserCount}>{selectedUserCount}</span> : 'Без ограничения'}</span></summary>
          <div className="admin-user-picker">
            <div className="admin-user-toolbar">
              <input type="search" value={adminFilterQuery} onChange={e=>setAdminFilterQuery(e.target.value)} placeholder="Поиск по логину" aria-label="Поиск по списку пользователей"/>
              <button type="button" className={'secondary select-all-users'+(allUsersSelected?' selected':'')} disabled={!allUserIds.length} aria-pressed={allUsersSelected} aria-label={allUsersSelected?'Снять выбор со всех пользователей':'Выбрать всех пользователей'} onClick={()=>{setAdminFilter(allUsersSelected?[]:allUserIds);setAdminFilterQuery('');}}>Все пользователи{allUsersSelected&&<span className="select-all-cross" aria-hidden="true">×</span>}</button>
            </div>
            <div className="admin-user-options choice-list compact-choice-list" tabIndex={0} role="group" aria-label="Список пользователей">
              {(directory||[]).filter(item=>item.username.toLowerCase().includes(adminFilterQuery.trim().toLowerCase())).map(item=><label className="check-option" key={item.id}><input type="checkbox" checked={adminFilter.includes(String(item.id))} onChange={e=>setAdminFilter(ids=>e.target.checked?[...new Set([...ids,String(item.id)])]:ids.filter(id=>id!==String(item.id)))}/><span className="record-name" title={item.username}>{item.username}</span></label>)}
              {directory && !(directory||[]).some(item=>item.username.toLowerCase().includes(adminFilterQuery.trim().toLowerCase())) && <small className="admin-user-empty">Пользователи не найдены.</small>}
            </div>
          </div>
        </details>}
        <div className="search-tool-area" ref={toolArea}>
        <section className="task-search" aria-labelledby="search-heading">
            <h2 id="search-heading">Поиск задач</h2>
            <div className="search-tool-row"><div className="task-search-field"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
            <input type="search" maxLength={255} aria-label="Поиск по названию" placeholder={searchAlgorithm === 'KMP' ? 'Часть названия…' : 'Введите слова целиком…'}
              value={query} onChange={event => { if (event.target.value === query) return; loadController.current?.abort(); requestNumber.current += 1; setListLoading(true); setQuery(event.target.value); }} /></div>
            <div className="search-tool-buttons">
              <div className="search-tool-button-wrap"><button type="button" data-tool="sort" className={'secondary search-tool-button' + (sort ? ' has-selection' : '')} aria-label="Сортировка" aria-expanded={activeTool === 'sort'} aria-controls="task-sort-panel" onClick={() => setActiveTool(value => value === 'sort' ? null : 'sort')}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 19V5m-4 4 4-4 4 4M16 5v14m-4-4 4 4 4-4"/></svg></button><span className="search-tool-tip" aria-hidden="true">Сортировка</span></div>
              <div className="search-tool-button-wrap"><button type="button" data-tool="filters" className={'secondary search-tool-button' + (filterActive ? ' has-selection' : '')} aria-label="Фильтры" aria-expanded={activeTool === 'filters'} aria-controls="task-filter-panel" onClick={() => setActiveTool(value => value === 'filters' ? null : 'filters')}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg></button><span className="search-tool-tip" aria-hidden="true">Фильтры</span></div>
            </div></div>
            <label className="search-method">Способ поиска
              <select value={searchAlgorithm} onChange={event => setSearchAlgorithm(event.target.value)}>
                <option value="KMP">По подстроке · КМП</option>
                <option value="LINEAR">По словам · линейный</option>
                <option value="BINARY">По словам · бинарный</option>
              </select>
            </label>
            {(listLoading || listLoadError || (adminUserId != null && query.trim() && Number.isFinite(timings?.search))) && <div className="task-search-info">{(listLoading||listLoadError)&&<small>{listLoading ? 'Поиск и загрузка…' : 'Не удалось обновить результаты'}</small>}{adminUserId != null && !listLoading && !listLoadError && query.trim() && <ExecutionTime label="Время поиска" value={timings?.search}/>}</div>}
          </section>
        <div className="task-tools-grid task-tools-controls separate-tools" hidden={!activeTool}>
          <section id="task-filter-panel" className="task-tool filter-tool" aria-labelledby="filters-heading" hidden={activeTool !== 'filters'}>
            <h2 id="filters-heading">Фильтры</h2>
            <div className="task-filter-grid filter-pills">
              <label className={status ? 'filter-active' : undefined}>Статус
                <select value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="">Все статусы</option>
                  {Object.entries(statuses).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                </select>
              </label>
              <label className={priority !== '' ? 'filter-active' : undefined}>Приоритет
                <select value={priority} onChange={event => setPriority(event.target.value)}>
                  <option value="">Все приоритеты</option>
                  {Array.from({ length: 11 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className={tagFilter ? 'filter-active' : undefined}>Тег<select value={tagFilter} onChange={event => setTagFilter(event.target.value)}>
                <option value="">Все теги</option>
                {tagFilter && !visibleTags.some(tag => String(tag.id) === tagFilter) && <option value={tagFilter}>Выбранный тег (недоступен)</option>}
                {filterAssignableTags.length > 0 && <optgroup label="Доступные для назначения">{filterAssignableTags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}{adminArea&&tag.ownerUsername?' · '+tag.ownerUsername:''}</option>)}</optgroup>}
                {filterSharedTags.length > 0 && <optgroup label="Теги совместных задач">{filterSharedTags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}{adminArea&&tag.ownerUsername?' · '+tag.ownerUsername:''}</option>)}</optgroup>}
              </select></label>
              <label className={deadlineFrom ? 'filter-active' : undefined}>Срок от<input type="date" value={deadlineFrom} onChange={event => setDeadlineFrom(event.target.value)} /></label>
              <label className={deadlineTo ? 'filter-active' : undefined}>Срок до<input type="date" value={deadlineTo} onChange={event => setDeadlineTo(event.target.value)} /></label>
            </div>
            {(status || priority !== '' || deadlineFrom || deadlineTo || tagFilter) && <button type="button" className="secondary task-filter-reset"
              onClick={() => { setStatus(''); setPriority(''); setDeadlineFrom(''); setDeadlineTo(''); setTagFilter(''); }}>Сбросить фильтры</button>}
            {invalidDateRange && <p role="alert">Начальная дата позже конечной. Фильтр по сроку пока не применяется.</p>}
          </section>
          <section id="task-sort-panel" className="task-tool sort-tool" aria-labelledby="sort-heading" hidden={activeTool !== 'sort'}>
            <h2 id="sort-heading">Сортировка</h2>
            <div className="sort-choices" role="group" aria-label="Поле сортировки">{[['','Без сортировки'],['PRIORITY','По приоритету'],['DEADLINE','По сроку'],['NAME','По названию'],['CREATED_AT','По дате создания'],['TAGS','По тегам']].map(([value,label])=><button type="button" key={value} className="secondary sort-choice" aria-pressed={sort===value} onClick={()=>setSort(value)}>{label}</button>)}</div>
            {sort && <label>Направление<select value={direction} onChange={event => setDirection(event.target.value)}><option value="ASC">По возрастанию</option><option value="DESC">По убыванию</option></select></label>}
            {adminUserId != null && serverSortFields.has(sort) && <label>Алгоритм
              <select className={sortAlgorithm==='COMPARE'?'compare-mode-select':undefined} value={sortAlgorithm} onChange={event => setSortAlgorithm(event.target.value)}>
                {['MERGE', 'QUICK', 'INSERTION'].map(key => <option key={key} value={key}>{algorithms[key]}</option>)}<option className="compare-mode-option" value="COMPARE">Сравнить все алгоритмы</option>
              </select>
            </label>}
            {adminUserId != null && serverSortFields.has(sort) && sortAlgorithm !== 'COMPARE' && <div className="admin-sort-time"><span>Время сортировки</span><strong>{listLoading ? "…" : Number.isFinite(timings?.list) ? milliseconds.format(timings.list)+" мс" : "—"}</strong></div>}
        {adminUserId != null && !listLoading && !listLoadError && timings && <div className="admin-measurements stack">
          <div className="row"><ExecutionTime label="Время запроса списка" value={timings.request}/>{sort && !serverSortFields.has(sort) && <small>Это поле сортируется в браузере; серверные алгоритмы неприменимы.</small>}</div>
          {serverSortFields.has(sort) && sortAlgorithm === 'COMPARE' && <AlgorithmComparison key={JSON.stringify([timings.params,sortAlgorithm,dataRevision])} path="/admin/tasks" params={adminArea?timings.params:new URLSearchParams({...Object.fromEntries(new URLSearchParams(timings.params)),userIds:String(adminUserId),...(query.trim()?{query}: {})}).toString()} kinds={['MERGE','QUICK','INSERTION']} />}
        </div>}
          </section>
        </div>
        </div>
      </section>}
      {editor && <TaskForm key={editor.task?.id || 'new'} task={editor.task} adminCreate={adminArea} initialOwnerId={adminFilter.length===1?Number(adminFilter[0]):user.id} tags={assignableTags} directory={directory} user={user} allTasks={allTasks} onSave={save} onCancel={() => setEditor(null)} />}
      {listReady && !listLoading && listLoadError && <section className="panel stack"><p role="alert">Не удалось загрузить список задач: {listLoadError}</p><button type="button" className="secondary" onClick={() => load().catch(() => {})}>Повторить загрузку</button></section>}
      {listReady && !listLoading && !listLoadError && allTasks.length > 0 && !tasks.length && <p className="panel">По выбранным условиям задачи не найдены.</p>}
      <div className="task-results stack" aria-busy={listLoading}>
      {(listLoadError ? [] : tasks).map(task => {
        const expanded = details?.id === task.id;
        const role = expanded ? details.members.find(member => member.userId === user.id)?.role : taskRoles[task.id] ?? task.currentUserRole;
        return <article className="panel stack task-card" key={task.id}>
          <TaskLinkDisclosure task={task} allTasks={allTasks}>
            <div className="row task-card-heading">
              <div className="task-title-deadline"><div className="task-name-edit"><h2 className="task-name">{task.name}</h2>{(user.role === 'ADMIN' || role !== 'viewer') && <button type="button" className="secondary edit-icon" title="Изменить задачу" aria-label={'Изменить задачу «'+task.name+'»'} disabled={busy || checkingPermission !== null} onClick={()=>runCardAction(task,'edit')}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m14 5 5 5M4 20l5-1 12-12-5-5L4 14z"/></svg></button>}</div><small className="task-deadline">{task.deadline ? 'Срок: ' + new Date(task.deadline).toLocaleString('ru-RU', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}) : 'Без срока'}</small></div>{adminArea&&<small className="task-owner">Владелец: {task.owner?.username||'—'}</small>}

              {task.memberCount>1&&<MembersDisclosure task={task} revision={dataRevision}/>}
              {task.memberCount > 1 && roleLabels[role] && <span className="task-role">{roleLabels[role]}</span>}
            </div>
          </TaskLinkDisclosure>
          <TaskDescription taskId={task.id} revision={dataRevision} base={tasksBase}/>
          <div className="row task-card-meta">
            <TaskStatusPicker task={task} onChange={changeTaskStatus} disabled={busy || statusChanging !== null || checkingPermission !== null} readOnly={user.role !== 'ADMIN' && role === 'viewer'}/>
            <span className="task-role">Приоритет {task.priority}</span><DurationLabel task={task}/>
            <button type="button" className="danger-action card-delete" disabled={busy || checkingPermission !== null || (user.role !== 'ADMIN' && (role === 'viewer' || role === 'editor'))} title={user.role !== 'ADMIN' && (role === 'viewer' || role === 'editor') ? 'Удалить задачу может только владелец' : 'Удалить задачу'} onClick={()=>runCardAction(task,'delete')}>Удалить</button>
            {statusFeedback?.id === task.id && <p role={statusFeedback.error ? 'alert' : 'status'} className="status-feedback">
              {statusFeedback.message}
            </p>}
          </div>

          {task.tags.length > 0 && <div className="row task-card-tags">{task.tags.map(tag => <span className="tag" key={tag.id}>{tag.name}</span>)}</div>}

          {checkingPermission === task.id && <p role="status">Проверяю права…</p>}
          {permissionFeedback?.id === task.id && <p role="alert">{permissionFeedback.message}</p>}
        </article>;
      })}</div>
    </>}
    {deleteTask && <ConfirmDialog title="Удаление задачи" message={'Удалить задачу «' + deleteTask.name + '»? Это действие нельзя отменить.'} onClose={() => setDeleteTask(null)} onConfirm={async () => { await api(tasksBase + '/' + deleteTask.id, 'DELETE'); if (String(routeTaskId) === String(deleteTask.id)) closeDetails(); await refreshAfterMutation('Задача удалена.'); }} />}

  </main>;
}
