import { TaskStatistics } from '../../components/TaskStatistics';
import { ResourceStatus, useAdminResource } from '../../hooks/useAdminResource';

/** Загружает общую статистику и передаёт показатели компоненту TaskStatistics. */
export function AdminStatistics(){
  const resource=useAdminResource('/admin/statistics');
  return <div className="stack"><div className="row heading"><h1>Общая статистика</h1><button type="button" className="secondary" onClick={resource.refresh}>Обновить</button></div>{resource.data===null?<ResourceStatus resource={resource}/>:<><dl className="statistics-summary"><div><dt>Пользователи</dt><dd>{resource.data.users}</dd></div></dl><TaskStatistics data={resource.data.tasks}/></>}</div>;
}
