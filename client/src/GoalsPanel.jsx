import React, { useState } from 'react';
import { useGoals } from './useStudy.js';
import { addGoal, toggleGoal, removeGoal, goalProgress, MAX_GOAL_CHARS } from './studyState.js';

// The session's goals, shared by everyone in the room.
// onGoalToggled(done) is called after this person ticks (true) or un-ticks (false) a goal.
export default function GoalsPanel({ yarr, name = '', onGoalToggled }) {
  const goals = useGoals(yarr);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const { done, total } = goalProgress(goals);

  const add = () => {
    const res = addGoal(yarr, draft, name);
    if (res.ok) {
      setDraft('');
      setError('');
    } else {
      setError(res.error);
    }
  };

  return (
    <section className="study-card goals-card" aria-label="Session goals">
      <h2 className="study-card-title">
        Goals
        {total > 0 && (
          <span className="goals-count" aria-label={`${done} of ${total} done`}>
            {done}/{total}
          </span>
        )}
      </h2>

      {total > 0 && (
        <div className="goals-bar" aria-hidden="true">
          <span style={{ width: `${(done / total) * 100}%` }} />
        </div>
      )}

      {total === 0 ? (
        <p className="goals-empty">Add what you want to get done this session, like &ldquo;finish chapter 4&rdquo;.</p>
      ) : (
        <ul className="goals-list">
          {goals.map((g) => (
            <li key={g.id} className={`goal ${g.done ? 'goal--done' : ''}`}>
              <label className="goal-main">
                <input type="checkbox" checked={g.done} onChange={() => {
                    if (toggleGoal(yarr, g.id, name) && onGoalToggled) onGoalToggled(!g.done);
                  }} />
                <span className="goal-text">{g.text}</span>
              </label>
              {g.done && g.doneBy ? <span className="goal-by">{g.doneBy}</span> : null}
              <button type="button" className="goal-remove" aria-label={`Remove goal: ${g.text}`} onClick={() => removeGoal(yarr, g.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="goal-add">
        <input
          type="text"
          value={draft}
          maxLength={MAX_GOAL_CHARS + 20}
          placeholder="Add a goal"
          aria-label="New goal"
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button type="button" onClick={add} disabled={!draft.trim()}>
          Add
        </button>
      </div>
      {error && (
        <p className="goal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
