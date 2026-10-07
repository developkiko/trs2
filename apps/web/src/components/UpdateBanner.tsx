'use client';

import { useEffect, useState } from 'react';
import { useGameStore } from '@/lib/gameStore';

/** Mandatory update gate: when the service worker takes over mid-session the
 *  running page is the old build — block everything until the user reloads. */
export default function UpdateBanner() {
  const lang = useGameStore((state) => state.lang);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let hadController = Boolean(navigator.serviceWorker.controller);
    const onChange = () => {
      // first claim after install is normal; a change while a controller
      // already existed means a new build took over
      if (hadController) setUpdateReady(true);
      hadController = true;
    };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);

  if (!updateReady) return null;
  const ru = lang === 'ru';
  return (
    <div className="modalBackdrop updateBackdrop" style={{ zIndex: 90 }}>
      <div className="panel updateModal">
        <h1 className="panelTitle">{ru ? 'Обновление' : 'Update'}</h1>
        <p className="updateText">
          {ru
            ? 'Доступна новая версия игры. Нажми «Обновить», чтобы продолжить — прогресс онлайн-матча не теряется.'
            : 'A new version of the game is available. Tap "Reload" to continue — online match progress is kept.'}
        </p>
        <button className="menuButton updateReloadBtn" onClick={() => window.location.reload()}>
          {ru ? 'Обновить' : 'Reload'}
        </button>
      </div>
    </div>
  );
}
