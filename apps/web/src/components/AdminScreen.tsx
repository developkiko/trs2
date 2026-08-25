'use client';

import { useCallback, useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconCancel } from './icons';

type Tab = 'overview' | 'users' | 'maps' | 'matches';

interface AdminStats {
  users: number;
  banned: number;
  maps: { public: number; private: number; official: number };
  matches: { running: number; finished: number; today: number };
}

interface AdminUser {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  bannedAt: string | null;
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
  players: unknown;
  winnerTeam: number | null;
  startedAt: string;
  finishedAt: string | null;
}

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
  const [unavailable, setUnavailable] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (which: Tab) => {
    setLoading(true);
    setUnavailable(false);
    try {
      if (which === 'overview') {
        const response = await fetch('/api/admin/stats');
        if (response.status === 503) {
          setUnavailable(true);
        } else if (response.ok) {
          setStats(await response.json());
        }
      }
      if (which === 'users') {
        const response = await fetch('/api/admin/users');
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
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(''), 1800);
  };

  const patchUser = async (id: string, patch: { role?: string; banned?: boolean }) => {
    const response = await fetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      flash(lang === 'ru' ? 'Готово ✓' : 'Done ✓');
      await load('users');
    } else {
      const data = await response.json().catch(() => ({}));
      flash(`✗ ${data?.error ?? response.status}`);
    }
  };

  const patchMap = async (id: string, visibility: string) => {
    const response = await fetch(`/api/admin/maps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility }),
    });
    if (response.ok) {
      flash(lang === 'ru' ? 'Готово ✓' : 'Done ✓');
      await load('maps');
    }
  };

  const deleteMap = async (id: string, name: string) => {
    if (!window.confirm(`${lang === 'ru' ? 'Удалить карту' : 'Delete map'} "${name}"?`)) return;
    const response = await fetch(`/api/admin/maps/${id}`, { method: 'DELETE' });
    if (response.ok) {
      flash(lang === 'ru' ? 'Удалено ✓' : 'Deleted ✓');
      await load('maps');
    }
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
        <h1 className="panelTitle">⚙ {tr(lang, 'adminPanel')}</h1>

        {!serverAuth && (
          <div className="adminNotice">
            {ru ? 'База данных не подключена — админка доступна только для просмотра (см. apps/web/SETUP.md, шаг Neon).' : 'No database connected — the admin panel is view-only (see apps/web/SETUP.md, Neon step).'}
          </div>
        )}

        <div className="adminTabs">
          {([
            ['overview', ru ? 'Обзор' : 'Overview'],
            ['users', ru ? 'Игроки' : 'Users'],
            ['maps', ru ? 'Карты' : 'Maps'],
            ['matches', ru ? 'Матчи' : 'Matches'],
          ] as Array<[Tab, string]>).map(([key, label]) => (
            <button key={key} className={`segBtn${tab === key ? ' on' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
          <button className="menuButton compact secondary adminBack" onClick={() => setScreen('menu')}>
            {tr(lang, 'back')}
          </button>
        </div>

        {notice && <div className="adminNotice ok">{notice}</div>}
        {loading && <div className="dim">…</div>}
        {unavailable && <div className="adminNotice">{ru ? 'Данные недоступны без БД' : 'Data unavailable without a database'}</div>}

        {tab === 'overview' && stats && (
          <div className="adminStats">
            <div className="statCard"><dt>{ru ? 'Игроков' : 'Users'}</dt><dd>{stats.users}</dd></div>
            <div className="statCard"><dt>{ru ? 'Забанено' : 'Banned'}</dt><dd>{stats.banned}</dd></div>
            <div className="statCard"><dt>{ru ? 'Карт (публ/прив/офиц)' : 'Maps (pub/priv/off)'}</dt><dd>{stats.maps.public}/{stats.maps.private}/{stats.maps.official}</dd></div>
            <div className="statCard"><dt>{ru ? 'Матчей (идёт/финиш/сутки)' : 'Matches (run/done/today)'}</dt><dd>{stats.matches.running}/{stats.matches.finished}/{stats.matches.today}</dd></div>
          </div>
        )}

        {tab === 'users' && users.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>{tr(lang, 'username')}</span><span>Role</span><span>{ru ? 'W/L' : 'W/L'}</span>
              <span>{ru ? 'Карты' : 'Maps'}</span><span>{tr(lang, 'settings')}</span>
            </div>
            {users.map((row) => (
              <div key={row.id} className={`adminRow${row.bannedAt ? ' banned' : ''}`}>
                <span title={row.id}>{row.username}</span>
                <span className="dim">{row.role}</span>
                <span>{row.wins}/{row.losses}</span>
                <span>{row.mapCount}</span>
                <span className="adminActions">
                  {row.role === 'admin'
                    ? <button className="segBtn" onClick={() => patchUser(row.id, { role: 'user' })} disabled={!serverAuth}>{ru ? 'снять админа' : 'demote'}</button>
                    : <button className="segBtn" onClick={() => patchUser(row.id, { role: 'admin' })} disabled={!serverAuth}>{ru ? 'сделать админом' : 'promote'}</button>}
                  {row.bannedAt
                    ? <button className="segBtn" onClick={() => patchUser(row.id, { banned: false })} disabled={!serverAuth}>{ru ? 'разбанить' : 'unban'}</button>
                    : <button className="segBtn dangerBtn" onClick={() => patchUser(row.id, { banned: true })} disabled={!serverAuth}>{ru ? 'бан' : 'ban'}</button>}
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'maps' && maps.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>{tr(lang, 'mapName')}</span><span>{ru ? 'Владелец' : 'Owner'}</span><span>{tr(lang, 'size')}</span>
              <span>{ru ? 'Статус' : 'Status'}</span><span>{ru ? 'Действия' : 'Actions'}</span>
            </div>
            {maps.map((row) => (
              <div key={row.id} className="adminRow">
                <span>{row.name}</span>
                <span className="dim">{row.ownerName ?? '—'}</span>
                <span>{row.width}×{row.height}</span>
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

        {tab === 'matches' && matches.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>ID</span><span>{ru ? 'Режим' : 'Mode'}</span><span>{ru ? 'Статус' : 'Status'}</span><span>{ru ? 'Начат' : 'Started'}</span>
            </div>
            {matches.map((row) => (
              <div key={row.id} className="adminRow">
                <span className="dim" title={row.id}>{row.id.slice(0, 8)}…</span>
                <span>{row.mode}</span>
                <span>{row.status}</span>
                <span className="dim">{new Date(row.startedAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
