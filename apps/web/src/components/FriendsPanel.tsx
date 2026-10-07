'use client';

import { useCallback, useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconCancel } from './icons';
import PublicUserModal from './PublicUserModal';

interface Person {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
}

interface FriendsData {
  friends: Array<Person & { requestId: string; since: string }>;
  incoming: Array<{ requestId: string; user: Person; createdAt: string }>;
  outgoing: Array<{ requestId: string; user: Person; createdAt: string }>;
}

interface SearchUser extends Person {
  state: 'none' | 'friend' | 'incoming' | 'outgoing';
}

/** Resize an image file to a 128x128 JPEG data URL (~10-20 KB). */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('bad-image'));
      element.src = bitmapUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no-canvas');
    // cover-crop to a square
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 128, 128);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function Avatar({ src, name, size = 32 }: { src: string | null; name: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="avatar" src={src} alt={name} width={size} height={size} />
  ) : (
    <span className="avatar avatarEmpty" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }} aria-hidden>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const ERROR_RU: Record<string, string> = {
  'not-found': 'Игрок не найден',
  self: 'Это ты :)',
  'already-friends': 'Вы уже друзья',
  'already-requested': 'Заявка уже отправлена',
  'bad-request': 'Некорректный запрос',
  'invalid-avatar': 'Файл не подошёл (нужна картинка до ~5 МБ)',
};

export default function FriendsPanel({ serverAuth }: { serverAuth: boolean }) {
  const lang = useGameStore((state) => state.lang);
  const ru = lang === 'ru';
  const [data, setData] = useState<FriendsData | null>(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<SearchUser[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!serverAuth) return;
    try {
      const response = await fetch('/api/friends');
      if (response.ok) setData(await response.json());
    } catch {
      // profile works without friends
    }
  }, [serverAuth]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // debounced user search
  useEffect(() => {
    if (!serverAuth || search.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void fetch(`/api/users/search?q=${encodeURIComponent(search.trim())}`)
        .then((response) => (response.ok ? response.json() : { users: [] }))
        .then((payload) => setResults(payload.users ?? []))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [search, serverAuth]);

  const act = async (doIt: () => Promise<Response>, okMessage: string) => {
    setBusy(true);
    setNote('');
    try {
      const response = await doIt();
      if (response.ok) {
        setNote(okMessage);
        await reload();
      } else {
        const payload = await response.json().catch(() => ({}));
        setNote(`✗ ${ERROR_RU[payload?.error as string] ?? payload?.error ?? response.status}`);
      }
    } catch {
      setNote('✗ network');
    } finally {
      setBusy(false);
    }
  };

  const addFriend = (username: string) =>
    act(() => fetch('/api/friends', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username }) }), ru ? `Заявка: ${username}` : `Request: ${username}`);
  const respond = (requestId: string, action: 'accept' | 'decline') =>
    act(() => fetch('/api/friends', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId, action }) }), action === 'accept' ? (ru ? 'Заявка принята' : 'Accepted') : ru ? 'Заявка отклонена' : 'Declined');
  const removeFriend = (requestId: string) =>
    act(() => fetch(`/api/friends?id=${encodeURIComponent(requestId)}`, { method: 'DELETE' }), ru ? 'Удалено' : 'Removed');

  if (!serverAuth) return null;

  const nickButton = (person: Person, dim = false) => (
    <button className={`friendName linkLike${dim ? ' dim' : ''}`} title={ru ? 'Открыть профиль' : 'Open profile'} onClick={() => setProfileUserId(person.id)}>
      {person.username}
    </button>
  );

  return (
    <div className="friendsPanel">
      {profileUserId && <PublicUserModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}
      <h3 className="friendsTitle">{ru ? 'Друзья' : 'Friends'}</h3>

      {data?.incoming.length ? (
        <div className="friendSection">
          <div className="friendSectionTitle">{ru ? 'Заявки' : 'Requests'}</div>
          {data.incoming.map((entry) => (
            <div key={entry.requestId} className="friendRow">
              <Avatar src={entry.user.avatar} name={entry.user.username} />
              {nickButton(entry.user)}
              <span className="friendActions">
                <button className="segBtn" disabled={busy} onClick={() => void respond(entry.requestId, 'accept')}>{ru ? 'принять' : 'accept'}</button>
                <button className="segBtn dangerBtn" disabled={busy} onClick={() => void respond(entry.requestId, 'decline')}><IconCancel size={11} /></button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="friendSection">
        <div className="friendSectionTitle">{ru ? 'Мои друзья' : 'My friends'}</div>
        {data === null && <div className="dim">…</div>}
        {data && data.friends.length === 0 && <div className="dim">{ru ? 'Пока никого — найди игрока ниже' : 'Empty — find a player below'}</div>}
        {data?.friends.map((friend) => (
          <div key={friend.id} className="friendRow">
            <Avatar src={friend.avatar} name={friend.username} />
            {nickButton(friend)}
            <span className="friendActions">
              <button className="segBtn dangerBtn" disabled={busy} title={ru ? 'Удалить из друзей' : 'Remove'} onClick={() => void removeFriend(friend.requestId)}>
                <IconCancel size={11} />
              </button>
            </span>
          </div>
        ))}
      </div>

      {data?.outgoing.length ? (
        <div className="friendSection">
          <div className="friendSectionTitle">{ru ? 'Отправленные заявки' : 'Sent requests'}</div>
          {data.outgoing.map((entry) => (
            <div key={entry.requestId} className="friendRow">
              <Avatar src={entry.user.avatar} name={entry.user.username} />
              <span className="friendName dim">{entry.user.username}</span>
              <span className="friendActions">
                <button className="segBtn dangerBtn" disabled={busy} title={ru ? 'Отменить заявку' : 'Cancel'} onClick={() => void removeFriend(entry.requestId)}>
                  <IconCancel size={11} />
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="friendSection">
        <div className="friendSectionTitle">{ru ? 'Добавить' : 'Add friend'}</div>
        <input
          className="fieldInput"
          placeholder={ru ? 'Ник игрока (от 2 букв)…' : 'Player name (2+ chars)…'}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          maxLength={32}
        />
        {results.map((candidate) => (
            <div key={candidate.id} className="friendRow">
              <Avatar src={candidate.avatar} name={candidate.username} />
              {nickButton(candidate)}
              <span className="friendActions">
              {candidate.state === 'none' && (
                <button className="segBtn" disabled={busy} onClick={() => void addFriend(candidate.username)}>{ru ? '+ в друзья' : '+ add'}</button>
              )}
              {candidate.state === 'friend' && <span className="dim">{ru ? 'уже друзья' : 'friends'}</span>}
              {candidate.state === 'incoming' && <span className="dim">{ru ? 'ждёт твоего ответа' : 'waits for you'}</span>}
              {candidate.state === 'outgoing' && <span className="dim">{ru ? 'заявка отправлена' : 'requested'}</span>}
            </span>
          </div>
        ))}
        {search.trim().length >= 2 && results.length === 0 && <div className="dim">{ru ? 'Не найдено' : 'Not found'}</div>}
      </div>

      {note && <div className="savedNote">{note}</div>}
    </div>
  );
}
