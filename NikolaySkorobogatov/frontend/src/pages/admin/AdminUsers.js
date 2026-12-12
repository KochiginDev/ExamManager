import { useState } from 'react';
import { api } from '../../api/client';
import { ConfirmDialog } from '../../components/common';
import { ResourceStatus, useAdminResource } from '../../hooks/useAdminResource';

const usersPath = '/admin/users';

function generateAccessCode() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(15));
  return 'Aa1!' + window.btoa(String.fromCharCode(...bytes));
}

export function AdminUsers({ user, onTabChange }) {
  const resource = useAdminResource(usersPath);
  const features = useAdminResource(usersPath + '/access-capabilities').data;
  const managed = features?.manageAccess === true;
  const invitations = managed && features?.emailInvitations === true;
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [issued, setIssued] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const query = search.trim().toLocaleLowerCase('ru');
  const rows = (resource.data || []).filter(item => [item.username, item.displayName, item.email]
    .some(value => value?.toLocaleLowerCase('ru').includes(query)));

  function clearFeedback() {
    setNotice('');
    setError('');
  }

  async function sendInvitation(item) {
    try {
      await api(`${usersPath}/${item.id}/invitation`, 'POST');
      setNotice(`Письмо для ${item.email} принято к отправке.`);
    } catch (failure) {
      setError(`Письмо для ${item.email} не удалось отправить. ${failure.message}`);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const username = fields.get('username').trim();
    if (!/^[A-Za-z0-9._-]+$/.test(username)) {
      setError('Логин может содержать английские буквы, цифры, точку, дефис и подчёркивание.');
      return;
    }
    clearFeedback();
    setBusy(true);
    let created;
    try {
      const profile = managed ? { displayName: fields.get('displayName')?.trim() || null, email: fields.get('email')?.trim() || null } : {};
      if (form.id) {
        await api(`${usersPath}/${form.id}/profile`, 'PUT', { username, ...profile });
        setNotice('Данные пользователя сохранены.');
      } else {
        const generated = fields.has('generateCode');
        const password = generated ? generateAccessCode() : fields.get('password');
        created = await api(usersPath, 'POST', { username, password, ...profile });
        if (generated) setIssued({ username, code: password });
        if (!created?.id) {
          setForm(null);
          resource.refresh();
          setError('Сервер не вернул идентификатор аккаунта. Проверьте список пользователей.');
          return;
        }
        if (fields.get('role') === 'ADMIN' && created.role !== 'ADMIN') {
          await api(`${usersPath}/${created.id}/role`, 'PUT', { role: 'ADMIN' });
        }
        setNotice(`Аккаунт «${username}» создан.`);
        if (invitations && profile.email && fields.has('sendInvitation')) {
          await sendInvitation({ id: created.id, email: profile.email });
        }
      }
      setForm(null);
      resource.refresh();
    } catch (failure) {
      if (created) {
        setForm(null);
        resource.refresh();
        setError('Аккаунт создан, но роль не обновилась. Назначьте её в таблице. ' + failure.message);
      } else setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function changeRole(item, role) {
    if (busy || item.id === user.id || item.role === role) return;
    setConfirmation({
      title: 'Изменение роли',
      message: `Назначить пользователю «${item.username}» роль «${role === 'ADMIN' ? 'Администратор' : 'Пользователь'}»?`,
      label: 'Назначить',
      run: () => api(`${usersPath}/${item.id}/role`, 'PUT', { role }),
      notice: 'Роль пользователя обновлена.',
    });
  }

  function changeAccess(item) {
    const blocked = !item.blocked;
    setConfirmation({
      title: blocked ? 'Блокировка доступа' : 'Восстановление доступа',
      message: `${blocked ? 'Отключить' : 'Восстановить'} вход для пользователя «${item.username}»?`,
      label: blocked ? 'Заблокировать' : 'Восстановить',
      run: () => api(`${usersPath}/${item.id}/access`, 'PUT', { blocked }),
      notice: blocked ? 'Доступ заблокирован.' : 'Доступ восстановлен.',
    });
  }

  function replaceCode(item) {
    setConfirmation({
      title: 'Перевыпуск кода',
      message: `Перевыпустить код доступа пользователя «${item.username}»? Старый код перестанет действовать.`,
      label: 'Перевыпустить',
      run: async () => {
        const code = generateAccessCode();
        await api(`${usersPath}/${item.id}/code`, 'PUT', { password: code });
        setIssued({ username: item.username, code });
      },
      notice: 'Код доступа обновлён.',
    });
  }

  function remove(item) {
    setConfirmation({
      title: 'Удаление пользователя',
      message: `Удалить аккаунт «${item.username}»? Данные аккаунта и личные теги будут удалены. Действие необратимо.`,
      label: 'Удалить',
      run: async () => {
        try { await api(`${usersPath}/${item.id}`, 'DELETE'); }
        catch (failure) {
          if (failure.status === 409) throw new Error('Пользователь связан с задачами. Сначала удалите принадлежащие ему тестовые задачи или снимите участие.');
          throw failure;
        }
      },
      notice: 'Аккаунт удалён.',
    });
  }

  async function resend(item) {
    if (busy) return;
    clearFeedback();
    setBusy(true);
    try { await sendInvitation(item); }
    finally { setBusy(false); }
  }

  return <div className="stack">
    <div className="row heading">
      <h1>Пользователи <span className="task-total" aria-label={'Показано пользователей: ' + rows.length}>{rows.length}</span></h1>
      <button type="button" disabled={busy} onClick={() => { setForm(form ? null : {}); setIssued(null); clearFeedback(); }}>
        {form ? 'Закрыть форму' : '+ Создать пользователя'}
      </button>
    </div>
    {form && <AccountForm key={form.id ?? 'new'} item={form} managed={managed} invitations={invitations} busy={busy} onSubmit={submit} />}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {issued && <IssuedCode key={issued.code} issued={issued} onClose={() => setIssued(null)} />}
    <input type="search" maxLength={120} aria-label="Поиск пользователей" placeholder={managed ? 'Имя, логин или email' : 'Поиск по логину'}
      value={search} onChange={event => setSearch(event.target.value)} />
    {resource.data === null ? <ResourceStatus resource={resource} /> : <>
      <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th>Логин</th><th>ID</th><th>Роль</th>{managed && <th>Доступ</th>}<th>Действия</th></tr></thead>
        <tbody>{rows.map(item => <tr key={item.id}>
          <td><strong>{item.username}</strong>{item.id === user.id && <small> · Вы</small>}
            {managed && (item.displayName || item.email) && <div><small>{[item.displayName, item.email].filter(Boolean).join(' · ')}</small></div>}
          </td>
          <td>{item.id}</td>
          <td><select aria-label={'Роль пользователя ' + item.username} value={item.role} disabled={busy || item.id === user.id}
            onChange={event => changeRole(item, event.target.value)}>
            <option value="USER">Пользователь</option><option value="ADMIN">Администратор</option>
          </select></td>
          {managed && <td>{item.blocked ? 'Заблокирован' : 'Активен'}</td>}
          <td><div className="row">
            <button type="button" className="secondary" onClick={() => onTabChange('adminTasks', item.id)}>Задачи</button>
            {managed && <>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setForm(item); setIssued(null); clearFeedback(); }}>Изменить</button>
              <button type="button" className="secondary" disabled={busy || item.id === user.id} onClick={() => changeAccess(item)}>
                {item.blocked ? 'Восстановить доступ' : 'Заблокировать'}
              </button>
              <button type="button" className="secondary" disabled={busy || item.id === user.id} onClick={() => replaceCode(item)}>Перевыпустить код</button>
            </>}
            {invitations && item.email && !item.blocked && <button type="button" className="secondary" disabled={busy}
              onClick={() => resend(item)}>Отправить приглашение</button>}
            <button type="button" className="danger-action" disabled={busy || item.id === user.id} onClick={() => remove(item)}>Удалить</button>
          </div></td>
        </tr>)}</tbody>
      </table></div>
      {rows.length === 0 && <p>Пользователи не найдены.</p>}
    </>}
    {confirmation && <ConfirmDialog title={confirmation.title} message={confirmation.message} confirmLabel={confirmation.label}
      pendingLabel="Сохраняю…" onClose={() => setConfirmation(null)} onConfirm={async () => {
        clearFeedback();
        await confirmation.run();
        setNotice(confirmation.notice);
        resource.refresh();
      }} />}
  </div>;
}

function AccountForm({ item, managed, invitations, busy, onSubmit }) {
  const [generated, setGenerated] = useState(true);
  return <form className="box stack" onSubmit={onSubmit}>
    <h2>{item.id ? `Редактирование аккаунта «${item.username}»` : 'Новый пользователь'}</h2>
    <div className="admin-fields">
      <label>Логин<input name="username" maxLength={50} required autoComplete="off" defaultValue={item.username} /></label>
      {managed && <>
        <label>Имя<input name="displayName" maxLength={120} defaultValue={item.displayName || ''} /></label>
        <label>Электронная почта<input name="email" type="email" maxLength={254} defaultValue={item.email || ''} /></label>
      </>}
      {!item.id && <>
        <label>Роль<select name="role" defaultValue="USER"><option value="USER">Пользователь</option><option value="ADMIN">Администратор</option></select></label>
        {!generated && <label>Пароль<input name="password" type="password" minLength={8} maxLength={32} required autoComplete="new-password" /></label>}
      </>}
    </div>
    {!item.id && <>
      <label className="check-option"><input type="checkbox" name="generateCode" checked={generated} onChange={event => setGenerated(event.target.checked)} />Сгенерировать персональный код доступа</label>
      {!generated && <small>8–32 символа: английские буквы обоих регистров, цифра и спецсимвол без пробелов.</small>}
      {invitations && <label className="check-option"><input type="checkbox" name="sendInvitation" defaultChecked />Отправить приглашение, если указана почта</label>}
    </>}
    <div className="row"><button type="submit" disabled={busy}>{busy ? 'Сохраняю…' : item.id ? 'Сохранить' : 'Создать аккаунт'}</button></div>
  </form>;
}

function IssuedCode({ issued, onClose }) {
  const [copied, setCopied] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied('Код скопирован.');
    } catch {
      setCopied('Выделите и скопируйте код из поля.');
    }
  }
  return <section className="box stack">
    <h2>Код доступа для {issued.username}</h2>
    <p>Скопируйте код перед закрытием. Он понадобится пользователю для входа.</p>
    <div className="access-code">
      <input aria-label="Код доступа" readOnly value={issued.code} onFocus={event => event.currentTarget.select()} />
      <button type="button" className="secondary" onClick={copy}>Скопировать</button>
      <button type="button" className="secondary" onClick={onClose}>Скрыть код</button>
    </div>
    {copied && <p role="status">{copied}</p>}
  </section>;
}
