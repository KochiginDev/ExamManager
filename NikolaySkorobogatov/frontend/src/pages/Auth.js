import { useState } from 'react';
import { api } from '../api/client';
import { BrandLogo } from '../components/common';
import { invalidCredentialsMessage } from '../utils/taskFields';

/** Формы входа и регистрации, клиентская проверка и передача аккаунта в App. */
export function Auth({ onLogin, onDemo, register, onSwitch, sessionError }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Проверяет форму, регистрирует аккаунт при необходимости и выполняет вход.
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { username: form.get('username').trim(), password: form.get('password') };
    setError('');
    if (!register && (!credentials.username || !credentials.password.trim())) {
      setError(invalidCredentialsMessage);
      return;
    }
    if (register && !/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9])[\x21-\x7E]{8,32}$/.test(credentials.password)) {
      setError('Пароль должен содержать 8–32 символа: большую и маленькую английские буквы, цифру и специальный символ. Без пробелов.'); return;
    }
    setBusy(true);
    let registered = false;
    try {
      // Регистрация создаёт учётную запись. Сессию открывает отдельный запрос входа.
      if (register) {
        const account = await api('/auth/register', 'POST', credentials);
        registered = true;
        if (!account?.id || !account.username) throw new Error('Сервер не вернул данные созданного аккаунта.');
      }
      onLogin(await api('/auth/login', 'POST', credentials));
    } catch (err) {
      const loginFailed = !register || registered;
      const invalidCredentials = loginFailed && (err.status === 400 || err.status === 401 || err.code === 'INVALID_CREDENTIALS');
      const message = invalidCredentials ? invalidCredentialsMessage : err.message;
      if (registered) onSwitch(false, true);
      setError(registered ? 'Аккаунт создан. Попробуй войти вручную. ' + message : message);
    } finally {
      setBusy(false);
    }
  }

  // Ограничения создания учётной записи не применяются к форме входа.
  const usernameRules = register ? { required: true, maxLength: 50, pattern: '[A-Za-z0-9._\\-]+' } : {};
  const passwordRules = register ? { required: true, minLength: 8, maxLength: 32 } : {};

  return <main className="auth">
    <section className="preparation-hero auth-intro stack">
      <strong className="app-brand"><BrandLogo /><span>ExamManager</span></strong>
      <h1>Подготовка к сессии <em>по дням</em></h1>
      <p>Добавьте экзамены и темы. Планировщик распределит занятия по срокам, приоритету и доступному времени.</p>
      <button type="button" className="next-exam" onClick={onDemo}>Посмотреть пример расписания</button>
    </section>
    <form className="panel stack" onSubmit={submit} noValidate={!register}>
    <h2>{register ? 'Регистрация' : 'Вход'}</h2>
    <label>Логин<input name="username" autoComplete="username" {...usernameRules} /></label>
    <label>{register ? 'Пароль' : 'Пароль или код доступа'}<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} {...passwordRules} aria-describedby={register ? 'registration-password-hint' : undefined} />
      {register && <small id="registration-password-hint">8–32 символа: заглавная и строчная английские буквы, цифра и спецсимвол; без пробелов.</small>}
    </label>
    {(error || sessionError) && <p role="alert">{error || sessionError}</p>}
    <button disabled={busy}>{register ? 'Создать аккаунт и войти' : 'Войти'}</button>
    <button disabled={busy} type="button" className="secondary" onClick={() => { setError(''); onSwitch(!register); }}>
      {register ? 'Уже есть аккаунт' : 'Зарегистрироваться'}
    </button>
    </form>
  </main>;
}
