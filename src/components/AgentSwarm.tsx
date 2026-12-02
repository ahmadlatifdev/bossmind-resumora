import { useEffect, useState } from 'react';
import { db } from '../lib/firebase';
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';

interface AgentTask {
  id: string;
  senderAgent?: string;
  targetAgent?: string;
  taskType?: string;
  status?: string;
  depth?: number;
  error?: string;
  createdAt?: unknown;
}

/**
 * Live feed of the agentTasks message bus. Subscribes to Firestore in real time
 * so the operator can watch agents communicate, delegate, and resolve.
 */
export default function AgentSwarm() {
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'agentTasks'), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Record<string, unknown>),
        }));
        setTasks(items as AgentTask[]);
      },
      (err) => setError(err instanceof Error ? err.message : 'Failed to load agent tasks')
    );
    return unsub;
  }, []);

  return (
    <div className="agent-swarm">
      <h2>Agent Swarm</h2>
      <p className="muted">Live feed of the agent communication bus (real-time).</p>
      {error ? <p className="error">{error}</p> : null}
      <p className="muted">{tasks.length} recent task(s)</p>

      <ul className="agent-swarm__list">
        {tasks.length === 0 ? (
          <li className="muted">No agent tasks yet.</li>
        ) : (
          tasks.map((t) => (
            <li
              key={t.id}
              className={`agent-swarm__item agent-swarm__item--${t.status || 'pending'}`}
            >
              <div className="agent-swarm__head">
                <strong>{t.senderAgent || '?'}</strong>
                <span className="agent-swarm__arrow">→</span>
                <strong>{t.targetAgent || '?'}</strong>
                <span className={`badge badge--${t.status || 'pending'}`}>
                  {t.status || 'pending'}
                </span>
                <span className="agent-swarm__depth">depth {t.depth || 0}</span>
              </div>
              <div className="agent-swarm__type">{t.taskType || '(no type)'}</div>
              {t.error ? <div className="agent-swarm__error">{t.error}</div> : null}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
