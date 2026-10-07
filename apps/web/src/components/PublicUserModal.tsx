'use client';

import { useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { Avatar } from './FriendsPanel';

interface PublicProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  about: string | null;
  accentColor: string | null;
  supporterUntil: string | null;
  wins: number;
  losses: number;
  registeredAt: string;
  private: boolean;
}

/** Public player card — opens wherever a nickname is clicked (friends, lobbies, logs). */
export default function PublicUserModal({ userId, onClose }: { userId: string; onClose: () => void }) {
  const lang = useGameStore((state) => state.lang);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const ru = lang === 'ru';

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setFailed(false);
    fetch(`/api/users/${userId}/profile`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data) => { if (!cancelled) setProfile(data); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [userId]);

  const supporterActive = profile?.supporterUntil && new Date(profile.supporterUntil) > new Date();
  const accent = supporterActive && profile?.accentColor ? profile.accentColor : null;

  return (
    <div className="modalBackdrop" onClick={onClose}>
      <div className="panel publicUserModal" onClick={(event) => event.stopPropagation()}>
        {accent && <div className="victoryStrip" style={{ background: `linear-gradient(135deg, ${accent}, transparent 70%)` }} />}
        <h2 className="panelTitle">{ru ? 'Игрок' : 'Player'}</h2>
        {failed && <div className="dim">{ru ? 'Профиль недоступен' : 'Profile unavailable'}</div>}
        {!failed && !profile && <div className="dim">…</div>}
        {profile && (
          <>
            <div className="adminUserCardHead">
              <Avatar src={profile.avatar} name={profile.username} size={48} />
              <div>
                <div className="adminMapName">
                  {profile.username}
                  {supporterActive && (
                    <span className="supporterChip" title={ru ? `Поддержал до ${new Date(profile.supporterUntil!).toLocaleDateString()}` : 'Supporter'}>
                      ★ {ru ? 'поддержал' : 'supporter'}
                    </span>
                  )}
                </div>
                {profile.displayName && <span className="dim">{profile.displayName}</span>}
              </div>
            </div>
            {profile.private ? (
              <div className="dim">{ru ? 'Профиль скрыт — видны только ник и аватар' : 'Private profile — only the nickname and avatar are visible'}</div>
            ) : (
              <>
                {profile.about && <div className="publicAbout">{profile.about}</div>}
                <div className="adminUserCardGrid">
                  <span className="dim">W / L</span>
                  <span>{profile.wins} / {profile.losses}</span>
                  {profile.registeredAt && (
                    <>
                      <span className="dim">{ru ? 'В игре с' : 'Playing since'}</span>
                      <span className="dim">{new Date(profile.registeredAt).toLocaleDateString()}</span>
                    </>
                  )}
                </div>
              </>
            )}
            <div className="modalControls">
              <button className="menuButton secondary" onClick={onClose}>{tr(lang, 'close')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
