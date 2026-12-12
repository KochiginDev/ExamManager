import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { ResourceStatus, useAdminResource } from '../../hooks/useAdminResource';
import { algorithms } from '../../utils/taskFields';

/** Читает и сохраняет глобальные настройки алгоритмов. */
export function AdminAlgorithms(){
  const resource=useAdminResource('/admin/settings/algorithms');
  const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  useEffect(()=>{if(resource.data)setDraft(resource.data);},[resource.data]);
  // Сохраняет глобальные алгоритмы через административный API.
  async function submit(e){e.preventDefault();if(!draft||busy)return;setBusy(true);setError('');setNotice('');try{await api('/admin/settings/algorithms','PUT',{sortAlgorithm:draft.sortAlgorithm,topNAlgorithm:draft.topNAlgorithm});setNotice('Настройки сохранены. Следующие запросы обычных пользователей используют выбранные алгоритмы.');resource.refresh();}catch(err){setError(err.message);}finally{setBusy(false);}}
  return <div className="stack"><h1>Алгоритмы</h1><p>Общие настройки для обычных пользователей.</p>{resource.data===null||!draft?<ResourceStatus resource={resource}/>:<form className="box stack" onSubmit={submit}><div className="admin-fields"><label>Сортировка задач<select value={draft.sortAlgorithm} onChange={e=>setDraft(old=>({...old,sortAlgorithm:e.target.value}))}>{['MERGE','QUICK','INSERTION'].map(key=><option value={key} key={key}>{algorithms[key]}</option>)}</select></label><label>Высший приоритет<select value={draft.topNAlgorithm} onChange={e=>setDraft(old=>({...old,topNAlgorithm:e.target.value}))}>{Object.entries(algorithms).map(([key,name])=><option value={key} key={key}>{name}</option>)}</select></label></div><div className="row"><button disabled={busy}>{busy?'Сохраняю…':'Сохранить настройки'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setDraft(resource.data);setNotice('');setError('');}}>Сбросить изменения</button></div></form>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>;
}
