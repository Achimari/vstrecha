import { useState } from 'react';
import { api } from '../lib/api.ts';
import { navigate } from '../lib/router.tsx';
import { Icon } from '../ui/icons.tsx';

export function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = new URLSearchParams(location.search).get('next');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/login', { body: { password } });
      navigate(next?.startsWith('/') ? next : '/', true);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="center-screen">
      <form className="login" onSubmit={submit}>
        <span className="brand"><span className="brand-mark"><Icon name="lock" size={13} /></span>Встреча</span>
        <h1>Вход для ведущего</h1>
        <p className="muted">Участникам вход не нужен — они подключаются по QR-коду или коду встречи.</p>
        <label className="field"><span>Пароль ведущего</span>
          <input className="input" type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p style={{ color: '#ff8b7a' }}>{error}</p>}
        <button className="btn btn-primary btn-lg" disabled={!password || busy}>Войти</button>
        <p className="muted" style={{ fontSize: 12.5 }}>Пароль выводится в консоль при запуске сервера или задаётся переменной LEADER_PASSWORD.</p>
        <a className="muted" style={{ fontSize: 12.5 }} href="/join">Я участник — подключиться к встрече</a>
      </form>
    </div>
  );
}
