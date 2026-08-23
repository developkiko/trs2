'use client';

import { useEffect, useState } from 'react';
import type { LobbyEntry } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';

export default function OnlineScreen() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const online = useGameStore((state) => state.online);
  const mapList = useGameStore((state) => state.mapList);
  const createOnlineLobby = useGameStore((state) => state.createOnlineLobby);
  const connectOnline = useGameStore((state) => state.connectOnline);
  const disconnectOnline = useGameStore((state) => state.disconnectOnline);
  const setScreen = useGameStore((state) => state.setScreen);
  const realtimeUrl = useGameStore((state) => state.realtimeUrl);

  const [lobbies, setLobbies] = useState<LobbyEntry[]>([]);
  const [mapId, setMapId] = useState('s0');
  const [name, setName] = useState('');
  const [turnSeconds, setTurnSeconds] = useState(120);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(`${realtimeUrl()}/lobbies`);
        const data = await response.json();
        if (!cancelled && Array.isArray(data)) setLobbies(data as LobbyEntry[]);
      } catch {
        if (!cancelled) setLobbies((current) => current);
      }
    };
    void poll();
    const timer = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [realtimeUrl, online?.status]);

  // in-room view
  if (online) {
    const isHost = online.players.find((player) => player.uid === online.hostUid);
    const seated = online.players.filter((player) => player.faction >= 0);
    const canStart = isHost && seated.length >= 2 && online.status === 'lobby';
    return (
      <main className="menuShell">
        <div className="panel menuPanel onlineRoom">
          <h1 className="panelTitle">{tr(lang, 'lobby')}</h1>
          <div className="settingsRow"><span>{tr(lang, 'map')}</span><span>{online.config.mapName}</span></div>
          {online.config.turnSeconds > 0 && (
            <div className="settingsRow"><span>{tr(lang, 'turnTime')}</span><span>{online.config.turnSeconds}s</span></div>
          )}
          <div className="roomPlayers">
            {seated.length === 0 && <div className="dim">…</div>}
            {seated.map((player) => (
              <div key={player.uid} className={`roomPlayer ${['blue', 'red'][player.faction] ?? ''}`}>
                <span className={`playerSquare ${['blue', 'red', 'green', 'black', 'yellow', 'violet'][player.faction] ?? 'blue'}`} />
                <span>{player.name}{player.uid === online.hostUid ? ' 👑' : ''}</span>
              </div>
            ))}
          </div>
          {online.status === 'connecting' && <div className="dim">{tr(lang, 'loading')}</div>}
          {online.status === 'error' && <div className="loginError">{online.error}</div>}
          {online.error && online.status !== 'error' && <div className="loginError dim">{online.error}</div>}
          {canStart && (
            <button
              className="menuButton"
              onClick={() => online.ws?.send(JSON.stringify({ t: 'start' }))}
            >
              {tr(lang, 'start')}
            </button>
          )}
          {online.status === 'lobby' && !canStart && (
            <div className="dim">{lang === 'ru' ? 'Ожидание игроков…' : 'Waiting for players…'}</div>
          )}
          <button className="menuButton secondary" onClick={() => { disconnectOnline(); setScreen('menu'); }}>
            {tr(lang, 'back')}
          </button>
        </div>
      </main>
    );
  }

  const create = async () => {
    setBusy(true);
    const result = await createOnlineLobby({
      name: name.trim() || `${user?.username ?? 'Host'} [${mapId}]`,
      mapId,
      turnSeconds,
    });
    setBusy(false);
    if (result.ok && result.id) {
      await connectOnline(result.id);
    }
  };

  return (
    <main className="menuShell wide">
      <div className="panel setupPanel onlinePanel">
        <h1 className="panelTitle">{tr(lang, 'onlineLobbies')}</h1>

        <section className="setupParams">
          <label className="fieldLabel">
            {tr(lang, 'mapName')}
            <input className="fieldInput" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder={lang === 'ru' ? 'Название комнаты' : 'Room name'} />
          </label>
          <label className="fieldLabel">
            {tr(lang, 'map')}
            <select className="fieldInput" value={mapId} onChange={(event) => setMapId(event.target.value)}>
              {mapList.map((map) => (
                <option key={map.id} value={map.id}>{map.name}</option>
              ))}
            </select>
          </label>
          <label className="fieldLabel">
            {tr(lang, 'turnTime')}
            <select className="fieldInput" value={turnSeconds} onChange={(event) => setTurnSeconds(Number(event.target.value))}>
              {[0, 60, 120, 180, 300].map((seconds) => (
                <option key={seconds} value={seconds}>{seconds === 0 ? (lang === 'ru' ? 'без таймера' : 'no timer') : `${seconds}s`}</option>
              ))}
            </select>
          </label>
          <button className="menuButton" disabled={busy} onClick={create}>
            {busy ? '…' : tr(lang, 'createLobby')}
          </button>
        </section>

        <h3 className="onlineListTitle">{tr(lang, 'onlineLobbies')}</h3>
        <div className="lobbyList">
          {lobbies.length === 0 && <div className="dim">{lang === 'ru' ? 'Пока пусто — создай комнату первым' : 'Empty — create the first room'}</div>}
          {lobbies.map((lobby) => (
            <div key={lobby.id} className="lobbyRow">
              <span className="lobbyName">{lobby.name}</span>
              <span className="dim">{lobby.mapName} · {lobby.hostName}</span>
              <button className="menuButton compact" onClick={() => connectOnline(lobby.id)}>
                {tr(lang, 'join')} ({lobby.players}/{lobby.maxPlayers})
              </button>
            </div>
          ))}
        </div>

        <div className="modalControls">
          <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
        </div>
      </div>
    </main>
  );
}
