// Voice message playback bubble + active recording/preview composer bar.
// Works across iOS Safari, Android Chrome, and Mac Chrome; respects prefers-reduced-motion and theme tokens.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Icon } from './Icon';
import {
  claimVoicePlayback,
  fallbackPeaks,
  formatVoiceDuration,
  formatVoiceSpeed,
  nextVoiceSpeed,
  releaseVoicePlayback,
  VOICE_MAX_SECONDS,
  type VoiceSpeed,
} from '../lib/voiceMessage';

export interface VoiceMessageBubbleProps {
  id: string;
  url: string;
  duration?: number;
  peaks?: number[];
  mine: boolean;
  pending?: 'sending' | 'failed';
  compact?: boolean;
}

/** True while the long-press reactions + options overlay is showing. */
const menuOpen = () => typeof document !== 'undefined' && !!document.querySelector('[data-testid="dm-menu-layer"]');

export function VoiceMessageBubble({ id, url, duration, peaks, mine, pending, compact }: VoiceMessageBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const scrubbing = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [totalDur, setTotalDur] = useState<number>(duration && duration > 0 ? duration : 0);
  const [speed, setSpeed] = useState<VoiceSpeed>(1);
  const [err, setErr] = useState<string | null>(null);

  const bars = useMemo(
    () => (peaks && peaks.length >= 4 ? peaks : fallbackPeaks(id || url || 'voice')),
    [peaks, id, url],
  );

  useEffect(() => {
    if (duration && duration > 0 && (!totalDur || !Number.isFinite(totalDur))) {
      setTotalDur(duration);
    }
  }, [duration, totalDur]);

  const pauseSelf = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) el.pause();
    setPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      releaseVoicePlayback(id);
    };
  }, [id]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !url) return;
    setErr(null);
    if (playing) {
      el.pause();
      setPlaying(false);
      releaseVoicePlayback(id);
      return;
    }
    try {
      claimVoicePlayback(id, pauseSelf);
      el.playbackRate = speed;
      if (totalDur > 0 && el.currentTime >= totalDur - 0.08) {
        el.currentTime = 0;
        setCurTime(0);
      }
      await el.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
      releaseVoicePlayback(id);
      setErr('Couldn’t play this voice message on this device.');
    }
  };

  const cycleSpeed = () => {
    const next = nextVoiceSpeed(speed);
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const seekToRatio = (ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    const dur = totalDur || (audioRef.current && Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : 0);
    if (!dur) return;
    const t = clamped * dur;
    setCurTime(t);
    if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
      audioRef.current.currentTime = Math.min(t, audioRef.current.duration);
    }
  };

  const ratioFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = waveRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return (e.clientX - rect.left) / rect.width;
  };

  // Waveform press: nothing happens on pointer-down. A horizontal drag scrubs; a still press is left to the
  // bubble's press-and-hold (reactions + options); a quick tap seeks on release (unless the menu just opened).
  const wavePress = useRef<{ x: number; y: number; id: number; moved: boolean } | null>(null);

  const onWaveDown = (e: PointerEvent<HTMLDivElement>) => {
    wavePress.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    scrubbing.current = false;
  };

  const onWaveMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = wavePress.current;
    if (!p || p.id !== e.pointerId) return;
    if (!scrubbing.current) {
      const dx = Math.abs(e.clientX - p.x), dy = Math.abs(e.clientY - p.y);
      if (Math.hypot(dx, dy) > 6) p.moved = true;
      // Only a mostly-horizontal drag starts scrubbing (vertical moves are the chat scrolling).
      if (dx > 6 && dx >= dy && !menuOpen()) {
        scrubbing.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else return;
    }
    seekToRatio(ratioFromPointer(e));
  };

  const onWaveUp = (e: PointerEvent<HTMLDivElement>) => {
    const p = wavePress.current;
    if (!p || p.id !== e.pointerId) return;
    wavePress.current = null;
    if (scrubbing.current) {
      scrubbing.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }
    if (e.type === 'pointercancel' || p.moved || menuOpen()) return;
    seekToRatio(ratioFromPointer(e));
  };

  const onWaveKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const dur = totalDur || 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      seekToRatio((curTime + 5) / dur);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      seekToRatio((curTime - 5) / dur);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      togglePlay();
    }
  };

  const progress = totalDur > 0 ? Math.max(0, Math.min(1, curTime / totalDur)) : 0;
  const displayDur = totalDur || duration || 0;
  const timeText = playing || curTime > 0.05 ? `${formatVoiceDuration(curTime)} / ${formatVoiceDuration(displayDur)}` : formatVoiceDuration(displayDur);

  return (
    <div
      className={`dm-voice ${mine ? 'mine' : 'theirs'} ${compact ? 'compact' : ''}`}
      data-testid="dm-voice-bubble"
      onClickCapture={(e) => {
        // After a press-and-hold opens the reactions/options menu, swallow the click that follows the release
        // so Play/Pause, the speed pill and the waveform don't react.
        if (menuOpen()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <audio
        ref={audioRef}
        src={url || undefined}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalDur(d);
        }}
        onTimeUpdate={(e) => {
          if (!scrubbing.current) setCurTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
          setCurTime(0);
          releaseVoicePlayback(id);
        }}
        onPause={() => {
          setPlaying(false);
        }}
        onError={() => {
          setPlaying(false);
          releaseVoicePlayback(id);
          if (url) setErr('Couldn’t load voice message.');
        }}
      />
      <button
        type="button"
        className="dm-voice-play"
        onClick={togglePlay}
        disabled={!url || pending === 'sending'}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        data-testid="dm-voice-play"
      >
        <Icon name={playing ? 'pause' : 'play'} size={16} />
      </button>
      <div className="dm-voice-body">
        <div
          ref={waveRef}
          className="dm-voice-wave"
          role="slider"
          tabIndex={0}
          aria-label="Voice message playback position"
          aria-valuemin={0}
          aria-valuemax={Math.round(displayDur)}
          aria-valuenow={Math.round(curTime)}
          aria-valuetext={timeText}
          onPointerDown={onWaveDown}
          onPointerMove={onWaveMove}
          onPointerUp={onWaveUp}
          onPointerCancel={onWaveUp}
          onKeyDown={onWaveKey}
          data-testid="dm-voice-wave"
        >
          {bars.map((h, i) => {
            const barPos = (i + 0.5) / bars.length;
            const active = barPos <= progress;
            return (
              <span
                key={i}
                className={`dm-voice-bar ${active ? 'on' : ''}`}
                style={{ height: `${Math.max(12, Math.min(100, h))}%` }}
              />
            );
          })}
        </div>
        <div className="dm-voice-meta">
          <span className="dm-voice-time" data-testid="dm-voice-time">{timeText}</span>
          {!compact && (
            <button
              type="button"
              className="dm-voice-speed"
              onClick={cycleSpeed}
              aria-label={`Playback speed ${formatVoiceSpeed(speed)}`}
              data-testid="dm-voice-speed"
            >
              {formatVoiceSpeed(speed)}
            </button>
          )}
        </div>
        {err && <div className="dm-voice-err" role="alert">{err}</div>}
      </div>
    </div>
  );
}

export interface VoiceRecorderBarProps {
  phase: 'recording' | 'preview';
  elapsed: number;
  liveBars: number[];
  previewUrl: string | null;
  previewPeaks: number[];
  previewDuration: number;
  uploading: boolean;
  onCancel: () => void;
  onStop: () => void;
  onSend: () => void;
  onSendNow: () => void;
}

export function VoiceRecorderBar({
  phase,
  elapsed,
  liveBars,
  previewUrl,
  previewPeaks,
  previewDuration,
  uploading,
  onCancel,
  onStop,
  onSend,
  onSendNow,
}: VoiceRecorderBarProps) {
  if (phase === 'preview' && previewUrl) {
    return (
      <div className="dm-rec-bar preview" data-testid="dm-rec-preview" role="region" aria-label="Voice message preview">
        <button
          type="button"
          className="dm-rec-trash"
          onClick={onCancel}
          disabled={uploading}
          aria-label="Discard voice message"
          data-testid="dm-rec-cancel"
        >
          <Icon name="trash" size={18} />
        </button>
        <div className="dm-rec-prev-player">
          <VoiceMessageBubble
            id="dm-rec-preview"
            url={previewUrl}
            duration={previewDuration}
            peaks={previewPeaks}
            mine={false}
            compact
          />
        </div>
        <button
          type="button"
          className="dm-send"
          onClick={onSend}
          disabled={uploading}
          aria-label={uploading ? 'Sending voice message' : 'Send voice message'}
          data-testid="dm-rec-send"
          aria-busy={uploading}
        >
          <Icon name={uploading ? 'refresh' : 'send'} size={20} />
        </button>
      </div>
    );
  }

  const nearLimit = elapsed >= VOICE_MAX_SECONDS - 10;

  return (
    <div className="dm-rec-bar recording" data-testid="dm-rec-bar" role="region" aria-label="Recording voice message">
      <button
        type="button"
        className="dm-rec-trash"
        onClick={onCancel}
        aria-label="Cancel recording"
        data-testid="dm-rec-cancel"
      >
        <Icon name="trash" size={18} />
      </button>
      <div className="dm-rec-live">
        <span className="dm-rec-dot" aria-hidden="true" />
        <span className={`dm-rec-time ${nearLimit ? 'warn' : ''}`} data-testid="dm-rec-timer">
          {formatVoiceDuration(elapsed)}
        </span>
        <div className="dm-rec-wave" aria-hidden="true">
          {liveBars.map((h, i) => (
            <span key={i} className="dm-rec-wbar" style={{ height: `${Math.max(14, Math.min(100, h))}%` }} />
          ))}
        </div>
      </div>
      <button
        type="button"
        className="dm-rec-stop"
        onClick={onStop}
        aria-label="Stop and preview"
        data-testid="dm-rec-stop"
      >
        <Icon name="stop" size={15} />
      </button>
      <button
        type="button"
        className="dm-send"
        onClick={onSendNow}
        aria-label="Send voice message"
        data-testid="dm-rec-send"
      >
        <Icon name="send" size={20} />
      </button>
    </div>
  );
}
