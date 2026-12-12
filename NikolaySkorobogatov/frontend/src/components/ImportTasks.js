import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { HelpTip } from './common';

/** Генерирует примеры CSV и JSON, включая необязательные связи. */
export function importExample(format, admin, ownerId, withLinks) {
  const common = admin ? {ownerUserId:ownerId || 1} : {};
  const items = [{...common,name:'Подготовить отчёт',description:'Собрать результаты',priority:5,deadline:'2026-12-20T18:00:00+03:00',estimatedDurationMinutes:90}, {...common,name:'Проверить отчёт',description:null,priority:7,deadline:null,estimatedDurationMinutes:null}];
  if (withLinks) {items[0].taskKey='report';items[0].dependencyKeys=[];items[1].taskKey='review';items[1].dependencyKeys=['report'];}
  if (format==='json') return JSON.stringify(items,null,2);
  return Object.keys(items[0]).join(',')+'\n'+items.map(item=>Object.values(item).map(value=>value==null?'':Array.isArray(value)?value.join(';'):typeof value==='number'?String(value):'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\n');
}

/** Выбирает файл, показывает примеры и отправляет импорт через multipart/form-data. */
export function ImportTasks({onImported,compact=false,admin=false,currentUserId}) {
  const [open,setOpen]=useState(false),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [withLinks,setWithLinks]=useState(false),[exampleFormat,setExampleFormat]=useState('');const exampleOwnerId=currentUserId;const inputRef=useRef(null),dialogRef=useRef(null);
  useEffect(()=>{if(!open)return;const dialog=dialogRef.current;dialog.showModal();return()=>dialog.close();},[open]);
  // Закрывает окно и очищает выбранный файл, если импорт не выполняется.
  function close(){if(busy)return;setOpen(false);setFile(null);setError('');}
  // Проверяет расширение и непустой размер файла.
  function select(e){const chosen=e.target.files?.[0];e.target.value='';if(!chosen)return;setError('');setFile(null);if(!/\.(csv|json)$/i.test(chosen.name)){setError('Поддерживаются только файлы CSV и JSON.');return;}if(!chosen.size){setError('Файл не должен быть пустым.');return;}setFile(chosen);}
  // Передаёт выбранный файл серверу и обновляет список после ответа.
  async function submit(){if(!file||busy)return;setBusy(true);setError('');try{const data=new FormData();data.append('file',file);await api(admin?'/admin/tasks/import':'/tasks/import','POST',data);setFile(null);setOpen(false);try{await onImported();}catch(err){setError('Импорт выполнен, но обновить список не удалось: '+err.message);}}catch(err){setError(err.message.replace(/ISO 8601 с часовым поясом/g,'вида 2026-12-20T18:00:00+03:00'));}finally{setBusy(false);}}
  return <div className={'import-control'+(compact?' compact':'')}><button type="button" className="secondary" disabled={busy} onClick={()=>{setOpen(true);setError('');}}>Загрузить CSV / JSON</button>{!open&&error&&<p role="alert">{error}</p>}{open&&<dialog ref={dialogRef} className="panel link-dialog import-dialog" aria-labelledby="import-title" onCancel={e=>{e.preventDefault();close();}}><div className="stack"><div className="import-dialog-heading"><h2 id="import-title">Импорт задач</h2><HelpTip text={'Сохраните поля из примера. Название и приоритет обязательны. Пустые значения: null в JSON, пустая ячейка в CSV. Срок — как в примере, длительность — в минутах.' + (admin ? ' ownerUserId — ID владельца задачи; замените ID из примера на нужный.' : '') + (withLinks ? ' taskKey — ключ задачи; dependencyKeys — ключи предшественников (через ; в CSV).' : '')}/></div><input ref={inputRef} type="file" accept=".csv,.json" onChange={select} hidden/><div className="import-file-row"><button type="button" className="secondary" disabled={busy} onClick={()=>inputRef.current?.click()}>{file?'Заменить файл':'Выбрать файл'}</button><small>{file?.name||'Файл не выбран'}</small></div><div className="import-format import-examples"><label className="check-option"><input type="checkbox" checked={withLinks} onChange={e=>setWithLinks(e.target.checked)}/>Пример со связями задач</label><div className="row import-example-tabs">{['csv','json'].map(format=><button key={format} type="button" className="secondary" aria-expanded={exampleFormat===format} onClick={()=>setExampleFormat(old=>old===format?'':format)}>Пример {format.toUpperCase()} {exampleFormat===format?'▴':'▾'}</button>)}</div>{exampleFormat&&<pre className="import-example"><code>{importExample(exampleFormat,admin,exampleOwnerId,withLinks)}</code></pre>}</div>{error&&<p role="alert" className="import-error">{error}</p>}<div className="row"><button disabled={busy||!file} onClick={submit}>{busy?'Загружаю…':'Импортировать'}</button><button className="secondary" disabled={busy} onClick={close}>Отмена</button></div></div></dialog>}</div>;
}
