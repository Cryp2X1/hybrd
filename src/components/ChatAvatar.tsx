// Small round profile picture shown beside chat messages (Messenger style) in the Help Center chat, the staff Help
// tickets case view and regular Messages. Photo when there is one, otherwise initials on a coloured circle.
// HYBRD Staff replies use the HYBRD app mark, since members only ever see "HYBRD Staff", never a staff member's name.
import { useEffect, useState } from 'react';
import { useMedia } from '../lib/gallery';
import { useSocial } from '../lib/socialStore';
import { useStore } from '../lib/store';

export const chatInitials = (name?: string | null) => (name || '').split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export function ChatAvatar({ url, name, size = 28, staff, hidden, className = '' }: { url?: string | null; name?: string | null; size?: number; staff?: boolean; hidden?: boolean; className?: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [url]);
  const ini = chatInitials(name);
  const cls = `chat-av ${staff ? 'staff' : ''} ${hidden ? 'ghost' : ''} ${className}`;
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  if (staff) return <span className={cls} style={style} aria-hidden={hidden || undefined} data-testid="chat-av-staff"><img src={import.meta.env.BASE_URL + 'icons/icon.svg'} alt="" draggable={false} /></span>;
  const showImg = !!url && !bad;
  return (
    <span className={cls} style={style} aria-hidden="true" data-testid={showImg ? 'chat-av-img' : 'chat-av-initials'}>
      {showImg ? <img src={url!} alt="" draggable={false} onError={() => setBad(true)} /> : <span>{ini || '?'}</span>}
    </span>
  );
}

/** The signed-in person's own picture for chat: their Friends & Stories profile photo (the one other people see),
 *  else the private Me › profile photo on this device, else initials from their name. */
export function useMyChatAvatar(): { url?: string; name: string } {
  const { avatarUrl } = useMedia();
  const { me } = useSocial();
  const { profile } = useStore();
  return { url: me?.avatarUrl || avatarUrl || undefined, name: me?.displayName || profile.name || '' };
}

/** True when message i is the last of a run of consecutive messages from the same sender (Messenger shows the
 *  avatar once, beside the last bubble of the run). `same(a, b)` says whether two messages share a sender. */
export function lastOfRun<T>(list: T[], i: number, same: (a: T, b: T) => boolean, skip?: (x: T) => boolean): boolean {
  const next = list[i + 1];
  if (!next) return true;
  if (skip?.(next)) return true;
  return !same(list[i], next);
}
