import React, { useMemo } from 'react';
import Editor from './Editor.jsx';
import ChatPanel from './ChatPanel.jsx';
import AiPanel from './AiPanel.jsx';
import FocusTimer from './FocusTimer.jsx';
import GoalsPanel from './GoalsPanel.jsx';
import AmbientSound from './AmbientSound.jsx';
import StudyStats from './StudyStats.jsx';
import { useStudyStats } from './useStudyStats.js';
import RoomTopBar from './RoomTopBar.jsx';
import NotesExport from './NotesExport.jsx';
import { useRoomSession, HTTP_URL } from './useRoomSession.js';
import { listGoals } from './studyState.js';

// A study room: shared notes everyone can edit (with live cursors), a shared
// focus timer, a goals list, voice and chat, and Bit as a tutor that works from
// the notes. It is built on the same connection, host controls and invite
// links as a coding room.
export default function StudyRoom({ room, user, authSession, onLeave }) {
  const session = useRoomSession({ room, user, authSession });
  const { ydoc, provider, ychat, getToken, isOwner, chatDisabled } = session;

  const notes = useMemo(() => ydoc.getText('notes'), [ydoc]);
  const timer = useMemo(() => ydoc.getMap('timer'), [ydoc]);
  const goals = useMemo(() => ydoc.getArray('goals'), [ydoc]);
  // Personal stats, kept on this device under this account.
  const mine = useStudyStats({ userId: (authSession && authSession.user && authSession.user.id) || 'guest', timer });

  return (
    <div className="app app--study">
      <RoomTopBar kind="study" room={room} user={user} authSession={authSession} onLeave={onLeave} session={session} />

      <main className="study-main">
        <section className="study-notes" aria-label="Shared notes">
          <div className="study-notes-head">
            <span>Shared notes</span>
            <NotesExport room={room} getNotes={() => notes.toString()} getGoals={() => listGoals(goals)} />
          </div>
          <div className="study-notes-body">
            {provider ? (
              <Editor ytext={notes} awareness={provider.awareness} language="notes" />
            ) : (
              <div className="loading">Connecting…</div>
            )}
          </div>
        </section>
        <aside className="study-side">
          <FocusTimer ymap={timer} name={user.name} />
          <GoalsPanel yarr={goals} name={user.name} onGoalToggled={(done) => mine.recordGoal(done ? 1 : -1)} />
          <StudyStats stats={mine.stats} nowMs={mine.nowMs} onReset={mine.reset} />
          <AmbientSound />
        </aside>
      </main>

      <AiPanel kind="study" baseUrl={HTTP_URL} getToken={getToken} room={room} />
      <ChatPanel ychat={ychat} user={user} chatDisabled={chatDisabled} isOwner={isOwner} />
    </div>
  );
}
