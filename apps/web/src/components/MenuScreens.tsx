'use client';

import { useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { sound } from '@/lib/sound';

export function SettingsScreen() {
  const lang = useGameStore((state) => state.lang);
  const setScreen = useGameStore((state) => state.setScreen);
  const [audio, setAudio] = useState(() => sound().getSettings());

  useEffect(() => {
    setAudio(sound().getSettings());
  }, []);

  const toggle = (key: 'music' | 'sound') => {
    const next = { ...audio, [key]: !audio[key] };
    setAudio(next);
    sound().setSettings({ [key]: next[key] });
    if (key === 'sound' && next.sound) sound().playSfx('turn');
  };

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        <h1 className="panelTitle">{tr(lang, 'settings')}</h1>
        <div className="settingsRow">
          <span>{tr(lang, 'music')}</span>
          <button className={`segBtn${audio.music ? ' on' : ''}`} onClick={() => toggle('music')}>
            {audio.music ? tr(lang, 'on') : tr(lang, 'off')}
          </button>
        </div>
        <div className="settingsRow">
          <span>{tr(lang, 'sound')}</span>
          <button className={`segBtn${audio.sound ? ' on' : ''}`} onClick={() => toggle('sound')}>
            {audio.sound ? tr(lang, 'on') : tr(lang, 'off')}
          </button>
        </div>
        <div className="settingsRow">
          <span>{tr(lang, 'background')}</span>
          <span className="dim">{tr(lang, 'snow')}</span>
        </div>
        <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
      </div>
    </main>
  );
}

export function ProfileScreen() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const setScreen = useGameStore((state) => state.setScreen);
  const ru = lang === 'ru';
  const [tg, setTg] = useState<{ id: number; username: string | null } | null | 'loading' | 'unavailable'>('loading');
  const [tgBot, setTgBot] = useState('');
  const [linkNote, setLinkNote] = useState('');

  useEffect(() => {
    if (!serverAuth) {
      setTg('unavailable');
      return;
    }
    fetch('/api/profile')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.user) {
          setTgBotState();
          // telegram link status comes with profile (see API below)
          setTg(data.user.telegram ? { id: data.user.telegram.id, username: data.user.telegram.username } : null);
        } else {
          setTg('unavailable');
        }
      })
      .catch(() => setTg('unavailable'));

    function setTgBotState() {
      fetch('/api/telegram/config')
        .then((response) => response.json())
        .then((config) => setTgBot(config?.enabled ? String(config.botUsername ?? '') : ''))
        .catch(() => setTgBot(''));
    }
  }, [serverAuth]);

  const openLinkWidget = () => {
    const bot = tgBot;
    const origin = window.location.origin;
    window.open(
      `https://oauth.telegram.org/auth?bot_id=&origin=${encodeURIComponent(origin)}&bot_username=${encodeURIComponent(bot)}&request_access=write&return_to=${encodeURIComponent(`${origin}/api/telegram/link-callback`)}`,
      'telegram-login',
      'width=500,height=600,menubar=no,toolbar=no',
    );
    setLinkNote(ru ? 'После подтверждения в окне Telegram обнови профиль' : 'After confirming in the Telegram window, refresh the profile');
  };

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        <h1 className="panelTitle">{tr(lang, 'profile')}</h1>
        <div className="settingsRow"><span>{tr(lang, 'username')}</span><span>{user?.username ?? '—'}</span></div>
        <div className="settingsRow"><span>Role</span><span>{user?.role ?? '—'}</span></div>
        <div className="settingsRow">
          <span>Telegram</span>
          {tg === 'loading' && <span className="dim">…</span>}
          {tg === 'unavailable' && <span className="dim">—</span>}
          {tg && typeof tg === 'object' && <span className="tgLinked">✓ @{tg.username ?? tg.id}</span>}
          {tg === null && tgBot && (
            <button className="segBtn" onClick={openLinkWidget}>{ru ? 'Привязать' : 'Link'}</button>
          )}
          {tg === null && !tgBot && <span className="dim">{ru ? 'бот не настроен' : 'bot not configured'}</span>}
        </div>
        {linkNote && <div className="demoNote">{linkNote}</div>}
        <div className="settingsRow dim"><span>WIP</span><span>{ru ? 'статистика появится позже' : 'stats coming later'}</span></div>
        <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
      </div>
    </main>
  );
}
