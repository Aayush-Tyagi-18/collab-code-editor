import React, { useState } from 'react';
import { currentStreak, longestStreak, lastDays, formatMinutes, STREAK_MIN_MINUTES } from './studyStats.js';

// "Your progress": a streak, totals, and the last seven days. Private to this
// person and this device.
export default function StudyStats({ stats, nowMs, onReset }) {
  const [confirming, setConfirming] = useState(false);
  const date = new Date(nowMs);
  const streak = currentStreak(stats, date);
  const best = Math.max(longestStreak(stats), streak);
  const week = lastDays(stats, date, 7);
  const today = week[week.length - 1];
  const peak = Math.max(1, ...week.map((d) => d.minutes));

  let hint = `Focus for ${STREAK_MIN_MINUTES} minutes or tick off a goal to start a streak.`;
  if (streak > 0) hint = today.studied ? 'You studied today. Nice.' : 'Study today to keep it going.';

  const summary = week.map((d) => `${d.minutes} minutes`).join(', ');

  return (
    <section className="study-card stats-card" aria-label="Your progress">
      <h2 className="study-card-title">Your progress</h2>

      <div className="stats-streak">
        <span className="stats-flame" aria-hidden="true">🔥</span>
        <div>
          <div className="stats-streak-n">{streak > 0 ? `${streak} day streak` : 'No streak yet'}</div>
          <div className="stats-hint">{hint}</div>
        </div>
      </div>

      <div className="stats-row">
        <div className="stat">
          <span className="stat-value">{formatMinutes(stats.totals.m)}</span>
          <span className="stat-label">Focus time</span>
        </div>
        <div className="stat">
          <span className="stat-value">{formatMinutes(today.minutes)}</span>
          <span className="stat-label">Today</span>
        </div>
        <div className="stat">
          <span className="stat-value">{stats.totals.g}</span>
          <span className="stat-label">Goals done</span>
        </div>
      </div>

      <div className="stats-week" role="img" aria-label={`Focus time over the last 7 days: ${summary}`}>
        {week.map((d) => (
          <span key={d.key} className={`stats-col ${d.today ? 'stats-col--today' : ''}`}>
            <span className="stats-bar-wrap">
              <span
                className={`stats-bar ${d.studied ? 'stats-bar--on' : ''}`}
                style={{ height: `${d.minutes > 0 ? Math.max(10, (d.minutes / peak) * 100) : d.studied ? 10 : 4}%` }}
              />
            </span>
            <span className="stats-day">{d.weekday}</span>
          </span>
        ))}
      </div>

      <div className="stats-foot">
        <span>Best streak: {best} {best === 1 ? 'day' : 'days'}</span>
        {confirming ? (
          <span className="stats-confirm">
            Reset your stats?{' '}
            <button type="button" className="stats-link stats-link--danger" onClick={() => { onReset(); setConfirming(false); }}>
              Reset
            </button>{' '}
            <button type="button" className="stats-link" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className="stats-link" onClick={() => setConfirming(true)}>
            Reset
          </button>
        )}
      </div>
      <p className="stats-note">Saved on this device. Only you see this.</p>
    </section>
  );
}
