'use client';

import { useGameStore } from '@/lib/gameStore';

/** Slide-in battle log (newest first). */
export default function BattleLog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lang = useGameStore((state) => state.lang);
  const battleLog = useGameStore((state) => state.battleLog);
  if (!open) return null;
  return (
    <div className="battleLogPanel">
      <div className="battleLogHead">
        <span>{lang === 'ru' ? 'Журнал боя' : 'Battle log'}</span>
        <button className="segBtn" onClick={onClose} title={lang === 'ru' ? 'Скрыть' : 'Hide'}>✕</button>
      </div>
      <div className="battleLogList">
        {battleLog.length === 0 && <span className="dim">{lang === 'ru' ? 'Пока тихо…' : 'All quiet…'}</span>}
        {battleLog.map((entry) => (
          <div key={entry.id} className="battleLogRow">
            <span className="dim battleLogTime">{new Date(entry.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span>{entry.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
