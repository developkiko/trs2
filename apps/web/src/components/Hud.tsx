'use client';

import { useEffect, useRef, useState } from 'react';
import { ALL_FACTION_NAMES } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';

export default function Hud() {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const version = useGameStore((state) => state.version);
  const gameStartedAt = useGameStore((state) => state.gameStartedAt);
  const setScreen = useGameStore((state) => state.setScreen);
  const aiBusy = useGameStore((state) => state.aiBusy);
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

  if (!engine) return null;


  const activePlayers = engine.players;
  const currentIndex = engine.turnOrder.indexOf(engine.currentFaction);
  const hasTeams = new Set(activePlayers.map((player) => player.team)).size > 1;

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
          <span className="fps">{fps} {tr(lang, 'fps')}</span>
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
                <span className="sqGold">{engine.gold[player.faction]}</span>
              </span>
            );
          })}
        </span>
        <span className="topHudControls">
          {aiBusy && <span className="aiBadge">🤖 {useGameStore.getState().lang === 'ru' ? 'ИИ думает…' : 'AI thinking…'}</span>}
          <button className="menuButton compact" onClick={() => setScreen('menu')} title="Menu">
            ☰
          </button>
        </span>
      </div>
      <span className="hudVersion" aria-hidden>{version % 2 === 0 ? '·' : '•'}</span>
    </div>
  );
}
