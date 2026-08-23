'use client';

import { tr, useGameStore } from '@/lib/gameStore';

export default function VictoryOverlay() {
  const lang = useGameStore((state) => state.lang);
  const victory = useGameStore((state) => state.victory);
  const setScreen = useGameStore((state) => state.setScreen);
  const startBattle = useGameStore((state) => state.startBattle);
  const setup = useGameStore((state) => state.setup);

  if (!victory) return null;

  return (
    <div className="modalBackdrop victoryBackdrop">
      <div className="panel victoryPanel">
        <h1 className="victoryTitle">{victory.winnerTeam === null ? '—' : tr(lang, 'victory')}</h1>
        <p className="victoryWinners">{victory.winners || '—'}</p>
        <div className="modalControls">
          {setup && <button className="menuButton" onClick={startBattle}>{tr(lang, 'restart')}</button>}
          <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'main')}</button>
        </div>
      </div>
    </div>
  );
}
