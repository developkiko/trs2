'use client';

import { useEffect, useState } from 'react';
import FloatingChat from './FloatingChat';
import type { LobbyEntry } from '@trs/shared';
import Toggle from '@/components/ui/Toggle';
import { tr, useGameStore, type OnlinePlayer, type VictoryMode } from '@/lib/gameStore';
import MiniMapCanvas, { resolveLobbyMap } from './MiniMapCanvas';
import InviteFriendsButton from './InviteFriends';
import PublicUserModal from './PublicUserModal';
import { IconCoin } from './icons';

function PlayerChipModal({ player, host, onClose }: { player: OnlinePlayer; host: boolean; onClose: () => void }) {
  const lang = useGameStore((state) => state.lang);
  const ru = lang === 'ru';
  const color = ['blue', 'red', 'green', 'black', 'yellow', 'violet'][player.faction] ?? 'blue';
  const isDbUser = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(player.uid);
  const [showProfile, setShowProfile] = useState(false);
  return (
    <div className="modalBackdrop" onClick={onClose}>
      <div className="panel profileChipPanel" onClick={(event) => event.stopPropagation()}>
        {showProfile ? (
          <>
            <PublicUserModal userId={player.uid} onClose={() => setShowProfile(false)} />
          </>
        ) : (
          <>
            <h2 className="panelTitle">
              <span className={`playerSquare ${color}`} /> {player.name}{host ? ' 👑' : ''}
            </h2>
            <div className="settingsRow"><span>{ru ? 'Роль' : 'Role'}</span><span>{player.faction >= 0 ? (ru ? 'Игрок' : 'Player') : (ru ? 'Зритель' : 'Spectator')}</span></div>
            <div className="settingsRow"><span>{ru ? 'Статус' : 'Status'}</span><span>{player.ready ? (ru ? 'Готов' : 'Ready') : '…'}</span></div>
            <div className="modalControls">
              {isDbUser && (
                <button className="menuButton" onClick={() => setShowProfile(true)}>{ru ? 'Профиль' : 'Profile'}</button>
              )}
              <button className="menuButton secondary" onClick={onClose}>{tr(lang, 'close')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function OnlineScreen() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const online = useGameStore((state) => state.online);
  const mapList = useGameStore((state) => state.mapList);
  const cloudMaps = useGameStore((state) => state.cloudMaps);
  const createOnlineLobby = useGameStore((state) => state.createOnlineLobby);
  const connectOnline = useGameStore((state) => state.connectOnline);
  const disconnectOnline = useGameStore((state) => state.disconnectOnline);
  const setScreen = useGameStore((state) => state.setScreen);
  const realtimeUrl = useGameStore((state) => state.realtimeUrl);
  const updateSetup = useGameStore((state) => state.updateSetup);
  const setup = useGameStore((state) => state.setup);
  const onlineNotice = useGameStore((state) => state.onlineNotice);
  const siteSettings = useGameStore((state) => state.siteSettings);
  const refreshSiteSettings = useGameStore((state) => state.refreshSiteSettings);
  const initOnlineSetup = useGameStore((state) => state.initOnlineSetup);

  // the worker bundles s0..s11 only (s12 = Move Lab test map) and accepts inline
  // payloads for public cloud maps; the admin can hide bundled maps site-wide
  const onlineMaps = mapList.filter((map) => map.id !== 's12' && !siteSettings.hiddenOfficialMaps.includes(map.id));
  const publicCloudMaps = cloudMaps.filter((entry) => entry.map && (entry.visibility === 'public' || entry.visibility === 'official'));

  const [lobbies, setLobbies] = useState<LobbyEntry[]>([]);
  const [mapId, setMapId] = useState('s0');
  const [name, setName] = useState('');
  const [turnSeconds, setTurnSeconds] = useState(120);
  const [autoTimer, setAutoTimer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [lobbyBanUntil, setLobbyBanUntil] = useState<string | null>(null);
  const lobbyBanned = Boolean(lobbyBanUntil && new Date(lobbyBanUntil) > new Date());
  const [profileOf, setProfileOf] = useState<OnlinePlayer | null>(null);

  // auto lobby name from the nickname — still renameable in the form
  useEffect(() => {
    if (user) setName((current) => current || `Лобби ${user.username}`);
  }, [user]);

  // admin-configured lobby defaults (refreshed every time the screen opens)
  useEffect(() => {
    void refreshSiteSettings();
    initOnlineSetup();
    if (useGameStore.getState().serverAuth) {
      fetch('/api/profile')
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => setLobbyBanUntil(String(data?.lobbyBanUntil ?? '') || null))
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setTurnSeconds(siteSettings.lobbyDefaults.turnSeconds);
    setAutoTimer(siteSettings.lobbyDefaults.autoTimer);
  }, [siteSettings]);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(`${realtimeUrl()}/lobbies`);
        const data = await response.json();
        if (!cancelled && Array.isArray(data)) setLobbies(data as LobbyEntry[]);
      } catch {
        // keep the previous list on network hiccups
      }
    };
    void poll();
    const timer = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [realtimeUrl, online?.status]);

  const ru = lang === 'ru';

  // ------------------------------------------------------------- in-room
  if (online) {
    const iAmHost = online.uid === online.hostUid;
    const seated = online.players.filter((player) => player.faction >= 0);
    const canStart = iAmHost && seated.length >= 2 && online.status === 'lobby';
    const cfg = online.config;
    const victoryText = cfg.victoryMode === 'kings' || cfg.victoryMode === 'both'
      ? `${ru ? 'Убить героя' : 'Kill hero'} ×${cfg.victoryKills ?? 0}${(cfg.victoryKills ?? 0) === 0 ? (ru ? ' (∞)' : ' (∞)') : ''}${cfg.victoryMode === 'both' ? ` + ${ru ? 'замки' : 'castles'}` : ''}`
      : cfg.victoryMode === 'castles' ? (ru ? 'Захват всех замков' : 'Capture all castles') : (ru ? 'Классика' : 'Classic');
    return (
      <main className="menuShell">
        {profileOf && <PlayerChipModal player={profileOf} host={profileOf.uid === online.hostUid} onClose={() => setProfileOf(null)} />}
        <div className="panel menuPanel onlineRoom">
          <h1 className="panelTitle">{tr(lang, 'lobby')}</h1>
          <div className="settingsRow"><span>{tr(lang, 'map')}</span><span>{cfg.mapName}</span></div>
          <div className="settingsRow"><span>{tr(lang, 'startingMoney')}</span><span><IconCoin size={12} /> {cfg.money}</span></div>
          <div className="settingsRow"><span>{tr(lang, 'maxUnits')}</span><span>{cfg.maxUnits}</span></div>
          <div className="settingsRow"><span>{ru ? 'Условия победы' : 'Victory'}</span><span>{victoryText}</span></div>
          <div className="settingsRow">
            <span>{tr(lang, 'turnTime')}</span>
            <span>{cfg.turnSeconds > 0 ? `${cfg.turnSeconds}s${cfg.autoTimer ? (ru ? ' · авто' : ' · auto') : ''}` : (ru ? 'без таймера' : 'no timer')}</span>
          </div>
          <div className="roomPlayers">
            {seated.length === 0 && <div className="dim">…</div>}
            {seated.map((player) => (
              <button key={player.uid} className="roomPlayer linkLike" onClick={() => setProfileOf(player)}>
                <span className={`playerSquare ${['blue', 'red', 'green', 'black', 'yellow', 'violet'][player.faction] ?? 'blue'}`} />
                <span className="roomPlayerName">{player.name}{player.uid === online.hostUid ? ' 👑' : ''}{player.connected === false ? ' ⚡' : ''}</span>
              </button>
            ))}
          </div>
          {online.status === 'lobby' && iAmHost && (
            <InviteFriendsButton seatedCount={seated.length} />
          )}
          {online.status === 'connecting' && <div className="dim">{tr(lang, 'loading')}</div>}
          {online.status === 'error' && <div className="loginError">{online.error}</div>}
          {online.error && online.status !== 'error' && <div className="loginError dim">{online.error}</div>}
          {canStart && (
            <button className="menuButton" onClick={() => online.ws?.send(JSON.stringify({ t: 'start' }))}>
              {tr(lang, 'start')}
            </button>
          )}
          {online.status === 'lobby' && !canStart && (
            <div className="dim">
              {iAmHost
                ? (ru ? `Ждём игроков (${seated.length}/2)…` : `Waiting for players (${seated.length}/2)…`)
                : (ru ? 'Ожидание хоста…' : 'Waiting for the host…')}
            </div>
          )}
          <button className="menuButton secondary" onClick={() => { disconnectOnline(); setScreen('menu'); }}>
            {tr(lang, 'back')}
          </button>
        </div>
      </main>
    );
  }

  // ------------------------------------------------------------- browser
  const create = async () => {
    useGameStore.setState({ onlineNotice: null });
    setBusy(true);
    if (setup) {
      updateSetup({}); // ensure setup exists for money/maxUnits/victory passthrough
    }
    const mapLabel = mapId.startsWith('cloud:')
      ? publicCloudMaps.find((entry) => entry.id === mapId)?.name ?? mapId
      : mapId;
    const result = await createOnlineLobby({
      name: name.trim() || `${lobbyName} · ${mapLabel}`,
      mapId,
      turnSeconds,
      autoTimer,
    });
    setBusy(false);
    if (result.ok && result.id) {
      useGameStore.setState({ onlineNotice: null });
      await connectOnline(result.id);
    } else {
      useGameStore.setState({
        onlineNotice:
          result.error === 'no-token'
            ? ru
              ? 'Нет входа в аккаунт — перезайди и попробуй снова'
              : 'Not signed in — log in again and retry'
            : ru
              ? 'Не удалось создать лобби — попробуй ещё раз'
              : 'Failed to create the lobby — try again',
      });
    }
  };

  const victoryOptions: Array<{ value: VictoryMode; label: string }> = [
    { value: 'default', label: ru ? 'Классика' : 'Classic' },
    { value: 'kings', label: ru ? 'Убить героя' : 'Kill hero' },
    { value: 'castles', label: ru ? 'Захват замков' : 'Castles' },
    { value: 'both', label: ru ? 'Оба' : 'Both' },
  ];

  const moneyLimits = siteSettings.lobbyLimits;
  const moneyHint = `${moneyLimits.moneyMin}–${moneyLimits.moneyMax}`;
  const unitsHint = `${moneyLimits.maxUnitsMin}–${moneyLimits.maxUnitsMax}`;
  const lobbyNameDefault = `Лобби ${user?.username ?? (ru ? 'Хост' : 'Host')}`;
  const lobbyName = name.trim() || lobbyNameDefault;

  const lobbyList = (
    <div className="lobbyList">
      {lobbies.length === 0 && <div className="dim">{ru ? 'Пока пусто — создай комнату первым' : 'Empty — create the first room'}</div>}
      {lobbies.map((lobby) => (
        <div key={lobby.id} className="lobbyRow">
          <span className="lobbyThumb" title={lobby.mapName}>
            <MiniMapCanvas map={resolveLobbyMap(lobby.mapId)} />
          </span>
          <span className="lobbyName">{lobby.name}</span>
          <span className="dim">{lobby.mapName} · {lobby.hostName}</span>
          <button className="menuButton compact" onClick={() => { useGameStore.setState({ onlineNotice: null }); connectOnline(lobby.id); }}>
            {tr(lang, 'join')} ({lobby.players}/{lobby.maxPlayers})
          </button>
        </div>
      ))}
    </div>
  );

  const createForm = (
    <section className="setupParams">
      <label className="fieldLabel">
        {tr(lang, 'mapName')}
        <input className="fieldInput" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder={lobbyNameDefault} />
      </label>
      <label className="fieldLabel">
        {tr(lang, 'map')}
        <select className="fieldInput" value={mapId} onChange={(event) => setMapId(event.target.value)}>
          <optgroup label={ru ? '— Официальные —' : '— Official —'}>
            {onlineMaps.map((map) => (
              <option key={map.id} value={map.id}>{map.name}</option>
            ))}
          </optgroup>
          {publicCloudMaps.length > 0 && (
            <optgroup label={ru ? '— Публичные карты игроков —' : '— Public player maps —'}>
              {publicCloudMaps.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {setup && (
        <>
          <label className="fieldLabel">
            {tr(lang, 'startingMoney')}
            <input
              className="fieldInput"
              type="number"
              min={moneyLimits.moneyMin}
              max={moneyLimits.moneyMax}
              step={100}
              value={setup.money}
              onChange={(event) => updateSetup({ money: Math.max(moneyLimits.moneyMin, Math.min(moneyLimits.moneyMax, Number(event.target.value) || moneyLimits.moneyMin)) })}
            />
            <span className="fieldHint">{moneyHint}</span>
          </label>
          <label className="fieldLabel">
            {tr(lang, 'maxUnits')}
            <input
              className="fieldInput"
              type="number"
              min={moneyLimits.maxUnitsMin}
              max={moneyLimits.maxUnitsMax}
              value={setup.maxUnits}
              onChange={(event) => updateSetup({ maxUnits: Math.max(moneyLimits.maxUnitsMin, Math.min(moneyLimits.maxUnitsMax, Math.round(Number(event.target.value) || moneyLimits.maxUnitsMin))) })}
            />
            <span className="fieldHint">{unitsHint}</span>
          </label>
          <label className="fieldLabel">
            {ru ? 'Условия победы' : 'Victory'}
            <span className="victoryControls">
              <select
                className="fieldInput victorySelect"
                value={setup.victoryMode}
                onChange={(event) => updateSetup({ victoryMode: event.target.value as VictoryMode })}
              >
                {victoryOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <input
                className="fieldInput victoryKills"
                type="number"
                min={0}
                max={30}
                value={setup.victoryKills}
                disabled={setup.victoryMode !== 'kings' && setup.victoryMode !== 'both'}
                onChange={(event) => updateSetup({ victoryKills: Math.max(0, Math.min(30, Math.round(Number(event.target.value) || 0))) })}
              />
              <span className="fieldHint">0–30</span>
            </span>
          </label>
        </>
      )}
      <label className="fieldLabel">
        {tr(lang, 'turnTime')}
        <select className="fieldInput" value={turnSeconds} onChange={(event) => setTurnSeconds(Number(event.target.value))}>
          {[0, 60, 120, 180, 300].map((seconds) => (
            <option key={seconds} value={seconds}>{seconds === 0 ? (ru ? 'без таймера' : 'no timer') : `${seconds}s`}</option>
          ))}
        </select>
      </label>
      <div className="settingsRow">
        <span title={ru ? 'По истечении таймера юнит завершает ход сам (атака по ближайшей цели, если возможна); когда все походили и купить нечего — ход завершается' : 'On timeout the unit finishes itself (auto-attacks nearest valid target); when all units acted and nothing to buy — the turn ends'}>
          {ru ? 'Авто-ход по таймауту' : 'Auto-play on timeout'}
        </span>
        <Toggle checked={autoTimer} onChange={setAutoTimer} />
      </div>
      <button className="menuButton" disabled={busy} onClick={create}>
        {busy ? '…' : tr(lang, 'createLobby')}
      </button>
    </section>
  );

  return (
    <main className="menuShell wide">
      <div className="panel setupPanel onlinePanel">
        <h1 className="panelTitle">{tr(lang, 'onlineLobbies')}</h1>

        {onlineNotice && <div className="savedNote">{onlineNotice}</div>}
        <div className="lobbyListScroll">
          {lobbyList}
        </div>

        <button
          className="menuButton createLobbyBtn"
          disabled={busy || lobbyBanned}
          title={lobbyBanned && lobbyBanUntil ? (ru ? `Создание лобби заблокировано до ${new Date(lobbyBanUntil).toLocaleString()}` : `Lobby creation banned until ${new Date(lobbyBanUntil).toLocaleString()}`) : ''}
          onClick={() => setCreateOpen(true)}
        >
          {lobbyBanned ? (ru ? 'Создание лобби заблокировано' : 'Lobby creation banned') : tr(lang, 'createLobby')}
        </button>

        {createOpen && (
          <div className="modalBackdrop" onClick={() => setCreateOpen(false)}>
            <div className="panel createLobbyModal" onClick={(event) => event.stopPropagation()}>
              <h2 className="panelTitle">{tr(lang, 'createLobby')}</h2>
              {createForm}
              <div className="modalControls">
                <button className="menuButton secondary" onClick={() => setCreateOpen(false)}>{tr(lang, 'back')}</button>
              </div>
            </div>
          </div>
        )}

        <div className="modalControls">
          <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
        </div>
      </div>
      <FloatingChat />
    </main>
  );
}
