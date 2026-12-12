import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** Загружает административный ресурс с отменой запроса и повторным чтением. */
export function useAdminResource(path, revision=0) {
  const [data,setData] = useState(null), [error,setError] = useState('');
  const [reload,setReload] = useState(0);
  useEffect(()=>{
    const controller=new AbortController();setData(null);setError('');
    api(path,'GET',undefined,controller.signal).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(err=>{if(!controller.signal.aborted)setError(err.message);});
    return ()=>controller.abort();
  },[path,revision,reload]);
  return {data,error,refresh:()=>setReload(n=>n+1)};
}

/** Выводит состояние загрузки или ошибку с повторной попыткой. */
export function ResourceStatus({resource}) {
  return resource.error ? <div className="row"><p role="alert">{resource.error}</p><button type="button" className="secondary" onClick={resource.refresh}>Повторить загрузку</button></div> : <p role="status">Загрузка…</p>;
}
