import { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { StudyDemo } from './components/StudySchedule';
import { Auth } from './pages/Auth';
import { Workspace } from './pages/Workspace';
import { AdminConsole } from './pages/admin/AdminConsole';
import { adminPageKey, adminPaths, resolvePage, workspacePaths } from './utils/routes';
import './App.css';

/** Корневой компонент: сессия, маршрутизация, выход и выбор рабочей области. */
export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pathname, setPathname] = useState(() => window.location.pathname);

  // Изменяет адрес браузера и синхронизирует состояние маршрута.
  const navigate = useCallback((path, replace = false, state = null) => {
    if (window.location.pathname !== path) {
      if (replace) window.history.replaceState(state, '', path);
      else window.history.pushState(state, '', path);
    }
    setPathname(path);
  }, []);

  useEffect(() => {
    const readPath = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', readPath);
    return () => window.removeEventListener('popstate', readPath);
  }, []);

  const page = resolvePage(pathname, user);
  const adminPage = user?.role==='ADMIN' ? adminPageKey(page) : null;
  const changeTab = (key,id) => navigate(key==='adminTasks' && id ? adminPaths.adminTasks+'/'+id : adminPaths[key] || workspacePaths[key] || workspacePaths.tasks);
  function openTask(id) {
    if (id) {
      const fromPreparation = [workspacePaths.today, workspacePaths.calendar, workspacePaths.exams].includes(page);
      navigate(workspacePaths.tasks + '/' + id, false, fromPreparation ? { fromPreparation: true } : null);
    } else if (window.history.state?.fromPreparation) {
      window.history.back();
    } else {
      navigate(workspacePaths.tasks);
    }
  }
  useEffect(() => {
    if (ready && pathname !== page) navigate(page, true);
  }, [ready, pathname, page, navigate]);

  useEffect(() => {
    api('/auth/me').then(setUser).catch(err => {
      if (err.status !== 401) setError(err.message);
    }).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const expired = () => { setUser(null); navigate('/login', true); };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [navigate]);
  // Завершает сессию и возвращает пользователя на форму входа.
  async function logout() {
    try { await api('/auth/logout', 'POST'); setUser(null); navigate('/login', true); }
    catch (err) {
      if (err.status === 401) { setUser(null); navigate('/login', true); }
      else setError(err.message);
    }
  }
  if (page === '/demo') return <StudyDemo onBack={() => navigate(user ? '/today' : '/login')} />;
  if (!ready) return <p className="workspace">Проверяю вход…</p>;
  return <>{user && error && <div className="workspace"><p role="alert">{error}</p></div>}
    {user
      ? adminPage==='adminTasks' ? <Workspace key={'admin-tasks-'+page} user={user} onLogout={logout} tab="tasks" adminArea initialAdminUserId={page.match(/^\/admin\/tasks\/([1-9]\d*)$/)?.[1]||''} onTabChange={changeTab} onTaskRoute={()=>{}}/> : adminPage ? <AdminConsole key={adminPage} user={user} tab={adminPage} onTabChange={changeTab} onLogout={logout}/> : <Workspace key={user.id} user={user} onLogout={logout}
          tab={Object.keys(workspacePaths).find(key => workspacePaths[key] === page) || 'tasks'}
          routeTaskId={page.match(/^\/tasks\/([1-9]\d*)$/)?.[1]}
          onTaskRoute={openTask}
          onTabChange={changeTab} />
      : <Auth register={page === '/register'}
          sessionError={error}
          onDemo={() => navigate('/demo')}
          onSwitch={(register, replace) => navigate(register ? '/register' : '/login', replace)}
          onLogin={account => { setError(''); setUser(account); }} />}
  </>;
}
