'use client';

import { useEffect, useState } from 'react';
import { useGameStore } from '@/lib/gameStore';

/** "A new version shipped" banner: the service worker took over mid-session,
 *  so the running page is the old build until a reload. */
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
  return (
    <div className="updateBanner">
      <span>{lang === 'ru' ? 'Доступна новая версия игры' : 'A new version is available'}</span>
      <button className="menuButton compact" onClick={() => window.location.reload()}>{lang === 'ru' ? 'Обновить' : 'Reload'}</button>
      <button className="menuButton compact secondary" onClick={() => setUpdateReady(false)} title={lang === 'ru' ? 'Позже' : 'Later'}>✕</button>
    </div>
  );
}
