import { useEffect, useState } from 'react';
import { api, fetchTaskList } from '../api/client';
import { TaskDescription } from '../components/TaskDetails';
import { RankingTaskHeading, TaskRanking } from '../components/TaskRanking';
import { TaskStatistics } from '../components/TaskStatistics';
import { TaskStatus } from '../components/TaskStatus';
import { AlgorithmComparison } from '../components/admin/AlgorithmComparison';
import { ExecutionTime, HelpTip } from '../components/common';
import { recommendedPath, topPriorityPath } from '../utils/routes';
import { algorithms, isTaskCompleted } from '../utils/taskFields';

/** Управляет рекомендациями, Top-N и личной статистикой. */
export function Insights({ tab, adminUserId, allTasks, listReady, listError, dataRevision, onReloadList }) {
  const [algorithm, setAlgorithm] = useState('BST');
  const [count, setCount] = useState(5);
  const [countInput, setCountInput] = useState('5');
  const [selected, setSelected] = useState([]);
  const [selection, setSelection] = useState(null);
  const [mode, setMode] = useState('all');
  const [search, setSearch] = useState('');
  const [revision, setRevision] = useState(0);
  const activeTasks = allTasks.filter(task => !isTaskCompleted(task.status));
  const activeIds = new Set(activeTasks.map(task => task.id));
  const draft = selected.filter(id => activeIds.has(id));
  const matching = activeTasks.filter(task => task.name.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));
  const requested = selection === null ? activeTasks : activeTasks.filter(task => selection.includes(task.id));
  const availableSelection = selection === null ? null : listReady ? selection.filter(id => activeIds.has(id)) : selection;
  const selectionKey = availableSelection === null ? null : availableSelection.join(',');

  const selectionReady = tab !== 'plan' || selectionKey === null || listReady;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const returnedIds = new Set((result?.tasks || []).map(task => task.id));
  const excluded = requested.filter(task => !returnedIds.has(task.id));
  const taskMap = new Map(allTasks.map(task=>[task.id,task]));
  const requestedIds = new Set(requested.map(task=>task.id));
  // Находит отсутствующих незавершённых предшественников в доступном графе.
  function missingPredecessors(task, included){
    const missing=new Map(),seen=new Set([task.id]);
    // Обходит зависимости с множеством уже посещённых вершин.
    function visit(item){for(const dep of item.dependencies||[]){
      if(seen.has(dep.id))continue;seen.add(dep.id);
      const full=taskMap.get(dep.id)||dep;if(isTaskCompleted(full.status))continue;
      if(!included.has(dep.id))missing.set(dep.id,full);
      if(taskMap.has(dep.id))visit(full);
    }} visit(task);return [...missing.values()];
  }
  const draftIds=new Set(draft);
  const draftMissing=new Map(activeTasks.filter(task=>draftIds.has(task.id)).map(task=>[task.id,missingPredecessors(task,draftIds)]));
  const excludedDetails=excluded.map(task=>({task,missing:missingPredecessors(task,requestedIds)}));
  const addableMissing=[...new Set(excludedDetails.flatMap(item=>item.missing.filter(dep=>activeIds.has(dep.id)).map(dep=>dep.id)))];
  // Добавляет доступных предшественников в выбранный набор и запускает пересчёт.
  function includeMissing(){const ids=[...new Set([...requestedIds,...addableMissing])];setSelected(ids);setSelection(ids);setMode('selected');setRevision(n=>n+1);}

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setResult(null);
    setError('');
    if (!selectionReady) return () => controller.abort();
    if (tab === 'plan' && selectionKey === '') {
      setResult({tasks: [], executionTimeMs: null});
      return () => controller.abort();
    }
    const request = tab === 'stats' ? api('/statistics/task', 'GET', undefined, controller.signal) : fetchTaskList(tab === 'plan'
      ? recommendedPath(selectionKey === null ? null : selectionKey.split(',').map(Number))
      : topPriorityPath(count, adminUserId, algorithm === 'COMPARE' ? 'BST' : algorithm), controller.signal);
    request.then(data => { if (active) setResult(data); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; controller.abort(); };
  }, [tab, algorithm, count, adminUserId, selectionKey, selectionReady, revision, dataRevision]);
  return <section className="panel stack">
    <h1>{tab === 'plan' ? 'Рекомендуемый порядок' : tab === 'top' ? 'Высший приоритет' : 'Статистика'}</h1>
    {tab === 'plan' && <section className="recommendation-controls stack" aria-label="Режим рекомендаций">
      <div className="row plan-modes" role="group" aria-label="Режим рекомендаций">
        <button type="button" aria-pressed={mode === 'all'} className={mode === 'all' ? '' : 'secondary'} onClick={() => {setMode('all');setSelection(null);setRevision(n => n+1);}}>Все задачи</button>
        <button type="button" aria-pressed={mode === 'selected'} className={mode === 'selected' ? '' : 'secondary'} onClick={() => setMode('selected')}>Выбрать задачи</button>
      </div>
      {mode === 'selected' && <div className="box stack plan-selection">
        <label>Найти в списке<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Название задачи" /></label>
        <div className="row heading"><strong>Выбрано: {draft.length} из {activeTasks.length}</strong><div className="row"><button type="button" className="secondary" disabled={!listReady || !matching.length} onClick={() => setSelected(ids => [...new Set([...ids, ...matching.map(task => task.id)])])}>{search.trim() ? 'Выбрать найденные' : 'Выбрать все'}</button><button type="button" className="secondary" disabled={!draft.length} onClick={() => setSelected([])}>Очистить</button></div></div>
        {listError && <div className="row"><p role="alert">Не удалось загрузить список: {listError}</p><button type="button" className="secondary" onClick={onReloadList}>Повторить загрузку</button></div>}
        {!listReady ? (listError ? null : <p role="status">Загрузка списка задач…</p>) : !matching.length ? <p>{activeTasks.length ? 'По этому названию ничего не найдено.' : 'Нет незавершённых задач.'}</p> : <div className="choice-list recommendation-choices" tabIndex={0} role="group" aria-label="Выбор задач для рекомендуемого порядка">{matching.map(item => <label className="check-option" key={item.id}><input type="checkbox" checked={draft.includes(item.id)} onChange={event => setSelected(ids => event.target.checked ? [...new Set([...ids,item.id])] : ids.filter(id => id !== item.id))}/><span className="record-name" title={item.name}>{item.name}</span>{draftMissing.get(item.id)?.length>0&&<span className="missing-mark" title={'Не выбраны предшественники: '+draftMissing.get(item.id).map(dep=>dep.name).join(', ')} aria-label="Не выбраны предшественники">!</span>}<TaskStatus status={item.status}/></label>)}</div>}
        <button type="button" disabled={!listReady || !draft.length} onClick={() => {setSelection([...draft]);setRevision(n => n+1);}}>Рассчитать для выбранных ({draft.length})</button>

      </div>}
    </section>}
    {tab === 'top' && <div className={"row insight-controls"+(adminUserId != null ? " admin-insight-controls" : "")}>
      {adminUserId != null && <label>Алгоритм<select className={algorithm==='COMPARE'?'compare-mode-select':undefined} value={algorithm} onChange={event => setAlgorithm(event.target.value)}>{Object.entries(algorithms).map(([key, title]) => <option key={key} value={key}>{title}</option>)}<option className="compare-mode-option" value="COMPARE">Сравнить все алгоритмы</option></select></label>}
      <form className="row" onSubmit={event => { event.preventDefault(); setCount(Number(countInput)); setRevision(n => n+1); }}>
        <label>Количество задач<input type="number" min="1" max="2147483647" step="1" required
          value={countInput} onChange={event => setCountInput(event.target.value)} /></label>
        <button type="submit">Показать</button>
      </form>
    </div>}
    {!selectionReady && listError ? null : error ? <div className="stack"><p role="alert">{error}</p><button type="button" className="secondary" onClick={() => setRevision(n => n+1)}>Повторить загрузку</button></div> : !result ? <p role="status">Загружаю…</p> : tab === 'stats'
      ? <TaskStatistics data={result} />
      : <>
        {adminUserId != null && <div className="row">{(tab !== 'top' || algorithm !== 'COMPARE') && <ExecutionTime label={tab === 'plan' ? 'Расчёт порядка' : 'Подбор задач: '+algorithms[algorithm]} value={result.executionTimeMs}/>} <ExecutionTime label={tab === 'plan' ? 'Время запроса рекомендаций' : 'Время запроса'} value={result.requestTimeMs}/></div>}
        {tab === 'top' && adminUserId != null && algorithm === 'COMPARE' && <AlgorithmComparison key={JSON.stringify([adminUserId,count,algorithm,revision,dataRevision])} path="/admin/tasks/top-priority" params={new URLSearchParams({n:String(count),userId:String(adminUserId)}).toString()} kinds={Object.keys(algorithms)}/>}
        {tab === 'plan' && <div className="row heading"><h2>{selection === null ? 'Порядок всех задач' : 'Порядок выбранных задач'}</h2><span className="task-role">В результате: {result.tasks.length}{listReady ? ' из ' + requested.length : ''}</span></div>}
        {tab === 'top' && listError && <div className="row"><p role="alert">Не удалось обновить связи задач: {listError}</p><button type="button" className="secondary" onClick={onReloadList}>Повторить загрузку</button></div>}
        <TaskRanking tasks={result.tasks} allTasks={allTasks} showLinks={tab === 'top' && listReady} dataRevision={dataRevision}/>
        {tab === 'plan' && listReady && excluded.length > 0 && <section className="box stack excluded-tasks"><div className="row heading"><h3>Исключённые задачи ({excluded.length}) <HelpTip text="Незавершённые предшественники должны быть доступны и включены в расчёт."/></h3></div>{selection!==null&&addableMissing.length>0&&<button type="button" className="secondary" onClick={includeMissing}>Добавить предшествующие ({addableMissing.length}) и пересчитать</button>}<ul className="record-list">{excludedDetails.map(({task,missing})=><li key={task.id} className="stack"><div className="row ranking-excluded-heading"><span className="missing-mark" aria-hidden="true">!</span><RankingTaskHeading task={task}/></div><TaskDescription taskId={task.id} revision={dataRevision}/>{missing.length?<div className="row missing-dependencies"><small>Не выбраны:</small>{missing.map(dep=><span className="tag" key={dep.id} title={activeIds.has(dep.id)?'Можно добавить в выбор':'Недоступна для выбора'}>{dep.name}{!activeIds.has(dep.id)&&' · недоступна'}</span>)}</div>:null}</li>)}</ul></section>}

      </>}
  </section>;
}
