'use client';

import { useCallback, useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { CAMPAIGN_NAMES, SKIRMISH_NAMES } from '@trs/shared';
import { IconCancel, IconShield, IconStar, IconSwords } from './icons';
import { Avatar } from './FriendsPanel';
import Toggle from '@/components/ui/Toggle';

type Tab = 'overview' | 'users' | 'maps' | 'matches' | 'audit' | 'settings';

interface AdminStats {
  users: number;
  usersToday: number;
  banned: number;
  maps: { public: number; private: number; official: number };
  matches: { running: number; finished: number; today: number };
}

interface AdminUser {
  balanceUsd: number;
  totalDonatedUsd: number;
  supporterUntil: string | null;
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  bannedAt: string | null;
  telegram: boolean;
  createdAt: string;
  wins: number;
  losses: number;
  mapCount: number;
}

interface AdminMap {
  id: string;
  name: string;
  width: number;
  height: number;
  visibility: string;
  playsCount: number;
  createdAt: string;
  ownerName: string | null;
}

interface AdminMatch {
  id: string;
  mode: string;
  status: string;
  players: Array<{ name?: string; faction?: number }> | unknown;
  winnerTeam: number | null;
  startedAt: string;
  finishedAt: string | null;
}

interface AuditEntry {
  id: string;
  adminName: string;
  action: string;
  target: string;
  createdAt: string;
}

const ACTION_RU: Record<string, string> = {
  'user.promote': 'выданы права админа',
  'user.demote': 'сняты права админа',
  'user.ban': 'бан игрока',
  'user.unban': 'разбан игрока',
  'user.password_reset': 'сброс пароля',
  'map.visibility': 'видимость карты',
  'map.delete': 'удаление карты',
};

export default function AdminScreen() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const setScreen = useGameStore((state) => state.setScreen);

  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [maps, setMaps] = useState<AdminMap[]>([]);
  const [matches, setMatches] = useState<AdminMatch[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeLong, setNoticeLong] = useState(false);
  const [loading, setLoading] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState<{ telegramAuth: boolean } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const load = useCallback(async (which: Tab, search = '') => {
    setLoading(true);
    setUnavailable(false);
    try {
      if (which === 'overview') {
        const response = await fetch('/api/admin/stats');
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setStats(await response.json());
      }
      if (which === 'users') {
        const response = await fetch(`/api/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`);
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setUsers((await response.json()).users ?? []);
      }
      if (which === 'maps') {
        const response = await fetch('/api/admin/maps');
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setMaps((await response.json()).maps ?? []);
      }
      if (which === 'matches') {
        const response = await fetch('/api/admin/matches');
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setMatches((await response.json()).matches ?? []);
      }
      if (which === 'settings') {
        const response = await fetch('/api/admin/site-settings');
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setSiteSettings(await response.json());
      }
      if (which === 'audit') {
        const response = await fetch('/api/admin/audit');
        if (response.status === 503) setUnavailable(true);
        else if (response.ok) setAudit((await response.json()).entries ?? []);
      }
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  // debounce the users search
  useEffect(() => {
    if (tab !== 'users') return;
    const timer = setTimeout(() => void load('users', userQuery), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userQuery]);

  const flash = (text: string, sticky = false) => {
    setNotice(text);
    setNoticeLong(sticky);
    if (!sticky) setTimeout(() => setNotice(''), 2500);
  };

  const patchUser = async (id: string, patch: { role?: string; banned?: boolean }) => {
    const response = await fetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      flash(lang === 'ru' ? 'Готово' : 'Done');
      await load('users', userQuery);
    } else {
      const data = await response.json().catch(() => ({}));
      flash(`✗ ${data?.error ?? response.status}`);
    }
  };

  const resetPassword = async (row: AdminUser) => {
    if (!window.confirm(lang === 'ru' ? `Сбросить пароль «${row.username}»? Текущий пароль перестанет работать.` : `Reset password for "${row.username}"? The old password stops working.`)) return;
    const response = await fetch(`/api/admin/users/${row.id}`, { method: 'POST' });
    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      const temp = String(data?.tempPassword ?? '');
      try {
        await navigator.clipboard.writeText(temp);
      } catch {
        // clipboard may be unavailable — the password is still shown below
      }
      flash(lang === 'ru'
        ? `Новый пароль «${row.username}»: ${temp} — скопирован в буфер, покажи его игроку лично`
        : `New password for "${row.username}": ${temp} — copied, share it privately`, true);
      await load('users', userQuery);
    } else {
      const data = await response.json().catch(() => ({}));
      flash(`✗ ${data?.error ?? response.status}`);
    }
  };

  const changeAccountType = async (row: AdminUser, type: 'normal' | 'supporter' | 'admin') => {
    const current: 'normal' | 'supporter' | 'admin' = row.role === 'admin' ? 'admin' : (row.supporterUntil && new Date(row.supporterUntil) > new Date() ? 'supporter' : 'normal');
    if (current === type) return;
    const revoke = (current === 'admin' && type !== 'admin') || (current === 'supporter' && type === 'normal');
    if (revoke && !window.confirm(ru
      ? 'Снять текущий статус у ' + row.username + '?'
      : 'Revoke the current status from ' + row.username + '?')) return;
    setBusyUserId(row.id);
    try {
      const response = await fetch('/api/admin/users/' + row.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountType: type }),
      });
      if (response.ok) {
        await load('users', userQuery);
      } else {
        const payload = await response.json().catch(() => ({}));
        flash('✗ ' + (payload?.error ?? response.status));
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const adjustBalance = async (row: AdminUser, sign: 1 | -1) => {
    const input = window.prompt(ru ? (sign > 0 ? 'Начислить $:' : 'Снять $ (укажи сумму):') : (sign > 0 ? 'Credit $:' : 'Debit $ (amount):'), '5');
    if (input === null) return;
    const amount = Number(input);
    if (!Number.isFinite(amount) || amount <= 0) {
      flash('✗ ' + (ru ? 'некорректная сумма' : 'invalid amount'));
      return;
    }
    setBusyUserId(row.id);
    try {
      const response = await fetch('/api/admin/users/' + row.id + '/balance', {
        method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deltaUsd: sign * amount }),
      });
      if (response.ok) {
        const payload = await response.json().catch(() => ({}));
        flash(ru ? ('Баланс ' + row.username + ': $' + (payload?.balanceUsd ?? '?')) : ('Balance ' + row.username + ': $' + (payload?.balanceUsd ?? '?')));
        await load('users', userQuery);
      } else {
        const payload = await response.json().catch(() => ({}));
        flash('✗ ' + (payload?.error ?? response.status));
      }
    } finally {
      setBusyUserId(null);
    }
  };
  const grantDonation = async (row: AdminUser) => {
    const amountInput = window.prompt(ru ? 'Сумма пополнения $ (например 10):' : 'Donation amount in USD (e.g. 10):', '10');
    if (amountInput === null) return;
    const amountUsd = Number(amountInput);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      flash('✗ ' + (ru ? 'некорректная сумма' : 'invalid amount'));
      return;
    }
    const daysInput = window.prompt(ru ? 'Сколько дней статуса дать (по умолчанию 30 за каждые $10):' : 'Days of status to grant (default 30 per $10):', String(Math.max(1, Math.round((amountUsd / 10) * 30))));
    if (daysInput === null) return;
    const grantsDays = Number(daysInput);
    if (!Number.isInteger(grantsDays) || grantsDays <= 0) {
      flash('✗ ' + (ru ? 'некорректное число дней' : 'invalid days'));
      return;
    }
    const response = await fetch('/api/admin/users/' + row.id + '/donations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountUsd, grantsDays }),
    });
    if (response.ok) {
      flash(ru ? ('Пополнение ' + row.username + ': $' + amountUsd + ' / ' + grantsDays + ' дн.') : ('Donation ' + row.username + ': $' + amountUsd + ' / ' + grantsDays + 'd'));
      await load('users', userQuery);
    } else {
      const payload = await response.json().catch(() => ({}));
      flash('✗ ' + (payload?.error ?? response.status));
    }
  };
  const patchMap = async (id: string, visibility: string) => {
    const response = await fetch(`/api/admin/maps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility }),
    });
    if (response.ok) {
      flash(lang === 'ru' ? 'Готово' : 'Done');
      await load('maps');
    }
  };

  const deleteMap = async (id: string, name: string) => {
    if (!window.confirm(`${lang === 'ru' ? 'Удалить карту' : 'Delete map'} "${name}"?`)) return;
    const response = await fetch(`/api/admin/maps/${id}`, { method: 'DELETE' });
    if (response.ok) {
      flash(lang === 'ru' ? 'Удалено' : 'Deleted');
      await load('maps');
    }
  };

  const toggleTelegramAuth = async (enabled: boolean) => {
    setSavingSettings(true);
    try {
      const response = await fetch('/api/admin/site-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramAuth: enabled }),
      });
      if (response.ok) {
        setSiteSettings({ telegramAuth: enabled });
        flash(ru ? (enabled ? 'Telegram-авторизация включена' : 'Telegram-авторизация выключена') : enabled ? 'Telegram auth enabled' : 'Telegram auth disabled');
      } else {
        const payload = await response.json().catch(() => ({}));
        flash(`✗ ${payload?.error ?? response.status}`);
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const matchPlayerNames = (players: AdminMatch['players']): string => {
    if (!Array.isArray(players)) return '—';
    return players
      .map((player) => (typeof player === 'object' && player && 'name' in player ? String((player as { name?: string }).name ?? '?') : String(player)))
      .join(' vs ');
  };

  if (user?.role !== 'admin') {
    return (
      <main className="menuShell">
        <div className="panel menuPanel">
          <h1 className="panelTitle">403</h1>
          <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
        </div>
      </main>
    );
  }

  const ru = lang === 'ru';

  return (
    <main className="menuShell wide">
      <div className="panel adminPanel">
        <h1 className="panelTitle"><IconShield size={18} /> {tr(lang, 'adminPanel')}</h1>

        {!serverAuth && (
          <div className="adminNotice">
            {ru ? 'База данных не подключена — админка доступна только для просмотра (см. DEPLOY.md, шаг Neon).' : 'No database connected — the admin panel is view-only (see DEPLOY.md, Neon step).'}
          </div>
        )}

        <div className="adminTabs">
          {([
            ['overview', ru ? 'Обзор' : 'Overview'],
            ['users', ru ? 'Игроки' : 'Users'],
            ['maps', ru ? 'Карты' : 'Maps'],
            ['matches', ru ? 'Матчи' : 'Matches'],
            ['audit', ru ? 'Журнал' : 'Audit'],
            ['settings', ru ? 'Настройки сайта' : 'Site settings'],
          ] as Array<[Tab, string]>).map(([key, label]) => (
            <button key={key} className={`segBtn${tab === key ? ' on' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
          <button className="menuButton compact secondary adminBack" onClick={() => setScreen('menu')}>
            {tr(lang, 'back')}
          </button>
        </div>

        {notice && <div className={`adminNotice${noticeLong ? '' : ' ok'}`}>{notice}</div>}
        {loading && <div className="dim">…</div>}
        {unavailable && <div className="adminNotice">{ru ? 'Данные недоступны без БД' : 'Data unavailable without a database'}</div>}

        {tab === 'overview' && stats && (
          <div className="adminStats">
            <div className="statCard"><dt>{ru ? 'Игроков' : 'Users'}</dt><dd>{stats.users}</dd><dt>{ru ? `+${stats.usersToday} за сутки` : `+${stats.usersToday} today`}</dt></div>
            <div className="statCard"><dt>{ru ? 'Забанено' : 'Banned'}</dt><dd>{stats.banned}</dd></div>
            <div className="statCard"><dt>{ru ? 'Карт (публ/прив/офиц)' : 'Maps (pub/priv/off)'}</dt><dd>{stats.maps.public}/{stats.maps.private}/{stats.maps.official}</dd></div>
            <div className="statCard"><dt>{ru ? 'Матчей (идёт/финиш/сутки)' : 'Matches (run/done/today)'}</dt><dd>{stats.matches.running}/{stats.matches.finished}/{stats.matches.today}</dd></div>
          </div>
        )}

        {tab === 'users' && (
          <>
            <input
              className="fieldInput"
              placeholder={ru ? 'Поиск по нику…' : 'Search by username…'}
              value={userQuery}
              onChange={(event) => setUserQuery(event.target.value)}
              style={{ maxWidth: 260 }}
            />
            {users.length > 0 && (
              <div className="adminTable">
                <div className="adminUserRow head">
                  <span>{tr(lang, 'username')}</span>
                  <span>{ru ? 'Баланс' : 'Balance'}</span>
                  <span>W/L</span>
                  <span>{ru ? 'Карты' : 'Maps'}</span>
                  <span>{ru ? 'Создан' : 'Created'}</span>
                </div>
                {users.map((row) => {
                  const activeType: 'normal' | 'supporter' | 'admin' = row.role === 'admin' ? 'admin' : (row.supporterUntil && new Date(row.supporterUntil) > new Date() ? 'supporter' : 'normal');
                  const busy = busyUserId === row.id;
                  return (
                    <div key={row.id} className={`adminUserRow${row.bannedAt ? ' banned' : ''}`}>
                      <div className="adminUserInfo">
                        <span className="adminUserName" title={row.id}>
                          {row.username}
                          {row.telegram ? ' ✈' : ''}
                          {row.supporterUntil && new Date(row.supporterUntil) > new Date() && (
                            <span className="supporterChip" title={new Date(row.supporterUntil).toLocaleString()}>
                              <IconStar size={10} /> {ru ? 'поддержал' : 'supporter'}
                            </span>
                          )}
                          {row.bannedAt ? <span className="dim" title={new Date(row.bannedAt).toLocaleString()}> · {ru ? 'бан' : 'banned'}</span> : null}
                        </span>
                        <span className="balanceCell">
                          <span className="balanceValue">${row.balanceUsd.toFixed(2)}</span>
                          <button className="segBtn balanceBtn" disabled={busy || !serverAuth} title={ru ? 'Начислить' : 'Credit'} onClick={() => void adjustBalance(row, 1)}>+</button>
                          <button className="segBtn balanceBtn" disabled={busy || !serverAuth} title={ru ? 'Снять' : 'Debit'} onClick={() => void adjustBalance(row, -1)}>−</button>
                          {row.totalDonatedUsd > 0 && (
                            <span className="dim" title={ru ? 'Всего пополнено' : 'Total donated'}>Σ ${row.totalDonatedUsd.toFixed(2)}</span>
                          )}
                        </span>
                        <span>{row.wins}/{row.losses}</span>
                        <span>{row.mapCount}</span>
                        <span className="dim">{new Date(row.createdAt).toLocaleDateString()}</span>
                      </div>
                      <div className="adminUserControls">
                        <span className="typeGroup">
                          <button className={`segBtn${activeType === 'normal' ? ' on' : ''}`} disabled={busy || !serverAuth} onClick={() => void changeAccountType(row, 'normal')}>{ru ? 'обычный' : 'normal'}</button>
                          <button className={`segBtn${activeType === 'supporter' ? ' on' : ''}`} disabled={busy || !serverAuth} onClick={() => void changeAccountType(row, 'supporter')}>{ru ? 'поддержавший' : 'supporter'}</button>
                          <button className={`segBtn${activeType === 'admin' ? ' on' : ''}`} disabled={busy || !serverAuth} onClick={() => void changeAccountType(row, 'admin')}>admin</button>
                        </span>
                        <span className="adminActions">
                          {row.bannedAt
                            ? <button className="segBtn" disabled={busy || !serverAuth} onClick={() => void patchUser(row.id, { banned: false })}>{ru ? 'разбанить' : 'unban'}</button>
: <button className="segBtn dangerBtn" disabled={busy || !serverAuth} onClick={() => { if (window.confirm(ru ? ('Забанить ' + row.username + '?') : ('Ban ' + row.username + '?'))) void patchUser(row.id, { banned: true }); }}>{ru ? 'бан' : 'ban'}</button>}
                          <button className="segBtn" disabled={busy || !serverAuth} onClick={() => void grantDonation(row)} title={ru ? 'Отметить пополнение ($10 = 30 дней)' : 'Record a donation ($10 = 30 days)'}>{ru ? 'донат' : 'donate'}</button>
                          <button className="segBtn" disabled={busy || !serverAuth} onClick={() => void resetPassword(row)} title={ru ? 'Выдать одноразовый пароль' : 'Issue a temp password'}>{ru ? 'пароль' : 'passwd'}</button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!loading && !unavailable && users.length === 0 && <div className="dim">{ru ? 'Никого не найдено' : 'Nobody found'}</div>}
          </>
        )}
        {tab === 'maps' && (
          <div className="adminNotice">
            {ru
              ? 'Здесь только облачные карты игроков (сохранённые из редактора). Официальные карты встроены в игру из репозитория и здесь не управляются.'
              : 'Only player cloud maps (saved from the editor) are listed. Official maps are bundled with the game from the repository and are not managed here.'}
          </div>
        )}
        {tab === 'maps' && !loading && !unavailable && maps.length === 0 && (
          <div className="dim">{ru ? 'Облачных карт пока нет — игроки ещё не сохраняли карты из редактора' : 'No cloud maps yet — nobody has saved a map from the editor'}</div>
        )}
        {tab === 'maps' && maps.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>{tr(lang, 'mapName')}</span><span>{ru ? 'Владелец' : 'Owner'}</span><span>{tr(lang, 'size')}</span>
              <span>{ru ? 'Партий' : 'Plays'}</span><span>{ru ? 'Статус' : 'Status'}</span><span>{ru ? 'Действия' : 'Actions'}</span>
            </div>
            {maps.map((row) => (
              <div key={row.id} className="adminRow">
                <span>{row.name}</span>
                <span className="dim">{row.ownerName ?? '—'}</span>
                <span>{row.width}×{row.height}</span>
                <span>{row.playsCount}</span>
                <span className={`visChip vis-${row.visibility}`}>{row.visibility}</span>
                <span className="adminActions">
                  {row.visibility !== 'public' && (
                    <button className="segBtn" onClick={() => patchMap(row.id, 'public')} disabled={!serverAuth}>{ru ? 'опубликовать' : 'publish'}</button>
                  )}
                  {row.visibility !== 'official' && (
                    <button className="segBtn" onClick={() => patchMap(row.id, 'official')} disabled={!serverAuth}>{ru ? 'официальная' : 'official'}</button>
                  )}
                  {row.visibility !== 'private' && (
                    <button className="segBtn" onClick={() => patchMap(row.id, 'private')} disabled={!serverAuth}>{ru ? 'скрыть' : 'hide'}</button>
                  )}
                  <button className="segBtn dangerBtn" onClick={() => deleteMap(row.id, row.name)} disabled={!serverAuth}><IconCancel size={11} /></button>
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'maps' && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>{ru ? 'Встроенные карты (репозиторий)' : 'Bundled maps (repository)'}</span>
              <span>{ru ? `Скримиш: ${SKIRMISH_NAMES.length}` : `Skirmish: ${SKIRMISH_NAMES.length}`}</span>
              <span>{ru ? `Кампания: ${CAMPAIGN_NAMES.length}` : `Campaign: ${CAMPAIGN_NAMES.length}`}</span>
              <span className="dim">{ru ? 'управляются через git' : 'managed via git'}</span>
              <span />
              <span />
            </div>
            <div className="adminRow">
              <span className="dim">{[...SKIRMISH_NAMES, ...CAMPAIGN_NAMES].join(
)}</span>
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        )}

        {tab === 'matches' && matches.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>ID</span><span>{ru ? 'Режим' : 'Mode'}</span><span>{ru ? 'Игроки' : 'Players'}</span>
              <span><IconSwords size={11} /> {ru ? 'Победитель' : 'Winner'}</span><span>{ru ? 'Длительность' : 'Duration'}</span><span>{ru ? 'Начат' : 'Started'}</span>
            </div>
            {matches.map((row) => {
              const duration = row.finishedAt
                ? Math.max(1, Math.round((new Date(row.finishedAt).getTime() - new Date(row.startedAt).getTime()) / 60000))
                : null;
              return (
                <div key={row.id} className="adminRow">
                  <span className="dim" title={row.id}>{row.id.slice(0, 8)}…</span>
                  <span>{row.mode}</span>
                  <span>{matchPlayerNames(row.players)}</span>
                  <span>{row.status === 'finished' ? (row.winnerTeam !== null ? `${ru ? 'команда' : 'team'} ${row.winnerTeam}` : '—') : <span className="dim">{row.status}</span>}</span>
                  <span className="dim">{duration !== null ? `${duration} мин` : '—'}</span>
                  <span className="dim">{new Date(row.startedAt).toLocaleString()}</span>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'settings' && (
          <div className="friendSection">
            <div className="settingsRow">
              <span>
                {ru ? 'Авторизация/регистрация через Telegram' : 'Telegram sign-in / registration'}
                <div className="dim">{ru
                  ? 'Скрывает кнопку Telegram на входе и в профиле и блокирует привязку/мини-приложение. Действует сразу, без передеплоя.'
                  : 'Hides the Telegram button on login/profile and blocks linking and the mini app. Applies instantly, no redeploy.'}</div>
              </span>
              <Toggle checked={Boolean(siteSettings?.telegramAuth)} disabled={savingSettings} onChange={(value) => void toggleTelegramAuth(value)} />
            </div>
            {!serverAuth && <div className="dim">{ru ? 'Требуется база данных' : 'Requires the database'}</div>}
          </div>
        )}

        {tab === 'audit' && (
          audit.length > 0 ? (
            <div className="adminTable">
              <div className="adminRow head">
                <span>{ru ? 'Когда' : 'When'}</span><span>{ru ? 'Админ' : 'Admin'}</span><span>{ru ? 'Действие' : 'Action'}</span><span>{ru ? 'Объект' : 'Target'}</span>
              </div>
              {audit.map((entry) => (
                <div key={entry.id} className="adminRow">
                  <span className="dim">{new Date(entry.createdAt).toLocaleString()}</span>
                  <span>{entry.adminName}</span>
                  <span>{ACTION_RU[entry.action] ?? entry.action}</span>
                  <span className="dim">{entry.target || '—'}</span>
                </div>
              ))}
            </div>
          ) : (
            !loading && !unavailable && <div className="dim">{ru ? 'Пока пусто — журнал появится после первых действий' : 'Empty — entries appear after admin actions'}</div>
          )
        )}
      </div>
    </main>
  );
}
