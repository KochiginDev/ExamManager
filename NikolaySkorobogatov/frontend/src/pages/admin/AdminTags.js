import { useState } from 'react';
import { ResourceStatus, useAdminResource } from '../../hooks/useAdminResource';
import { isSystemTag } from '../../utils/taskFields';

/** Показывает общий справочник тегов и поиск. */
export function AdminTags(){
  const resource=useAdminResource('/admin/tags');const [query,setQuery]=useState('');
  const rows=(resource.data||[]).filter(tag=>[tag.name,tag.ownerUsername||'Системный'].some(value=>value.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))));
  return <div className="stack"><h1>Все теги <span className="task-total" aria-label={'Показано тегов: '+rows.length} title="Показано тегов">{rows.length}</span></h1><div className="admin-tag-search"><input type="search" aria-label="Поиск по тегу или владельцу" placeholder="Название или владелец" value={query} onChange={e=>setQuery(e.target.value)}/></div>{resource.data===null?<ResourceStatus resource={resource}/>:<><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Тег</th><th>Владелец</th><th>Тип</th></tr></thead><tbody>{rows.map(tag=><tr key={tag.id}><td><span className="tag">{tag.name}</span></td><td>{tag.ownerUsername||'—'}</td><td>{isSystemTag(tag)?'Системный · неизменяемый':'Пользовательский'}</td></tr>)}</tbody></table></div>{!rows.length&&<p>Теги не найдены.</p>}</>}<small>Общий справочник доступен для просмотра. Собственные теги можно изменить во вкладке «Теги» личного кабинета.</small></div>;
}
