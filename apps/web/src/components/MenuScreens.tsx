'use client';

import { useEffect, useRef, useState } from 'react';
import SettingsPanel from '@/components/SettingsPanel';
import TgLoginButton from '@/components/TgLoginButton';
import { IconStar } from './icons';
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

function pluralDays(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня';
  return 'дней';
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
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [supporter, setSupporter] = useState<{ active: boolean; daysLeft: number; supporterUntil: string | null; history: Array<{ id: string; amountUsd: number; createdAt: string; grantsDays: number }> } | null>(null);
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

    fetch('/api/support')
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => setSupporter(payload?.supporter ?? null))
      .catch(() => setSupporter(null));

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

  /** After the widget click, poll the profile until Telegram gets linked. */
  const startLinkPoll = () => {
    setLinkNote(ru ? 'Подтверди вход в окне Telegram (сообщение-подтверждение придёт в чат с @Telegram)' : 'Confirm in the Telegram window (a confirmation message will arrive in the @Telegram chat)');
    if (pollRef.current) clearInterval(pollRef.current);
    let attempts = 0;
    pollRef.current = setInterval(async () => {
      attempts += 1;
      try {
        const response = await fetch('/api/profile');
        if (response.ok) {
          const data = await response.json();
          if (data?.user?.telegram) {
            if (pollRef.current) clearInterval(pollRef.current);
            setTg({ id: data.user.telegram.id, username: data.user.telegram.username });
            setLinkNote(ru ? 'Telegram привязан' : 'Telegram linked');
          }
        }
      } catch {
        // keep polling
      }
      if (attempts > 40 && pollRef.current) {
        clearInterval(pollRef.current);
      }
    }, 2500);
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
        {supporter?.active && (
          <div className="supporterBadge">
            <IconStar size={13} />
            <span>
              {ru ? 'Поддержавший' : 'Supporter'} · {ru ? 'ещё' : 'for'} {supporter.daysLeft} {ru ? pluralDays(supporter.daysLeft) : supporter.daysLeft === 1 ? 'day' : 'days'}
              {supporter.supporterUntil ? ` (${new Date(supporter.supporterUntil).toLocaleDateString()})` : ''}
            </span>
          </div>
        )}
        {supporter && supporter.history.length > 0 && (
          <div className="supportHistory">
            <div className="friendSectionTitle">{ru ? 'История пополнений' : 'Donation history'}</div>
            {supporter.history.slice(0, 10).map((entry) => (
              <div key={entry.id} className="historyRow">
                <span className="historyAmount">${entry.amountUsd.toFixed(2)}</span>
                <span className="dim">{new Date(entry.createdAt).toLocaleDateString()}</span>
                <span className="dim historyDays">{ru ? `+${entry.grantsDays} ${pluralDays(entry.grantsDays)}` : `+${entry.grantsDays}d`}</span>
              </div>
            ))}
          </div>
        )}
        <div className="settingsRow">
          <span>Telegram</span>
          {tg === 'loading' && <span className="dim">…</span>}
          {tg === 'unavailable' && <span className="dim">—</span>}
          {tg && typeof tg === 'object' && <span className="tgLinked">✓ @{tg.username ?? tg.id}</span>}
          {tg === null && tgBot && (
            <div onClick={startLinkPoll}>
              <TgLoginButton bot={tgBot} authPath="/api/telegram/link-callback" />
            </div>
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
