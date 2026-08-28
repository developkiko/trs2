'use client';

import { useEffect, useRef, useState } from 'react';
import SettingsPanel from '@/components/SettingsPanel';
import FriendsPanel, { Avatar } from '@/components/FriendsPanel';
import { tr, useGameStore } from '@/lib/gameStore';
import { sound } from '@/lib/sound';

export function SettingsScreen() {
  const lang = useGameStore((state) => state.lang);
  const setScreen = useGameStore((state) => state.setScreen);

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        <h1 className="panelTitle">{tr(lang, 'settings')}</h1>
        <SettingsPanel compact />
        <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
      </div>
    </main>
  );
}

interface ProfileData {
  user: { id: string; username: string; displayName: string | null; role: string; createdAt: string; avatar: string | null; telegram: { id: number; username: string | null } | null };
  stats: { wins: number; losses: number; finished: number };
  mapCount: number;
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
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [avatarNote, setAvatarNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!serverAuth) {
      setTg('unavailable');
      return;
    }
    fetch('/api/profile')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.user) {
          setProfile(data as ProfileData);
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

  const uploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    setAvatarNote('');
    try {
      const { fileToAvatarDataUrl } = await import('@/components/FriendsPanel');
      const dataUrl = await fileToAvatarDataUrl(file);
      const response = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: dataUrl }),
      });
      if (response.ok) {
        setAvatarNote(ru ? 'Аватар обновлён' : 'Avatar updated');
        setProfile((prev) => (prev ? { ...prev, user: { ...prev.user, avatar: dataUrl } } : prev));
      } else {
        const payload = await response.json().catch(() => ({}));
        setAvatarNote(`✗ ${payload?.error ?? response.status}`);
      }
    } catch {
      setAvatarNote(ru ? '✗ не удалось обработать картинку' : '✗ could not process the image');
    }
  };

  const removeAvatar = async () => {
    const response = await fetch('/api/profile', { method: 'DELETE' });
    if (response.ok) {
      setAvatarNote(ru ? 'Аватар удалён' : 'Avatar removed');
      setProfile((prev) => (prev ? { ...prev, user: { ...prev.user, avatar: null } } : prev));
    }
  };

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

  const stats = profile?.stats;

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        <h1 className="panelTitle">{tr(lang, 'profile')}</h1>
        <div className="profileHead">
          <Avatar src={profile?.user.avatar ?? null} name={user?.username ?? '?'} size={56} />
          <div className="profileHeadName">
            <div className="profileUsername">{user?.username ?? '—'}</div>
            <div className="dim">{user?.role ?? '—'}{profile ? ` · ${new Date(profile.user.createdAt).toLocaleDateString()}` : ''}</div>
          </div>
        </div>
        {serverAuth && (
          <div className="friendRow">
            <span className="dim">{ru ? 'Аватар' : 'Avatar'}</span>
            <span className="friendActions">
              <button className="segBtn" onClick={() => fileRef.current?.click()} disabled={!serverAuth}>{ru ? 'загрузить' : 'upload'}</button>
              {profile?.user.avatar && (
                <button className="segBtn dangerBtn" onClick={() => void removeAvatar()}>{ru ? 'убрать' : 'remove'}</button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                onChange={(event) => {
                  void uploadAvatar(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </span>
          </div>
        )}
        {avatarNote && <div className="savedNote">{avatarNote}</div>}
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
        <div className="settingsRow">
          <span>{ru ? 'Победы / поражения' : 'Wins / losses'}</span>
          <span>{stats ? `${stats.wins} / ${stats.losses}` : '—'}</span>
        </div>
        <div className="settingsRow">
          <span>{ru ? 'Матчей сыграно' : 'Matches played'}</span>
          <span>{stats ? stats.finished : '—'}</span>
        </div>
        <div className="settingsRow">
          <span>{ru ? 'Своих карт' : 'Own maps'}</span>
          <span>{profile ? profile.mapCount : '—'}</span>
        </div>
        <FriendsPanel serverAuth={serverAuth} />
        <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
      </div>
    </main>
  );
}
