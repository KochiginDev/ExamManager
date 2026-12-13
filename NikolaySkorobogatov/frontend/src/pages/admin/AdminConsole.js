import { BrandLogo } from '../../components/common';
import { AdminNavigation } from '../../components/admin/AdminNavigation';
import { AdminAlgorithms } from './AdminAlgorithms';
import { AdminStatistics } from './AdminStatistics';
import { AdminTags } from './AdminTags';
import { AdminUsers } from './AdminUsers';
import { adminTitles } from '../../utils/routes';

/** Выбирает административную страницу и отображает общую навигацию. */
export function AdminConsole({user,tab,onTabChange,onLogout}) {
  return <main className="workspace stack admin-workspace"><header className="row workspace-header"><strong className="app-brand"><BrandLogo size={32}/><span>ExamManager</span></strong><span className="workspace-account">{user.username} · Администратор</span><button className="secondary" onClick={onLogout}>Выйти</button></header><AdminNavigation tab={tab} onTabChange={onTabChange}/><section className="panel stack">{tab==='adminUsers'?<AdminUsers user={user} onTabChange={onTabChange}/>:tab==='adminTags'?<AdminTags/>:tab==='adminStats'?<AdminStatistics/>:tab==='adminAlgorithms'?<AdminAlgorithms/>:<><h1>{tab==='admin'?'Администрирование':adminTitles[tab]}</h1>{tab==='admin'?<div className="admin-dashboard">{[['adminUsers','Аккаунты и доступ'],['adminTasks','Задачи всей системы'],['adminTags','Теги и их владельцы'],['adminStats','Показатели системы'],['adminAlgorithms','Общие настройки алгоритмов']].map(([key,description])=><button type="button" className="secondary admin-tile" key={key} onClick={()=>onTabChange(key)}><strong>{adminTitles[key]}</strong><small>{description}</small><span aria-hidden="true">→</span></button>)}</div>:null}</>}</section></main>;
}
