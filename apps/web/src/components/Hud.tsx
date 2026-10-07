'use client';

import { useEffect, useRef, useState } from 'react';
import { ALL_FACTION_NAMES } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconBurger, IconHourglass } from './icons';

function pingClass(ping: number): string {
  if (ping < 120) return 'netGood';
  if (ping < 300) return 'netMid';
  return 'netBad';
}

export default function Hud() {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const version = useGameStore((state) => state.version);
  const gameStartedAt = useGameStore((state) => state.gameStartedAt);
  const settings = useGameStore((state) => state.settings);
  const setGameMenuOpen = useGameStore((state) => state.setGameMenuOpen);
  const online = useGameStore((state) => state.online);
  const ru = useGameStore((state) => state.lang) === 'ru';
  const onlinePing = useGameStore((state) => state.onlinePing);
  const timerExpires = useGameStore((state) => state.onlineTimerExpires);
  const [now, setNow] = useState(() => Date.now());
  const [fps, setFps] = useState(0);
  const frames = useRef(0);
  const lastFpsAt = useRef(performance.now());

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      frames.current += 1;
      const t = performance.now();
      if (t - lastFpsAt.current >= 1000) {
        setFps(frames.current);
        frames.current = 0;
        lastFpsAt.current = t;
        setNow(Date.now());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const isMyTurn = engine !== null && online?.status === 'running' && online.seatFaction === engine.currentFaction;
  const secondsLeft = timerExpires && isMyTurn ? Math.max(0, Math.ceil((timerExpires - now) / 1000)) : null;

  if (!engine) return null;

  const activePlayers = engine.players;
  const currentIndex = engine.turnOrder.indexOf(engine.currentFaction);
  const hasTeams = new Set(activePlayers.map((player) => player.team)).size > 1;

  // ------------------------------------------------ online statuses (item 10)
  const onlineOnly = online !== null;
  const roomPlayers = online?.players ?? [];
  const spectators = roomPlayers.filter((player) => player.faction < 0);
  // factions present at battle start were stashed in matchStats on first sync;
  // a faction is defeated when it has no units and no owned castles left
  const aliveFactions = new Set(engine.units.map((unit) => unit.faction));
  for (const tile of engine.tiles) {
    if (tile >= 100 && tile < 112) aliveFactions.add(((tile - 100) >> 1) + 1);
    if (tile >= 38 && tile < 46 && (tile - 38) % 2 === 0) aliveFactions.add(((tile - 38) >> 1) + 1);
  }
  const startFactions = activePlayers.map((player) => player.faction);
  const isDefeated = (faction: number): boolean => startFactions.includes(faction) && !aliveFactions.has(faction);
  const statusOf = (faction: number): 'defeated' | 'left' | 'off' | 'on' | null => {
    if (!onlineOnly || isDefeated(faction)) return isDefeated(faction) ? 'defeated' : null;
    const room = roomPlayers.find((player) => player.faction === faction);
    if (!room) return 'left';
    return room.connected === false ? 'off' : 'on';
  };
  const statusTitle: Record<string, string> = ru
    ? { defeated: 'выбыл', left: 'покинул матч', off: 'отключился', on: 'на связи' }
    : { defeated: 'defeated', left: 'left the match', off: 'disconnected', on: 'connected' };
  const statusIcon: Record<string, string> = { defeated: '☠', left: '⎋', off: '✕', on: '●' };
  const statusClass: Record<string, string> = { defeated: 'pStat defeated', left: 'pStat left', off: 'pStat off', on: 'pStat on' };

  const seconds = Math.max(0, Math.floor((now - gameStartedAt) / 1000));
  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="gameHud">
      <div className="topHud">
        <span className="hudTime">
          <span className="timeLine">
            <span className="label">{tr(lang, 'gameRunning')}</span> <span className="value">{time}</span>
          </span>
          <span className="roundLine">
            <span className="label">{tr(lang, 'round')}:</span> <span className="value">{engine.round}</span>
          </span>
          {settings.showFps && <span className="fps">{fps} {tr(lang, 'fps')}</span>}
        </span>
        <span className="playerSquares">
          {activePlayers.map((player, i) => {
            const color = ALL_FACTION_NAMES[player.faction];
            const isActive = player.faction === engine.currentFaction;
            const cls = `playerSquare ${color}${isActive ? ' active' : i === (currentIndex + 1) % activePlayers.length && !isActive ? ' next' : ''}`;
            return (
              <span key={player.faction} className="sqWrap">
                {hasTeams && i > 0 && activePlayers[i - 1].team !== player.team && <span className="teamSep" />}
                <span className={cls}>
                  <small>{hasTeams ? player.team : ''}</small>
                </span>
                {statusOf(player.faction) && (
                  <span className={statusClass[statusOf(player.faction) as string]} title={statusTitle[statusOf(player.faction) as string]}>
                    {statusIcon[statusOf(player.faction) as string]}
                  </span>
                )}
                <span className="sqGold">{engine.gold[player.faction]}</span>
              </span>
            );
          })}
        </span>
        <span className="topHudControls">
          {secondsLeft !== null && <span className={`timerChip${secondsLeft <= 10 ? ' urgent' : ''}`}><IconHourglass size={11} /> {secondsLeft}s</span>}
          {onlineOnly && spectators.length > 0 && (
            <span className="netChip" title={ru ? 'Зрители' : 'Spectators'}>👁 {spectators.length}</span>
          )}
          {settings.showNet && online && onlinePing !== null && (
            <span className={`netChip ${pingClass(onlinePing)}`}>⇅ {onlinePing}ms</span>
          )}
          <button className="menuButton compact" onClick={() => setGameMenuOpen(true)} title={lang === 'ru' ? 'Меню игры' : 'Game menu'}>
            <IconBurger size={16} />
          </button>
        </span>
      </div>
      <span className="hudVersion" aria-hidden>{version % 2 === 0 ? '·' : '•'}</span>
    </div>
  );
}
