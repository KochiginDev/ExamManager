import { useState } from 'react';
import { HelpTip } from './common';

/** Выбор прямых связей текущей задачи и поиск по названию. */
export function DependencyGroup({ title, help, choices, selected, otherSelected, onChange, canChoose }) {
  const [search, setSearch] = useState('');
  const shown = choices.filter(item => selected.includes(item.id) || item.name.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));
  const valid = ids => canChoose(ids);
  // Добавление задачи создаёт только прямую связь с текущей задачей.
  const candidates = new Map(shown.map(item => {
    if (selected.includes(item.id) || otherSelected.includes(item.id)) return [item.id, null];
    const next = [...selected, item.id];
    return [item.id, valid(next) ? next : null];
  }));
  return <section className="dependency-group stack">
    <div className="dependency-heading"><h3>{title} <HelpTip text={help}/> <small>{selected.length}</small></h3></div>
    <input type="search" aria-label={'Поиск: '+title} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}} value={search} onChange={event => setSearch(event.target.value)} placeholder="Найти задачу"/>
    {shown.length ? <div className="choice-list compact-choice-list" tabIndex={0} role="group" aria-label={title}>{shown.map(item => {
      const checked = selected.includes(item.id), opposite = otherSelected.includes(item.id), next = candidates.get(item.id);
      const unavailable = checked ? valid(selected) && !valid(selected.filter(id=>id!==item.id)) : (opposite || !next);
      return <label className={'check-option' + (unavailable ? ' unavailable-choice' : '')} key={item.id}>
        <input type="checkbox" checked={checked} disabled={unavailable} onChange={event => onChange(event.target.checked ? next : selected.filter(id => id !== item.id))}/>
        <span className="record-name" title={item.name}>{item.name}</span>
        {unavailable && <small title={opposite ? 'Уже выбрана в другом направлении' : 'Недопустимая связь: возможен цикл или нет прав'}>{opposite ? 'Другое направление' : 'Недоступна'}</small>}
      </label>;
    })}</div> : <small>Нет задач по текущим условиям.</small>}
  </section>;
}
