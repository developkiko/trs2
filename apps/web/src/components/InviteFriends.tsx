'use client';

import { useEffect, useState } from 'react';
import { tr, useGameStore, type OnlinePlayer } from '@/lib/gameStore';

interface FriendEntry {
  id: string;
  username: string;
  avatar: string | null;
}

/** "Пригласить друзей" in the lobby: checkboxes limited to the free seats. */
export default function InviteFriendsButton({ seatedCount }: { seatedCount: number }) {
  const lang = useGameStore((state) => state.lang);
  const online = useGameStore((state) => state.online);
  const ru = lang === 'ru';
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const freeSlots = Math.max(0, 2 - seatedCount);
  const matchId = online?.matchId ?? '';

  useEffect(() => {
    if (!open) return;
    fetch('/api/friends')
      .then((response) => (response.ok ? response.json() : { friends: [] }))
      // accepted friends come FLAT ({id, username, displayName, avatar}); only
      // incoming/outgoing requests nest the person under `user`
      .then((payload) => setFriends((payload?.friends ?? []).map((f: { id?: string; username?: string; displayName?: string | null; avatar?: string | null }) => ({
        id: f?.id ?? '',
        username: f?.displayName || f?.username || '?',
        avatar: f?.avatar ?? null,
      })).filter((f: FriendEntry) => f.id && f.username !== '?')))
      .catch(() => setFriends([]));
  }, [open]);

  const send = async () => {
    if (!online) return;
    setBusy(true);
    setNote('');
    try {
      const response = await fetch('/api/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matchId,
          lobbyName: useGameStore.getState().online?.config.mapName ?? 'Lobby',
          mapName: useGameStore.getState().online?.config.mapName ?? '',
          toUserIds: picked,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      setNote(response.ok
        ? (ru ? `Отправлено: ${payload?.sent ?? 0}${payload?.skipped ? ` (скрыто настройками: ${payload.skipped})` : ''}` : `Sent: ${payload?.sent ?? 0}`)
        : `✗ ${payload?.error ?? response.status}`);
      if (response.ok) {
        setPicked([]);
        setTimeout(() => { setOpen(false); setNote(''); }, 1200);
      }
    } catch {
      setNote('✗ network');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="menuButton compact secondary" onClick={() => setOpen(true)} title={ru ? 'Пригласить друзей в лобби' : 'Invite friends to the lobby'}>
        {ru ? 'Пригласить друзей' : 'Invite friends'}
      </button>
      {open && (
        <div className="modalBackdrop" onClick={() => setOpen(false)}>
          <div className="panel inviteModal" onClick={(event) => event.stopPropagation()}>
            <h2 className="panelTitle">{ru ? 'Пригласить друзей' : 'Invite friends'}</h2>
            <div className="dim">{ru ? `Свободных слотов: ${freeSlots}` : `Free slots: ${freeSlots}`}</div>
            <div className="inviteList">
              {friends.length === 0 && <div className="dim">{ru ? 'Список друзей пуст' : 'No friends yet'}</div>}
              {friends.map((friend) => (
                <label key={friend.id} className="settingsRow inviteRow">
                  <span>{friend.username}</span>
                  <input
                    type="checkbox"
                    checked={picked.includes(friend.id)}
                    disabled={!picked.includes(friend.id) && picked.length >= freeSlots}
                    onChange={(event) => {
                      setPicked((current) => event.target.checked
                        ? [...current, friend.id].slice(0, freeSlots)
                        : current.filter((id) => id !== friend.id));
                    }}
                  />
                </label>
              ))}            </div>
            {note && <div className="savedNote">{note}</div>}
            <div className="modalControls">
              <button className="menuButton" disabled={busy || picked.length === 0} onClick={() => void send()}>
                {busy ? '…' : (ru ? 'Пригласить' : 'Invite')}
              </button>
              <button className="menuButton secondary" onClick={() => setOpen(false)}>{tr(lang, 'close')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Polls incoming lobby invites; renders a toast with Join/Dismiss. */
export function IncomingInvites() {
  const lang = useGameStore((state) => state.lang);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const connectOnline = useGameStore((state) => state.connectOnline);
  const [invites, setInvites] = useState<Array<{ id: string; matchId: string; lobbyName: string; mapName: string; fromName: string }>>([]);
  const ru = lang === 'ru';

  useEffect(() => {
    if (!serverAuth) return;
    const poll = () => {
      fetch('/api/invites')
        .then((response) => (response.ok ? response.json() : { invites: [] }))
        .then((payload) => setInvites(payload?.invites ?? []))
        .catch(() => undefined);
    };
    poll();
    const timer = setInterval(poll, 20000);
    return () => clearInterval(timer);
  }, [serverAuth]);

  const top = invites[0];
  if (!top) return null;

  const dismiss = () => {
    setInvites((current) => current.filter((invite) => invite.id !== top.id));
    void fetch(`/api/invites?id=${encodeURIComponent(top.id)}`, { method: 'DELETE' });
  };

  return (
    <div className="updateBanner inviteToast">
      <span>
        <b>{top.fromName}</b> {ru ? 'приглашает в лобби' : 'invites you to a lobby'} «{top.lobbyName}»
      </span>
      <button
        className="menuButton compact"
        onClick={() => {
          setInvites((current) => current.filter((invite) => invite.id !== top.id));
          void fetch(`/api/invites?id=${encodeURIComponent(top.id)}`, { method: 'DELETE' });
          void connectOnline(top.matchId);
        }}
      >
        {ru ? 'Присоединиться' : 'Join'}
      </button>
      <button className="menuButton compact secondary" onClick={dismiss}>✕</button>
    </div>
  );
}
