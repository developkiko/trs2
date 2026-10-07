'use client';

import { useGameStore } from '@/lib/gameStore';

/** Refresh recovery: a local battle was interrupted — return or forfeit. */
export default function RestorePrompt() {
  const lang = useGameStore((state) => state.lang);
  const prompt = useGameStore((state) => state.restorePrompt);
  const payload = useGameStore((state) => state.restorePayload);
  if (!prompt) return null;
  const ru = lang === 'ru';
  return (
    <div className="modalBackdrop" style={{ zIndex: 80 }}>
      <div className="panel updateModal">
        <h1 className="panelTitle">{ru ? 'Вернуться в бой?' : 'Return to battle?'}</h1>
        <p className="updateText">
          {ru
            ? 'Игра была прервана обновлением страницы. Если покинешь игру — будет засчитано поражение.'
            : 'The battle was interrupted by a page refresh. Leaving the game counts as a defeat.'}
          {payload?.team
            ? (ru ? ' Ты подставишь свою команду!' : ' Your team is counting on you!')
            : ''}
        </p>
        <button className="menuButton updateReloadBtn" onClick={() => useGameStore.getState().resolveRestore(true)}>
          {ru ? 'Вернуться в бой' : 'Return to battle'}
        </button>
        <button className="menuButton secondary" onClick={() => useGameStore.getState().resolveRestore(false)}>
          {ru ? 'Покинуть игру' : 'Leave the game'}
        </button>
      </div>
    </div>
  );
}
