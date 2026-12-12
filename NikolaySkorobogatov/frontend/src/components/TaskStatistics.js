import { statuses } from '../utils/taskFields';

/** Цвета шкалы распределения задач по приоритетам. */
export const priorityColors = ['#475569','#0369a1','#087f8c','#0c7665','#3f7627','#697b14','#967013','#ad5d16','#b84026','#ad2844','#7d204f'];

/** Отображает числовые показатели и распределение приоритетов. */
export function TaskStatistics({ data }) {
  const distribution = Object.entries(data.priorityDistribution || {}).map(([priority,count]) => ({ priority:Number(priority), count:Number(count) })).filter(item => item.count > 0).sort((a,b) => b.priority-a.priority);
  const total = distribution.reduce((sum,item) => sum + item.count,0);
  return <>
    <dl className="statistics-summary"><div><dt>Всего задач</dt><dd>{data.total}</dd></div>
      {Object.entries(statuses).map(([status,title]) => <div key={status} className={'task-status-' + status}><dt>{title}</dt><dd>{data[status]}</dd></div>)}
      <div><dt>Не выполнено</dt><dd>{data.started + data.planned}</dd></div>
    </dl>
    <section className="priority-distribution stack" aria-labelledby="distribution-heading"><h2 id="distribution-heading">Распределение по приоритетам</h2>
      {total ? <><div className="priority-bar" role="group" aria-label="Распределение по приоритетам">{distribution.map(({priority,count}) => {
        const percentage = (count / total * 100).toLocaleString('ru-RU',{maximumFractionDigits:1});
        const title = 'Приоритет ' + priority + ': ' + count + ' задач (' + percentage + '%)';
        return <div key={priority} className="priority-segment" style={{flex:count,background:priorityColors[priority] || '#475569'}} tabIndex={0} aria-label={title} title={title}><span className="priority-tip">{title}</span></div>;
      })}</div><div className="priority-legend">{distribution.map(({priority,count}) => <div className="priority-legend-item" key={priority} title={count+' задач'}><span className="priority-swatch" style={{background:priorityColors[priority] || '#475569'}}/><span>Приоритет {priority}</span><small>{(count/total*100).toLocaleString('ru-RU',{maximumFractionDigits:1})}%</small></div>)}</div></> : <p>Пока нет задач для статистики.</p>}
    </section>
  </>;
}
