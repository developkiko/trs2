'use client';

import { useState } from 'react';
import { ALL_FACTION_NAMES } from '@trs/shared';
import { tr, useGameStore } from '@/lib/gameStore';

/** Victory banner colored by the winner (team colors stack), with match stats. */
export default function VictoryOverlay() {
  const lang = useGameStore((state) => state.lang);
  const victory = useGameStore((state) => state.victory);
  const matchStats = useGameStore((state) => state.matchStats);
  const engine = useGameStore((state) => state.engine);
  const setScreen = useGameStore((state) => state.setScreen);
  const startBattle = useGameStore((state) => state.startBattle);
  const setup = useGameStore((state) => state.setup);
  const [showStats, setShowStats] = useState(false);

  if (!victory) return null;
  const ru = lang === 'ru';

  const winnerColors = victory.winnerFactions
    .map((faction) => ALL_FACTION_NAMES[faction] ?? 'blue')
    .map((name) => `rgb(var(--fc-${name}))`);
  const strip = winnerColors.length > 0
    ? `linear-gradient(90deg, ${winnerColors.join(', ')})`
    : 'linear-gradient(90deg, #666, #999)';
  const isTeamWin = victory.winnerFactions.length > 1;
  const durationMs = matchStats.startedAt > 0 ? Date.now() - matchStats.startedAt : 0;
  const minutes = Math.max(1, Math.round(durationMs / 60000));

  const statRows = Object.entries(matchStats.perFaction)
    .map(([faction, stats]) => {
      const f = Number(faction);
      return {
        faction: f,
        name: engine?.players.find((player) => player.faction === f)?.nickname ?? `P${f + 1}`,
        color: `rgb(var(--fc-${ALL_FACTION_NAMES[f] ?? 'blue'}))`,
        ...stats,
      };
    })
    .sort((a, b) => (victory.winnerFactions.includes(b.faction) ? 1 : 0) - (victory.winnerFactions.includes(a.faction) ? 1 : 0));

  return (
    <div className="modalBackdrop victoryBackdrop">
      <div className="panel victoryPanel">
        <div className="victoryStrip" style={{ background: strip }} />
        <h1 className="victoryTitle">{victory.winnerTeam === null ? '—' : isTeamWin ? (ru ? `Победа команды ${victory.winnerTeam}` : `Team ${victory.winnerTeam} wins`) : tr(lang, 'victory')}</h1>
        <p className="victoryWinners">{victory.winners || '—'}</p>
        <div className="victoryBrief">
          <span>{ru ? `Раундов: ${matchStats.rounds}` : `Rounds: ${matchStats.rounds}`}</span>
          <span>{ru ? `Длительность: ~${minutes} мин` : `Duration: ~${minutes} min`}</span>
        </div>
        <div className="modalControls">
          <button className="menuButton" onClick={() => setShowStats(!showStats)}>{ru ? 'Статистика матча' : 'Match stats'}</button>
          {setup && <button className="menuButton" onClick={startBattle}>{tr(lang, 'restart')}</button>}
          <button className="menuButton secondary" onClick={() => { if (useGameStore.getState().online) useGameStore.getState().disconnectOnline(); setScreen('menu'); }}>{tr(lang, 'main')}</button>
        </div>
        {showStats && (
          <div className="victoryStats">
            <table className="victoryStatsTable">
              <thead>
                <tr>
                  <th>{ru ? 'Игрок' : 'Player'}</th>
                  <th title={ru ? 'Убито юнитов' : 'Units killed'}>{ru ? 'Убил' : 'Kills'}</th>
                  <th title={ru ? 'Потери' : 'Losses'}>{ru ? 'Потери' : 'Lost'}</th>
                  <th title={ru ? 'Захвачено зданий' : 'Buildings captured'}>{ru ? 'Захват' : 'Captured'}</th>
                  <th title={ru ? 'Поднято скелетов' : 'Skeletons raised'}>{ru ? 'Скелеты' : 'Raised'}</th>
                </tr>
              </thead>
              <tbody>
                {statRows.length === 0 && (
                  <tr><td colSpan={5} className="dim">{ru ? 'Статистика недоступна' : 'Stats unavailable'}</td></tr>
                )}
                {statRows.map((row) => (
                  <tr key={row.faction} className={victory.winnerFactions.includes(row.faction) ? 'winner' : ''}>
                    <td><span className="playerSquare" style={{ background: row.color }} /> {row.name}</td>
                    <td>{row.kills}</td>
                    <td>{row.losses}</td>
                    <td>{row.captured}</td>
                    <td>{row.raised}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
