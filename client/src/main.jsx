import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import './style.css';

const COLUMNS = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']];
const formValues = (form) => Object.fromEntries(new FormData(form));

function Auth({ onLogin }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const mode = e.nativeEvent.submitter?.value || 'login';
    try {
      onLogin(await api(`/auth/${mode}`, { method: 'POST', body: formValues(e.target) }));
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <main>
      <h1>Taskboard</h1>
      <form onSubmit={submit}>
        <input name="email" type="email" placeholder="Email" required />
        <input name="password" type="password" placeholder="Password (8+ characters)" minLength={8} required />
        <button value="login">Sign in</button>
        <button value="register">Create account</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}

function Board({ session, onLogout }) {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [error, setError] = useState('');

  const call = useCallback(async (path, options) => {
    try {
      setError('');
      return await api(path, { ...options, token: session.token });
    } catch (err) {
      if (err.status === 401) onLogout();
      else setError(err.message);
      throw err;
    }
  }, [session.token, onLogout]);

  const loadProjects = useCallback(async (select) => {
    const list = await call('/projects');
    setProjects(list);
    setPid((current) => select ?? (list.some((p) => p.id === current) ? current : list[0]?.id ?? null));
  }, [call]);

  const loadTasks = useCallback(
    async () => setTasks(pid ? await call(`/projects/${pid}/tasks`) : []),
    [call, pid],
  );

  useEffect(() => { loadProjects().catch(() => {}); }, [loadProjects]);
  useEffect(() => { setTasks([]); loadTasks().catch(() => {}); }, [loadTasks]);

  // call() already shows the error, so actions only need to swallow it
  const run = (fn) => fn().catch(() => {});
  const submit = (fn) => (e) => {
    e.preventDefault();
    const form = e.target;
    run(async () => { await fn(formValues(form)); form.reset(); });
  };

  const active = projects.find((p) => p.id === pid);
  const base = `/projects/${pid}/tasks`;
  const change = (path, options) => run(async () => { await call(path, options); await loadTasks(); });

  return (
    <main>
      <div className="bar">
        <h1>Taskboard</h1>
        <span>{session.email}</span>
        <button onClick={onLogout}>Sign out</button>
      </div>
      <form onSubmit={submit(async (body) => loadProjects((await call('/projects', { method: 'POST', body })).id))}>
        <input name="name" placeholder="New project name" required />
        <button>Add project</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!active ? <p>Create a project to begin.</p> : (
        <>
          <div className="bar">
            <select value={pid} onChange={(e) => setPid(Number(e.target.value))} aria-label="Project">
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {!!active.isOwner && (
              <button onClick={() => run(async () => { await call(`/projects/${pid}`, { method: 'DELETE' }); await loadProjects(); })}>
                Delete project
              </button>
            )}
          </div>
          {!!active.isOwner && (
            <form onSubmit={submit((body) => call(`/projects/${pid}/members`, { method: 'POST', body }))}>
              <input name="email" type="email" placeholder="Teammate email" required />
              <button>Add member</button>
            </form>
          )}
          <form onSubmit={submit(async (body) => { await call(base, { method: 'POST', body }); await loadTasks(); })}>
            <input name="title" placeholder="New task" required />
            <select name="priority" defaultValue="medium" aria-label="Priority">
              <option>low</option>
              <option>medium</option>
              <option>high</option>
            </select>
            <button>Add task</button>
          </form>
          <div className="board">
            {COLUMNS.map(([key, label]) => (
              <section className="column" key={key}>
                <h2>{label}</h2>
                {tasks.filter((t) => t.status === key).map((t) => (
                  <div className={`card ${t.priority}`} key={t.id}>
                    <div>{t.title} <small>({t.priority})</small></div>
                    <div className="bar">
                      <select
                        value={t.status}
                        aria-label={`Status of ${t.title}`}
                        onChange={(e) => change(`${base}/${t.id}`, { method: 'PATCH', body: { status: e.target.value } })}
                      >
                        {COLUMNS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                      <button onClick={() => change(`${base}/${t.id}`, { method: 'DELETE' })}>Delete</button>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

function App() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('session') || 'null'));
  const login = (s) => { localStorage.setItem('session', JSON.stringify(s)); setSession(s); };
  const logout = useCallback(() => { localStorage.removeItem('session'); setSession(null); }, []);
  return session ? <Board session={session} onLogout={logout} /> : <Auth onLogin={login} />;
}

createRoot(document.getElementById('root')).render(<App />);
