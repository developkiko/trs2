'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { CAMPAIGN_NAMES, SKIRMISH_NAMES, type SkirmishMap } from '@trs/shared';
import { IconCancel, IconShield, IconStar, IconSwords } from './icons';
import { Avatar } from './FriendsPanel';
import Toggle from '@/components/ui/Toggle';
import { cloudDataToMap, drawMapPreview } from '@/lib/mapPreview';
import { useEditorStore } from '@/lib/editorStore';
import { DEFAULT_SITE_SETTINGS, sanitizeSiteSettings, type SiteSettings } from '@trs/shared';

type Tab = 'overview' | 'users' | 'maps' | 'matches' | 'audit' | 'settings';

interface AdminStats {
  users: number;
  usersToday: number;
  banned: number;
  maps: { public: number; private: number; official: number; today: number };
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
  status?: string;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  playsCount: number;
  createdAt: string;
  updatedAt?: string;
  ownerName: string | null;
  data?: { tilesB64: string; units?: Array<{ type: number; faction: number; x: number; y: number }> };
}

interface AdminMatch {
  id: string;
  mode: string;
  status: string;
  players: Array<{ name?: string; faction?: number }> | unknown;
  winnerTeam: number | null;
  startedAt: string;
  finishedAt: string | null;
  mapName?: string | null;
}

interface AuditEntry {
  id: string;
  adminName: string;
  action: string;
  target: string;
  createdAt: string;
}

const ACTION_RU: Record<string, string> = {
  'map.approve': 'карта одобрена',
  'map.reject': 'карта отклонена',
  'user.promote': 'выданы права админа',
  'user.demote': 'сняты права админа',
  'user.ban': 'бан игрока',
  'user.unban': 'разбан игрока',
  'user.password_reset': 'сброс пароля',
  'user.rename': 'смена отображаемого ника',
  'user.avatar_reset': 'сброс аватара',
  'user.lobby_ban': 'бан создания лобби',
  'user.chat_ban': 'бан чата',
  'map.visibility': 'видимость карты',
  'map.update': 'правка карты',
  'map.delete': 'удаление карты',
};

/** Live canvas thumbnail of a map (real tile art + unit sprites). */
function AdminMapThumb({ map }: { map: SkirmishMap }) {
  const assets = useGameStore((state) => state.assets);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !assets) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = map.width * 24;
    canvas.height = map.height * 24;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMapPreview(ctx, assets, map);
  }, [assets, map]);
  const fit = 148 / Math.max(map.width, 1);
  const fitH = 96 / Math.max(map.height, 1);
  const scale = Math.max(0.6, Math.min(fit, fitH, 3));
  return (
    <canvas
      ref={ref}
      className="adminMapThumb"
      style={{ width: Math.round(map.width * 24 * scale), height: Math.round(map.height * 24 * scale) }}
      aria-label={map.name}
    />
  );
}

/** Cloud-map card: live thumbnail + metadata + moderation actions. */
function AdminCloudCard({ row, ru, lang, serverAuth, onVisibility, onDelete, onEdit, onModerate, rejectReason, onRejectReason, children }: {
  row: AdminMap;
  ru: boolean;
  lang: string;
  serverAuth: boolean;
  onVisibility: (id: string, visibility: string) => void;
  onDelete: (id: string, name: string) => void;
  onEdit: (row: AdminMap) => void;
  onModerate: (id: string, decision: 'approve' | 'reject', note?: string) => void;
  rejectReason: { id: string; value: string } | null;
  onRejectReason: (value: { id: string; value: string } | null) => void;
  children?: ReactNode;
}) {
  const map = useMemo(
    () => (row.data ? cloudDataToMap(`cloud:${row.id}`, row.name, row.width, row.height, row.data) : null),
    [row],
  );
  return (
    <div className="adminMapCard">
      <div className="adminMapThumbBox">
        {map ? <AdminMapThumb map={map} /> : <div className="adminMapThumb empty" />}
      </div>
      <div className="adminMapMeta">
        <span className="adminMapName" title={row.name}>{row.name}</span>
        <span className="dim" title={row.id}>{row.ownerName ?? '—'}</span>
        <span className="dim">{row.width}×{row.height} · {ru ? 'партий' : 'plays'}: {row.playsCount}</span>
        <span className="dim">{new Date(row.updatedAt ?? row.createdAt).toLocaleDateString()}</span>
        <span className={`visChip vis-${row.visibility}`}>{row.visibility}</span>
        {row.status === 'pending' && <span className="visChip vis-pending">{ru ? 'на проверке' : 'pending'}</span>}
        {row.status === 'rejected' && <span className="visChip vis-rejected" title={row.reviewNote ?? ''}>{ru ? 'отклонена' : 'rejected'}</span>}
      </div>
      <div className="adminMapActions">
        {(row.status === 'pending' || row.status === 'rejected') && (
          <button className="segBtn" disabled={!serverAuth} onClick={() => onModerate(row.id, 'approve')}>{ru ? 'одобрить' : 'approve'}</button>
        )}
        {row.status === 'pending' && (
          <button className="segBtn" disabled={!serverAuth} onClick={() => onRejectReason(rejectReason?.id === row.id ? null : { id: row.id, value: '' })}>{ru ? 'отклонить' : 'reject'}</button>
        )}
        {row.visibility !== 'public' && (
          <button className="segBtn" disabled={!serverAuth} title={ru ? 'Все смогут выбрать' : 'Everyone can pick it'} onClick={() => onVisibility(row.id, 'public')}>{ru ? 'опубликовать' : 'publish'}</button>
        )}
        {row.visibility !== 'official' && (
          <button className="segBtn" disabled={!serverAuth} title={ru ? 'Как встроенная (выбирается всегда)' : 'Bundled-like (always listed)'} onClick={() => onVisibility(row.id, 'official')}>{ru ? 'официальная' : 'official'}</button>
        )}
        {row.visibility !== 'private' && (
          <button className="segBtn" disabled={!serverAuth} onClick={() => onVisibility(row.id, 'private')}>{ru ? 'скрыть' : 'hide'}</button>
        )}
        <button className="segBtn" disabled={!serverAuth} title={ru ? 'Открыть в редакторе' : 'Open in the editor'} onClick={() => onEdit(row)}>{ru ? 'правка' : 'edit'}</button>
        <button className="segBtn dangerBtn" disabled={!serverAuth} title={lang === 'ru' ? 'Удалить' : 'Delete'} onClick={() => onDelete(row.id, row.name)}><IconCancel size={11} /></button>
      </div>
      {children}
    </div>
  );
}

/** Bundled-map card: thumbnail + hide/show (picker visibility) + open in the editor. */
function AdminBuiltinCard({ map, ru, hidden, onToggle, onEdit }: {
  map: SkirmishMap;
  ru: boolean;
  hidden: boolean;
  onToggle: (map: SkirmishMap) => void;
  onEdit: (map: SkirmishMap) => void;
}) {
  return (
    <div className={`adminMapCard builtin${hidden ? ' hiddenMap' : ''}`}>
      <div className="adminMapThumbBox">
        <AdminMapThumb map={map} />
      </div>
      <div className="adminMapMeta">
        <span className="adminMapName" title={map.name}>{map.name}</span>
        <span className="dim">{map.width}×{map.height} · {ru ? 'встроена' : 'bundled'}</span>
        {hidden && <span className="visChip vis-private">{ru ? 'скрыта из выбора' : 'hidden from pickers'}</span>}
      </div>
      <div className="adminMapActions">
        <button className="segBtn" title={ru ? 'Открыть в редакторе' : 'Open in the editor'} onClick={() => onEdit(map)}>{ru ? 'в редактор' : 'edit'}</button>
        <button className="segBtn" title={ru ? 'Убрать из выбора карт в игре (файл карты остаётся в игре)' : 'Remove from the in-game pickers (the map file stays)'} onClick={() => onToggle(map)}>
          {hidden ? (ru ? 'вернуть' : 'show') : (ru ? 'скрыть' : 'hide')}
        </button>
      </div>
    </div>
  );
}

function Pager({ info, ru, onPage }: {
  info: { page: number; pages: number } | undefined;
  ru: boolean;
  onPage: (page: number) => void;
}) {
  if (!info || info.pages <= 1) return null;
  return (
    <div className="pagerRow">
      <button className="segBtn" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)}>◀</button>
      <span className="dim">{ru ? `стр. ${info.page} из ${info.pages}` : `page ${info.page} / ${info.pages}`}</span>
      <button className="segBtn" disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)}>▶</button>
    </div>
  );
}

export default function AdminScreen() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const setScreen = useGameStore((state) => state.setScreen);
  const mapList = useGameStore((state) => state.mapList);
  const campaignList = useGameStore((state) => state.campaignList);
  const builtinMaps = useMemo(() => [...mapList, ...campaignList], [mapList, campaignList]);
  const hiddenOfficialMaps = useGameStore((state) => state.siteSettings.hiddenOfficialMaps);

  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [maps, setMaps] = useState<AdminMap[]>([]);
  const [matches, setMatches] = useState<AdminMatch[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<{ tab: Tab; code: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeLong, setNoticeLong] = useState(false);
  const [loading, setLoading] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [telegramAuth, setTelegramAuth] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [mapFilter, setMapFilter] = useState<'all' | 'public' | 'private' | 'official' | 'pending'>('all');
  const [rejectReason, setRejectReason] = useState<{ id: string; value: string } | null>(null);
  const [mapQuery, setMapQuery] = useState('');
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [pageUsers, setPageUsers] = useState(1);
  const [pageMatches, setPageMatches] = useState(1);
  const [pageAudit, setPageAudit] = useState(1);
  const [pageMaps, setPageMaps] = useState(1);
  const [pageInfo, setPageInfo] = useState<Partial<Record<'users' | 'matches' | 'maps' | 'audit', { page: number; pages: number }>>>({});
  const [liveLobbies, setLiveLobbies] = useState<Array<{ id: string; name: string; hostName: string; mapName: string; players: number; maxPlayers: number; phase: string }>>([]);
  const [detailUser, setDetailUser] = useState<(AdminUser & { avatar: string | null }) | null>(null);
  const [detailRename, setDetailRename] = useState('');

  const load = useCallback(async (which: Tab, search = '') => {
    setLoading(true);
    setUnavailable(false);
    setLoadError(null);
    const fetchOr = async (path: string): Promise<Response | null> => {
      const response = await fetch(path);
      if (response.status === 503) {
        setUnavailable(true);
        return null;
      }
      if (!response.ok) setLoadError({ tab: which, code: response.status });
      return response;
    };
    try {
      if (which === 'overview') {
        const response = await fetchOr('/api/admin/stats');
        if (response?.ok) setStats(await response.json());
      }
      if (which === 'users') {
        const response = await fetchOr(`/api/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`);
        if (response?.ok) setUsers((await response.json()).users ?? []);
      }
      if (which === 'maps') {
        const response = await fetchOr('/api/admin/maps?data=1');
        if (response?.ok) setMaps((await response.json()).maps ?? []);
        void useGameStore.getState().refreshSiteSettings(); // keep the hidden-builtin flags fresh
      }
      if (which === 'matches') {
        const response = await fetchOr('/api/admin/matches');
        if (response?.ok) setMatches((await response.json()).matches ?? []);
      }
      if (which === 'settings') {
        const response = await fetchOr('/api/admin/site-settings');
        if (response?.ok) {
          const data = await response.json();
          setTelegramAuth(Boolean(data?.telegramAuth));
          setSiteSettings(sanitizeSiteSettings(data));
        }
      }
      if (which === 'audit') {
        const response = await fetchOr('/api/admin/audit');
        if (response?.ok) setAudit((await response.json()).entries ?? []);
      }
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, [pageUsers, pageMatches, pageAudit, pageMaps]);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  // live lobby list (worker REST), refreshed while the Overview is open
  useEffect(() => {
    if (tab !== 'overview' || !serverAuth) return;
    let alive = true;
    const poll = async () => {
      try {
        const base = useGameStore.getState().realtimeUrl();
        const data = await fetch(`${base}/lobbies`).then((r) => r.json());
        if (alive && Array.isArray(data)) setLiveLobbies(data);
      } catch {
        if (alive) setLiveLobbies([]);
      }
    };
    void poll();
    const timer = setInterval(poll, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [tab, serverAuth]);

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

  const openUserDetail = async (userId: string) => {
    setDetailUserId(userId);
    setDetailUser(null);
    setDetailRename('');
    try {
      const response = await fetch(`/api/admin/users/${userId}`);
      if (response.ok) {
        const data = await response.json();
        setDetailUser(data);
        setDetailRename(String(data?.displayName ?? ''));
      } else {
        flash(`✗ ${response.status}`);
        setDetailUserId(null);
      }
    } catch {
      flash('✗ network');
      setDetailUserId(null);
    }
  };

  const renameUser = async (row: AdminUser) => {
    const response = await fetch(`/api/admin/users/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: detailRename }),
    });
    if (response.ok) {
      flash(ru ? 'Ник обновлён' : 'Name updated');
      await openUserDetail(row.id);
      await load('users', userQuery);
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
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
      if (detailUserId === id) await openUserDetail(id);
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
      if (detailUserId === row.id) await openUserDetail(row.id);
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
        if (detailUserId === row.id) await openUserDetail(row.id);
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
        if (detailUserId === row.id) await openUserDetail(row.id);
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
      if (detailUserId === row.id) await openUserDetail(row.id);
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
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
  };

  const moderateMap = async (id: string, decision: 'approve' | 'reject', note = '') => {
    const response = await fetch(`/api/admin/maps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moderate: decision, note }),
    });
    if (response.ok) {
      setRejectReason(null);
      flash(decision === 'approve' ? (ru ? 'Карта одобрена' : 'Map approved') : (ru ? 'Карта отклонена' : 'Map rejected'));
      await load('maps');
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
  };

  const deleteMap = async (id: string, name: string) => {
    if (!window.confirm(`${lang === 'ru' ? 'Удалить карту' : 'Delete map'} "${name}"?`)) return;
    const response = await fetch(`/api/admin/maps/${id}`, { method: 'DELETE' });
    if (response.ok) {
      flash(lang === 'ru' ? 'Удалено' : 'Deleted');
      await load('maps');
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
  };

  const editCloudMap = async (row: AdminMap) => {
    const opened = await useGameStore.getState().openCloudMapInEditor(row.id);
    if (opened) flash(lang === 'ru' ? 'Карта открыта в редакторе' : 'Map opened in the editor');
    else flash(`✗ ${ru ? 'не удалось открыть карту' : 'failed to open the map'}`);
  };

  const editBuiltinMap = (map: SkirmishMap) => {
    useEditorStore.getState().openOfficial(map);
    setScreen('editor');
  };

  const toggleBuiltinMap = async (map: SkirmishMap) => {
    const ok = await useGameStore.getState().toggleOfficialMapHidden(map.id);
    if (ok) {
      const nowHidden = useGameStore.getState().siteSettings.hiddenOfficialMaps.includes(map.id);
      flash(lang === 'ru'
        ? (nowHidden ? `«${map.name}» скрыта из выбора` : `«${map.name}» снова видна`)
        : (nowHidden ? `"${map.name}" hidden` : `"${map.name}" visible again`));
    } else {
      flash(`✗ ${lang === 'ru' ? 'не удалось сохранить (нужен вход админом)' : 'failed to save (admin sign-in required)'}`);
    }
  };

  const resetAvatar = async (row: AdminUser) => {
    if (!window.confirm(ru ? `Сбросить аватар «${row.username}»?` : `Reset avatar for "${row.username}"?`)) return;
    const response = await fetch(`/api/admin/users/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetAvatar: true }),
    });
    if (response.ok) {
      flash(ru ? 'Аватар сброшен' : 'Avatar reset');
      await load('users', userQuery);
      if (detailUserId === row.id) await openUserDetail(row.id);
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
  };

  const setSoftBan = async (row: AdminUser, kind: 'lobby' | 'chat', value: { days: number } | 'forever' | null) => {
    const response = await fetch(`/api/admin/users/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kind === 'lobby' ? { lobbyBan: value } : { chatBan: value }),
    });
    if (response.ok) {
      flash(ru ? 'Готово' : 'Done');
      await load('users', userQuery);
      if (detailUserId === row.id) await openUserDetail(row.id);
    } else {
      const payload = await response.json().catch(() => ({}));
      flash(`✗ ${payload?.error ?? response.status}`);
    }
  };

  const askSoftBan = (row: AdminUser, kind: 'lobby' | 'chat') => {
    const label = kind === 'lobby' ? (ru ? 'создания лобби' : 'lobby creation') : (ru ? 'чата' : 'chat');
    const input = window.prompt(ru ? `Бан ${label} — дней (число, 3650 макс):` : `${kind} ban — days (number, max 3650):`, '10');
    if (input === null) return;
    const trimmed = input.trim().toLowerCase();
    if (trimmed === 'forever' || trimmed === 'навсегда' || trimmed === '∞') {
      void setSoftBan(row, kind, 'forever');
      return;
    }
    const days = Number(trimmed);
    if (!Number.isFinite(days) || days <= 0 || days > 3650) {
      flash('✗ ' + (ru ? 'некорректное число дней' : 'invalid number of days'));
      return;
    }
    void setSoftBan(row, kind, { days: Math.round(days) });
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
        setTelegramAuth(enabled);
        flash(ru ? (enabled ? 'Telegram-авторизация включена' : 'Telegram-авторизация выключена') : enabled ? 'Telegram auth enabled' : 'Telegram auth disabled');
      } else {
        const payload = await response.json().catch(() => ({}));
        flash(`✗ ${payload?.error ?? response.status}`);
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const saveSiteSettings = async () => {
    setSavingSettings(true);
    try {
      const response = await fetch('/api/admin/site-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: siteSettings }),
      });
      if (response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (payload?.settings) setSiteSettings(sanitizeSiteSettings(payload.settings));
        flash(ru ? 'Настройки сохранены — применяются при загрузке страницы' : 'Saved — applied on page load');
      } else {
        const payload = await response.json().catch(() => ({}));
        flash(`✗ ${payload?.error ?? response.status}`);
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const patchForm = (patch: Partial<SiteSettings>) => setSiteSettings({ ...siteSettings, ...patch });
  const patchDefaults = (patch: Partial<SiteSettings['lobbyDefaults']>) =>
    patchForm({ lobbyDefaults: { ...siteSettings.lobbyDefaults, ...patch } });
  const patchLimits = (patch: Partial<SiteSettings['lobbyLimits']>) =>
    patchForm({ lobbyLimits: { ...siteSettings.lobbyLimits, ...patch } });

  const matchPlayers = (players: AdminMatch['players']): Array<{ name: string; faction: number; uid: string | null }> => {
    if (!Array.isArray(players)) return [];
    return players
      .map((player) => {
        const source = typeof player === 'object' && player ? (player as { name?: string; faction?: number; uid?: string | null }) : { name: String(player) };
        return {
          name: String(source.name ?? '?'),
          faction: typeof source.faction === 'number' ? source.faction : 0,
          uid: typeof source.uid === 'string' && source.uid.length > 0 ? source.uid : null,
        };
      });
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

  // pending maps get their own quick-action section (also searchable)
  const pendingMaps = maps.filter((row) => {
    const q = mapQuery.trim().toLowerCase();
    if (q && !row.name.toLowerCase().includes(q) && !(row.ownerName ?? '').toLowerCase().includes(q)) return false;
    return row.status === 'pending';
  });
  const visibleCloudMaps = maps
    // the dedicated pending section covers pending when browsing everything
    .filter((row) => !(mapFilter === 'all' && row.status === 'pending'))
    .filter((row) => mapFilter === 'all' || (mapFilter === 'pending' ? row.status === 'pending' : row.visibility === mapFilter))
    .filter((row) => {
      const q = mapQuery.trim().toLowerCase();
      if (!q) return true;
      return row.name.toLowerCase().includes(q) || (row.ownerName ?? '').toLowerCase().includes(q);
    });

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
        {loadError && loadError.tab === tab && (
          <div className="adminNotice">
            {ru
              ? `Ошибка загрузки (HTTP ${loadError.code}). Если это 401/403 — перезайди в аккаунт (роль обновляется при входе); если 500 — проверь логи.`
              : `Load failed (HTTP ${loadError.code}). For 401/403 re-login (the role refreshes at sign-in); for 500 check the logs.`}
          </div>
        )}

        {tab === 'overview' && stats && (
          <>
            <div className="adminStats">
              <div className="statCard"><dt>{ru ? 'Игроков' : 'Users'}</dt><dd>{stats.users}</dd><dt>{ru ? `+${stats.usersToday} за сутки` : `+${stats.usersToday} today`}</dt></div>
              <div className="statCard"><dt>{ru ? 'Забанено' : 'Banned'}</dt><dd>{stats.banned}</dd></div>
              <div className="statCard"><dt>{ru ? 'Карт (публ/прив/офиц)' : 'Maps (pub/priv/off)'}</dt><dd>{stats.maps.public}/{stats.maps.private}/{stats.maps.official}</dd><dt>{ru ? `+${stats.maps.today} за сутки` : `+${stats.maps.today} today`}</dt></div>
              <div className="statCard"><dt>{ru ? 'Лобби сейчас' : 'Live lobbies'}</dt><dd>{liveLobbies.length}</dd><dt>{ru ? 'обновляется каждые 15 с' : 'refreshes every 15 s'}</dt></div>
              <div className="statCard"><dt>{ru ? 'Матчей (идёт/финиш/сутки)' : 'Matches (run/done/today)'}</dt><dd>{stats.matches.running}/{stats.matches.finished}/{stats.matches.today}</dd></div>
            </div>

            <h2 className="adminSubTitle">{ru ? `Живые лобби · ${liveLobbies.length}` : `Live lobbies · ${liveLobbies.length}`}</h2>
            {liveLobbies.length > 0 ? (
              <div className="adminTable">
                <div className="adminRow head">
                  <span>{ru ? 'Лобби' : 'Lobby'}</span><span>{ru ? 'Хост' : 'Host'}</span><span>{ru ? 'Карта' : 'Map'}</span><span>{ru ? 'Игроков' : 'Players'}</span><span>{ru ? 'Фаза' : 'Phase'}</span>
                </div>
                {liveLobbies.map((lobby) => (
                  <div key={lobby.id} className="adminRow">
                    <span title={lobby.id}>{lobby.name}</span>
                    <span>{lobby.hostName}</span>
                    <span className="dim">{lobby.mapName || '—'}</span>
                    <span>{lobby.players}/{lobby.maxPlayers}</span>
                    <span className="dim">{lobby.phase}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="dim">{ru ? 'Сейчас открытых лобби нет' : 'No open lobbies right now'}</div>
            )}
          </>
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
                          <button className="linkLike" onClick={() => void openUserDetail(row.id)} title={ru ? 'Открыть карточку игрока' : 'Open the player card'}>{row.username}</button>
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
                          <button className="segBtn" disabled={busy || !serverAuth} onClick={() => void resetAvatar(row)} title={ru ? 'Сбросить аватар (модерация)' : 'Reset avatar (moderation)'}>{ru ? 'аватар✗' : 'avatar✗'}</button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!loading && !unavailable && users.length === 0 && <div className="dim">{ru ? 'Никого не найдено' : 'Nobody found'}</div>}
            <Pager info={pageInfo.users} ru={ru} onPage={setPageUsers} />
          </>
        )}
        {tab === 'maps' && (
          <>
            <div className="mapsControls">
              <label className="fieldLabel">
                {ru ? 'Фильтр списка' : 'List filter'}
                <select className="fieldInput selectInput" value={mapFilter} onChange={(event) => setMapFilter(event.target.value as typeof mapFilter)}>
                  <option value="all">{ru ? 'все карты' : 'all maps'}</option>
                  <option value="public">public</option>
                  <option value="private">private</option>
                  <option value="official">official + {ru ? 'встроенные' : 'bundled'}</option>
                </select>
              </label>
              <input
                className="fieldInput"
                placeholder={ru ? 'Поиск по названию/автору…' : 'Search by name/owner…'}
                value={mapQuery}
                onChange={(event) => setMapQuery(event.target.value)}
                style={{ maxWidth: 260 }}
              />
              <span className="dim">{ru ? 'фильтр только показывает; смена видимости — кнопками на карточке' : 'the filter only shows; change visibility with the card buttons'}</span>
            </div>

            {pendingMaps.length > 0 && (
              <>
                <h2 className="adminSubTitle">{ru ? `На проверке · ${pendingMaps.length}` : `Pending review · ${pendingMaps.length}`}</h2>
                <div className="adminMapGrid">
                  {pendingMaps.map((row) => (
                    <AdminCloudCard
                      key={row.id}
                      row={row}
                      ru={ru}
                      lang={lang}
                      serverAuth={serverAuth}
                      onVisibility={(id, visibility) => void patchMap(id, visibility)}
                      onDelete={(id, name) => void deleteMap(id, name)}
                      onEdit={(target) => void editCloudMap(target)}
                      onModerate={(id, decision, note) => void moderateMap(id, decision, note)}
                      rejectReason={rejectReason}
                      onRejectReason={setRejectReason}
                    >
                      {rejectReason?.id === row.id && (
                        <div className="rejectReasonRow">
                          <input
                            className="fieldInput"
                            placeholder={ru ? 'Причина отклонения (обязательно)…' : 'Rejection reason (required)…'}
                            value={rejectReason.value}
                            onChange={(event) => setRejectReason({ id: row.id, value: event.target.value })}
                          />
                          <button className="segBtn dangerBtn" disabled={!rejectReason.value.trim()} onClick={() => void moderateMap(row.id, 'reject', rejectReason.value.trim())}>{ru ? 'отклонить' : 'reject'}</button>
                          <button className="segBtn" onClick={() => setRejectReason(null)}>{ru ? 'отмена' : 'cancel'}</button>
                        </div>
                      )}
                    </AdminCloudCard>
                  ))}
                </div>
              </>
            )}

            <h2 className="adminSubTitle">{ru ? `Карты игроков (облачные) · ${visibleCloudMaps.length}` : `Player maps (cloud) · ${visibleCloudMaps.length}`}</h2>
            {visibleCloudMaps.length > 0 ? (
              <div className="adminMapGrid">
                {visibleCloudMaps.map((row) => (
                  <AdminCloudCard
                    key={row.id}
                    row={row}
                    ru={ru}
                    lang={lang}
                    serverAuth={serverAuth}
                    onVisibility={(id, visibility) => void patchMap(id, visibility)}
                    onDelete={(id, name) => void deleteMap(id, name)}
                    onEdit={(target) => void editCloudMap(target)}
                    onModerate={(id, decision, note) => void moderateMap(id, decision, note)}
                    rejectReason={rejectReason}
                    onRejectReason={setRejectReason}
                  >
                    {rejectReason?.id === row.id && (
                      <div className="rejectReasonRow">
                        <input
                          className="fieldInput"
                          placeholder={ru ? 'Причина отклонения (обязательно)…' : 'Rejection reason (required)…'}
                          value={rejectReason.value}
                          onChange={(event) => setRejectReason({ id: row.id, value: event.target.value })}
                        />
                        <button className="segBtn dangerBtn" disabled={!rejectReason.value.trim()} onClick={() => void moderateMap(row.id, 'reject', rejectReason.value.trim())}>{ru ? 'отклонить' : 'reject'}</button>
                        <button className="segBtn" onClick={() => setRejectReason(null)}>{ru ? 'отмена' : 'cancel'}</button>
                      </div>
                    )}
                  </AdminCloudCard>
                ))}
              </div>
            ) : (
              !loading && !unavailable && !loadError && (
                <div className="dim">{maps.length === 0
                  ? (ru ? 'Облачных карт пока нет — игроки ещё не сохраняли карты из редактора' : 'No cloud maps yet — nobody has saved a map from the editor')
                  : (ru ? 'Ничего не подходит под фильтр/поиск' : 'Nothing matches the filter/search')}</div>
              )
            )}

            <Pager info={pageInfo.maps} ru={ru} onPage={setPageMaps} />

            {(mapFilter === 'all' || mapFilter === 'official') && (
              <>
                <h2 className="adminSubTitle">{ru ? `Встроенные карты (репозиторий) · ${builtinMaps.length}` : `Bundled maps (repository) · ${builtinMaps.length}`}</h2>
                <div className="adminMapGrid">
                  {builtinMaps.length > 0
                    ? builtinMaps.map((map) => (
                      <AdminBuiltinCard
                        key={map.id}
                        map={map}
                        ru={ru}
                        hidden={hiddenOfficialMaps.includes(map.id)}
                        onToggle={(target) => void toggleBuiltinMap(target)}
                        onEdit={editBuiltinMap}
                      />
                    ))
                    : <span className="dim">{ru ? `Загрузка ассетов… (${SKIRMISH_NAMES.length + CAMPAIGN_NAMES.length} шт.)` : `Loading assets… (${SKIRMISH_NAMES.length + CAMPAIGN_NAMES.length} total)`}</span>}
                </div>
              </>
            )}
          </>
        )}

        {tab === 'matches' && matches.length > 0 && (
          <div className="adminTable">
            <div className="adminRow head">
              <span>ID</span><span>{ru ? 'Режим' : 'Mode'}</span><span>{ru ? 'Игроки' : 'Players'}</span><span>{ru ? 'Карта' : 'Map'}</span>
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
                  <span className="adminActions">
                    {matchPlayers(row.players).length === 0 ? '—' : matchPlayers(row.players).map((player, index) => (
                      <button
                        key={`${player.name}-${index}`}
                        className="segBtn matchPlayerChip"
                        title={player.uid ? (ru ? 'Открыть карточку игрока' : 'Open the player card') : (ru ? 'Без аккаунта (гость хотсита)' : 'No account (hotseat guest)')}
                        disabled={!player.uid}
                        onClick={() => player.uid && void openUserDetail(player.uid)}
                      >
                        <span className={`playerSquare ${['blue', 'red', 'green', 'black', 'yellow', 'violet'][player.faction] ?? 'blue'}`} />
                        {player.name}
                      </button>
                    ))}
                  </span>
                  <span className="dim">{row.mapName ?? '—'}</span>
                  <span>{row.status === 'finished' ? (row.winnerTeam !== null ? `${ru ? 'команда' : 'team'} ${row.winnerTeam}` : '—') : <span className="dim">{row.status}</span>}</span>
                  <span className="dim">{duration !== null ? `${duration} мин` : '—'}</span>
                  <span className="dim">{new Date(row.startedAt).toLocaleString()}</span>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'matches' && matches.length === 0 && !loading && !unavailable && !loadError && (
          <div className="dim">{ru ? 'Матчей пока нет' : 'No matches yet'}</div>
        )}
        {tab === 'matches' && <Pager info={pageInfo.matches} ru={ru} onPage={setPageMatches} />}

        {tab === 'settings' && (
          <div className="settingsEditor">
            <h2 className="adminSubTitle">{ru ? 'Лобби по умолчанию (онлайн и хотсит)' : 'Lobby defaults (online & hotseat)'}</h2>
            <div className="settingsGrid">
              <label className="fieldLabel">
                {ru ? 'Стартовые деньги' : 'Starting money'}
                <input className="fieldInput" type="number" min={siteSettings.lobbyLimits.moneyMin} max={siteSettings.lobbyLimits.moneyMax} step={100}
                  value={siteSettings.lobbyDefaults.money}
                  onChange={(event) => patchDefaults({ money: Number(event.target.value) || 0 })} />
              </label>
              <label className="fieldLabel">
                {ru ? 'Макс. юнитов' : 'Max units'}
                <input className="fieldInput" type="number" min={siteSettings.lobbyLimits.maxUnitsMin} max={siteSettings.lobbyLimits.maxUnitsMax}
                  value={siteSettings.lobbyDefaults.maxUnits}
                  onChange={(event) => patchDefaults({ maxUnits: Number(event.target.value) || 0 })} />
              </label>
              <label className="fieldLabel">
                {ru ? 'Таймер хода' : 'Turn timer'}
                <select className="fieldInput" value={siteSettings.lobbyDefaults.turnSeconds}
                  onChange={(event) => patchDefaults({ turnSeconds: Number(event.target.value) })}>
                  {[0, 60, 120, 180, 300].map((seconds) => (
                    <option key={seconds} value={seconds}>{seconds === 0 ? (ru ? 'без таймера' : 'no timer') : `${seconds}s`}</option>
                  ))}
                </select>
              </label>
              <label className="fieldLabel">
                {ru ? 'Условия победы' : 'Victory'}
                <select className="fieldInput" value={siteSettings.lobbyDefaults.victoryMode}
                  onChange={(event) => patchDefaults({ victoryMode: event.target.value as SiteSettings['lobbyDefaults']['victoryMode'] })}>
                  <option value="default">{ru ? 'Классика' : 'Classic'}</option>
                  <option value="kings">{ru ? 'Убить героя' : 'Kill hero'}</option>
                  <option value="castles">{ru ? 'Захват замков' : 'Castles'}</option>
                  <option value="both">{ru ? 'Оба' : 'Both'}</option>
                </select>
              </label>
              <label className="fieldLabel">
                {ru ? 'Убийств для победы' : 'Kills to win'}
                <input className="fieldInput" type="number" min={0} max={30}
                  disabled={siteSettings.lobbyDefaults.victoryMode !== 'kings' && siteSettings.lobbyDefaults.victoryMode !== 'both'}
                  value={siteSettings.lobbyDefaults.victoryKills}
                  onChange={(event) => patchDefaults({ victoryKills: Math.max(0, Math.min(30, Number(event.target.value) || 0)) })} />
              </label>
              <div className="settingsRow">
                <span>{ru ? 'Авто-ход по таймауту' : 'Auto-play on timeout'}</span>
                <Toggle checked={siteSettings.lobbyDefaults.autoTimer} onChange={(value) => patchDefaults({ autoTimer: value })} />
              </div>
            </div>

            <h2 className="adminSubTitle">{ru ? 'Лимиты форм (мин/макс для игроков)' : 'Form limits (player min/max)'}</h2>
            <div className="settingsGrid">
              <label className="fieldLabel">
                {ru ? 'Деньги: мин' : 'Money: min'}
                <input className="fieldInput" type="number" min={0} max={1000000} value={siteSettings.lobbyLimits.moneyMin}
                  onChange={(event) => patchLimits({ moneyMin: Number(event.target.value) || 0 })} />
              </label>
              <label className="fieldLabel">
                {ru ? 'Деньги: макс' : 'Money: max'}
                <input className="fieldInput" type="number" min={0} max={1000000} value={siteSettings.lobbyLimits.moneyMax}
                  onChange={(event) => patchLimits({ moneyMax: Number(event.target.value) || 0 })} />
              </label>
              <label className="fieldLabel">
                {ru ? 'Юниты: мин' : 'Units: min'}
                <input className="fieldInput" type="number" min={1} max={500} value={siteSettings.lobbyLimits.maxUnitsMin}
                  onChange={(event) => patchLimits({ maxUnitsMin: Number(event.target.value) || 0 })} />
              </label>
              <label className="fieldLabel">
                {ru ? 'Юниты: макс' : 'Units: max'}
                <input className="fieldInput" type="number" min={1} max={500} value={siteSettings.lobbyLimits.maxUnitsMax}
                  onChange={(event) => patchLimits({ maxUnitsMax: Number(event.target.value) || 0 })} />
              </label>
            </div>
            <div className="dim">
              {ru
                ? 'Лимиты действуют в формах игроков. Жёсткие потолки сервера неизменны: деньги ≤ 200000, юниты ≤ 200, таймер ≤ 600s.'
                : 'Limits apply to the player forms. Hard server caps stay: money ≤ 200000, units ≤ 200, timer ≤ 600s.'}
            </div>

            <h2 className="adminSubTitle">{ru ? 'Регистрация и объявления' : 'Registration & announcements'}</h2>
            <div className="friendSection">
              <div className="settingsRow">
                <span>{ru ? 'Регистрация открыта' : 'Registration open'}
                  <div className="dim">{ru ? 'Выключи — новые аккаунты создаваться не будут (вход остаётся)' : 'Off — no new accounts can be created (sign-in still works)'}</div>
                </span>
                <Toggle checked={siteSettings.registrationOpen} onChange={(value) => patchForm({ registrationOpen: value })} />
              </div>
              <label className="fieldLabel">
                {ru ? 'Объявление в главном меню' : 'Main-menu announcement'}
                <input className="fieldInput" maxLength={200} placeholder={ru ? 'пусто = не показывать' : 'empty = hidden'}
                  value={siteSettings.motd}
                  onChange={(event) => patchForm({ motd: event.target.value })} />
              </label>
              <div className="settingsRow">
                <span>
                  {ru ? 'Авторизация/регистрация через Telegram' : 'Telegram sign-in / registration'}
                  <div className="dim">{ru
                    ? 'Скрывает кнопку Telegram на входе и в профиле и блокирует привязку/мини-приложение. Действует сразу, без передеплоя.'
                    : 'Hides the Telegram button on login/profile and blocks linking and the mini app. Applies instantly, no redeploy.'}</div>
                </span>
                <Toggle checked={telegramAuth} disabled={savingSettings} onChange={(value) => void toggleTelegramAuth(value)} />
              </div>
              {!serverAuth && <div className="dim">{ru ? 'Требуется база данных' : 'Requires the database'}</div>}
              <button className="menuButton" disabled={savingSettings || !serverAuth} onClick={() => void saveSiteSettings()}>
                {savingSettings ? '…' : (ru ? 'Сохранить настройки' : 'Save settings')}
              </button>
              <div className="dim">
                {ru ? 'Дефолты и лимиты применяются у игроков при загрузке страницы/открытии онлайна.' : 'Defaults and limits reach players on page load / when they open the online screen.'}
              </div>
            </div>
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
        {tab === 'audit' && <Pager info={pageInfo.audit} ru={ru} onPage={setPageAudit} />}
        {detailUserId && (
          <div className="modalBackdrop" onClick={() => setDetailUserId(null)}>
            <div className="panel adminUserModal" onClick={(event) => event.stopPropagation()}>
              <h2 className="panelTitle">{ru ? 'Карточка игрока' : 'Player card'}</h2>
              {!detailUser ? (
                <div className="dim">…</div>
              ) : (
                <>
                  <div className="adminUserCardHead">
                    <Avatar src={detailUser.avatar} name={detailUser.username} size={48} />
                    <div>
                      <div className="adminMapName">{detailUser.username}</div>
                      <span className="dim" title={detailUser.id}>{detailUser.id.slice(0, 8)}…</span>
                    </div>
                  </div>
                  <div className="adminUserCardGrid">
                    <span className="dim">{ru ? 'Отображаемый ник' : 'Display name'}</span>
                    <span className="renameRow">
                      <input className="fieldInput" maxLength={32} value={detailRename} onChange={(event) => setDetailRename(event.target.value)} placeholder={detailUser.username} />
                      <button className="segBtn" disabled={!serverAuth || detailRename === (detailUser.displayName ?? '')} onClick={() => void renameUser(detailUser)}>{ru ? 'ок' : 'set'}</button>
                    </span>
                    <span className="dim">{ru ? 'Статус' : 'Status'}</span>
                    <span>
                      {detailUser.role === 'admin' ? 'admin' : detailUser.supporterUntil && new Date(detailUser.supporterUntil) > new Date() ? (ru ? `поддержавший (до ${new Date(detailUser.supporterUntil).toLocaleDateString()})` : `supporter (till ${new Date(detailUser.supporterUntil).toLocaleDateString()})`) : (ru ? 'обычный' : 'normal')}
                      {detailUser.bannedAt ? <span className="dim"> · {ru ? 'бан' : 'banned'} {new Date(detailUser.bannedAt).toLocaleString()}</span> : null}
                      {detailUser.telegram ? ' ✈' : ''}
                    </span>
                    <span className="dim">{ru ? 'Баланс' : 'Balance'}</span>
                    <span>${detailUser.balanceUsd.toFixed(2)} {detailUser.totalDonatedUsd > 0 ? <span className="dim">(Σ ${detailUser.totalDonatedUsd.toFixed(2)})</span> : null}</span>
                    <span className="dim">W / L</span>
                    <span>{detailUser.wins} / {detailUser.losses}</span>
                    <span className="dim">{ru ? 'Карты' : 'Maps'}</span>
                    <span>{detailUser.mapCount}</span>
                    <span className="dim">{ru ? 'Регистрация' : 'Registered'}</span>
                    <span className="dim">{new Date(detailUser.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="adminActions" style={{ marginTop: 10 }}>
                    <span className="typeGroup">
                      {(['normal', 'supporter', 'admin'] as const).map((type) => (
                        <button key={type} className="segBtn" disabled={!serverAuth} onClick={() => void changeAccountType(detailUser, type)}>
                          {type === 'normal' ? (ru ? 'обычный' : 'normal') : type === 'supporter' ? (ru ? 'поддержавший' : 'supporter') : 'admin'}
                        </button>
                      ))}
                    </span>
                  </div>
                  <div className="adminActions" style={{ marginTop: 8 }}>
                    {detailUser.bannedAt
                      ? <button className="segBtn" disabled={!serverAuth} onClick={() => void patchUser(detailUser.id, { banned: false })}>{ru ? 'разбанить' : 'unban'}</button>
                      : <button className="segBtn dangerBtn" disabled={!serverAuth} onClick={() => { if (window.confirm(ru ? `Забанить ${detailUser.username}?` : `Ban ${detailUser.username}?`)) void patchUser(detailUser.id, { banned: true }); }}>{ru ? 'бан' : 'ban'}</button>}
                    <button className="segBtn" disabled={!serverAuth} onClick={() => void adjustBalance(detailUser, 1)}>{ru ? '+деньги' : '+money'}</button>
                    <button className="segBtn" disabled={!serverAuth} onClick={() => void adjustBalance(detailUser, -1)}>{ru ? '−деньги' : '−money'}</button>
                    <button className="segBtn" disabled={!serverAuth} onClick={() => void grantDonation(detailUser)}>{ru ? 'донат' : 'donate'}</button>
                    <button className="segBtn" disabled={!serverAuth} onClick={() => void resetPassword(detailUser)}>{ru ? 'пароль' : 'passwd'}</button>
                    <button className="segBtn" disabled={!serverAuth} onClick={() => void resetAvatar(detailUser)}>{ru ? 'аватар✗' : 'avatar✗'}</button>
                    <button className="segBtn" disabled={!serverAuth} title={ru ? 'Бан создания лобби (дни / forever)' : 'Lobby ban (days / forever)'} onClick={() => askSoftBan(detailUser, 'lobby')}>{ru ? 'бан лобби' : 'lobby ban'}</button>
                    <button className="segBtn" disabled={!serverAuth} title={ru ? 'Бан чата (дни / forever)' : 'Chat ban (days / forever)'} onClick={() => askSoftBan(detailUser, 'chat')}>{ru ? 'бан чата' : 'chat ban'}</button>
                    {(detailUser as AdminUser & { bans?: { lobbyBanUntil: string | null; chatBanUntil: string | null } }).bans?.lobbyBanUntil && (
                      <span className="dim">
                        {ru ? 'лобби до ' : 'lobby till '}
                        {(() => { const raw = (detailUser as AdminUser & { bans?: { lobbyBanUntil: string | null } }).bans?.lobbyBanUntil ?? ''; return raw.startsWith('9999') || raw.startsWith('infinity') ? '∞' : new Date(raw).toLocaleString(); })()}
                      </span>
                    )}
                    {(detailUser as AdminUser & { bans?: { chatBanUntil: string | null } }).bans?.chatBanUntil && (
                      <span className="dim">
                        {ru ? 'чат до ' : 'chat till '}
                        {(() => { const raw = (detailUser as AdminUser & { bans?: { chatBanUntil: string | null } }).bans?.chatBanUntil ?? ''; return raw.startsWith('9999') || raw.startsWith('infinity') ? '∞' : new Date(raw).toLocaleString(); })()}
                      </span>
                    )}
                  </div>
                  <div className="modalControls">
                    <button className="menuButton secondary" onClick={() => setDetailUserId(null)}>{tr(lang, 'close')}</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
