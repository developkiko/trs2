'use client';

import { useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import TgLoginButton from './TgLoginButton';

export default function LoginScreen() {
  const lang = useGameStore((state) => state.lang);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const siteSettings = useGameStore((state) => state.siteSettings);
  const login = useGameStore((state) => state.login);
  const loginServer = useGameStore((state) => state.loginServer);
  const registerServer = useGameStore((state) => state.registerServer);
  const refreshSiteSettings = useGameStore((state) => state.refreshSiteSettings);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgBot, setTgBot] = useState('');
  const registrationClosed = serverAuth && !siteSettings.registrationOpen;

  useEffect(() => {
    void refreshSiteSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // if the admin closed registration while the register form is open, fall back to sign-in
  useEffect(() => {
    if (registrationClosed) setMode('login');
  }, [registrationClosed]);

  useEffect(() => {
    if (!serverAuth) return;
    fetch('/api/telegram/config')
      .then((response) => response.json())
      .then((config) => {
        setTgEnabled(Boolean(config?.enabled));
        setTgBot(String(config?.botUsername ?? ''));
      })
      .catch(() => setTgEnabled(false));
  }, [serverAuth]);

  const submit = async () => {
    setError('');
    if (!serverAuth) {
      if (!login(username, password)) setError(tr(lang, 'wrongCredentials'));
      return;
    }
    setBusy(true);
    const result = mode === 'login'
      ? await loginServer(username.trim(), password)
      : await registerServer(username.trim(), password);
    setBusy(false);
    if (!result.ok) {
      const messages: Record<string, string> = {
        'invalid-credentials': lang === 'ru' ? 'Неверный логин или пароль' : 'Invalid login or password',
        'username-taken': lang === 'ru' ? 'Логин занят' : 'Username is taken',
        'registration-closed': lang === 'ru' ? 'Регистрация закрыта администратором' : 'Registration is closed by the administrator',
        network: lang === 'ru' ? 'Сеть недоступна' : 'Network error',
      };
      const raw = result.error ?? '';
      setError(messages[raw] ?? (lang === 'ru' ? `Ошибка: ${raw}` : `Error: ${raw}`));
    }
  };

  return (
    <main className="menuShell">
      <div className="panel authPanel">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="brandLogo" src="/assets/images/branding/logo.png" alt="The Real Skirmish" />
        <h1 className="brandTitle">The Real Skirmish</h1>
        <p className="brandSubtitle">Ancient Empires II · Skirmish Remake</p>
        {serverAuth && mode === 'register' && (
          <p className="brandSubtitle">{lang === 'ru' ? 'Регистрация (3-20 символов)' : 'Register (3-20 chars)'}</p>
        )}
        <label className="fieldLabel">
          {tr(lang, 'username')}
          <input
            className="fieldInput"
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && submit()}
          />
        </label>
        <label className="fieldLabel">
          {tr(lang, 'password')}
          <input
            className="fieldInput"
            type="password"
            value={password}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && submit()}
          />
        </label>
        {error && <div className="loginError">{error}</div>}
        <button className="menuButton" onClick={submit} disabled={busy || !username || !password}>
          {busy ? '…' : mode === 'login' ? tr(lang, 'login') : (lang === 'ru' ? 'Создать аккаунт' : 'Create account')}
        </button>
        {serverAuth && !registrationClosed && (
          <button
            className="authSwitch"
            onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
          >
            {mode === 'login'
              ? (lang === 'ru' ? 'Нет аккаунта? Зарегистрироваться' : 'No account? Register')
              : (lang === 'ru' ? 'Уже есть аккаунт? Войти' : 'Have an account? Sign in')}
          </button>
        )}
        {registrationClosed && (
          <p className="demoNote">{lang === 'ru' ? 'Регистрация закрыта администратором' : 'Registration is closed by the administrator'}</p>
        )}
        {!serverAuth && (
          <p className="demoNote">{lang === 'ru' ? 'Демо-режим (БД не подключена)' : 'Demo mode (no database)'}</p>
        )}
        {serverAuth && tgEnabled && tgBot && (
          <>
            <div className="tgDivider"><span>или</span></div>
            <TgLoginButton bot={tgBot} authPath="/api/telegram/callback" />
          </>
        )}
        <button className="langButton" onClick={() => useGameStore.getState().setLang(lang === 'ru' ? 'en' : 'ru')}>
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </div>
    </main>
  );
}
