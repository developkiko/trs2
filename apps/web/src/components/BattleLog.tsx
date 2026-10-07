'use client';

import { useState } from 'react';
import { ALL_FACTION_NAMES } from '@trs/shared';
import { useGameStore } from '@/lib/gameStore';
import PublicUserModal from './PublicUserModal';

/** Slide-in battle log + players list (newest first). */
export default function BattleLog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lang = useGameStore((state) => state.lang);
  const battleLog = useGameStore((state) => state.battleLog);
  const engine = useGameStore((state) => state.engine);
  const online = useGameStore((state) => state.online);
  const [tab, setTab] = useState<'log' | 'players'>('log');
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  if (!open) return null;
  const ru = lang === 'ru';
  const isDbUser = (uid: string | null | undefined) => Boolean(uid && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid));
  const roomPlayers = online?.players ?? [];
  const spectators = roomPlayers.filter((player) => player.faction < 0);
  return (
    <div className="battleLogPanel">
      <div className="battleLogHead">
        <span className="battleLogTabs">
          <button className={`segBtn${tab === 'log' ? ' on' : ''}`} onClick={() => setTab('log')}>{ru ? 'Журнал' : 'Log'}</button>
          {online && (
            <button className={`segBtn${tab === 'players' ? ' on' : ''}`} onClick={() => setTab('players')}>
              {ru ? 'Игроки' : 'Players'}
              {spectators.length > 0 ? ` 👁${spectators.length}` : ''}
            </button>
          )}
        </span>
        <button className="segBtn" onClick={onClose} title={ru ? 'Скрыть' : 'Hide'}>✕</button>
      </div>
      {tab === 'log' && (
        <div className="battleLogList">
          {battleLog.length === 0 && <span className="dim">{ru ? 'Пока тихо…' : 'All quiet…'}</span>}
          {battleLog.map((entry) => (
            <div key={entry.id} className="battleLogRow">
              <span className="dim battleLogTime">{new Date(entry.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span>{entry.text}</span>
            </div>
          ))}
        </div>
      )}
      {tab === 'players' && (
        <div className="battleLogList">
          {roomPlayers.filter((player) => player.faction >= 0).map((player) => (
            <div key={player.uid} className="battleLogRow">
              <span className={`playerSquare ${['blue', 'red', 'green', 'black', 'yellow', 'violet'][player.faction] ?? 'blue'}`} />
              <span className="battleLogPlayerName">
                {player.name}
                {player.connected === false && <span className="dim"> · {ru ? 'отключился' : 'disconnected'}</span>}
              </span>
              {isDbUser(player.uid) && (
                <button className="segBtn" onClick={() => setProfileUserId(player.uid)}>{ru ? 'профиль' : 'profile'}</button>
              )}
            </div>
          ))}
          {spectators.length > 0 && <div className="dim">{ru ? `Зрители: ${spectators.length}` : `Spectators: ${spectators.length}`}</div>}
          {engine && (
            <div className="dim">
              {ru
                ? `Фракции: ${[...new Set(engine.players.map((player) => player.faction))].map((faction) => ALL_FACTION_NAMES[faction]).join(', ')}`
                : `Factions: ${[...new Set(engine.players.map((player) => player.faction))].map((faction) => ALL_FACTION_NAMES[faction]).join(', ')}`}
            </div>
          )}
        </div>
      )}
      {profileUserId && <PublicUserModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}
    </div>
  );
}

