const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');

const email = z.string().trim().toLowerCase().pipe(z.email());
const credentials = z.object({ email, password: z.string().min(8).max(72) });
const projectBody = z.object({ name: z.string().trim().min(1).max(80) });
const memberBody = z.object({ email });
const status = z.enum(['todo', 'doing', 'done']);
const priority = z.enum(['low', 'medium', 'high']);
const title = z.string().trim().min(1).max(200);
const newTask = z.object({ title, priority: priority.default('medium') });
const taskPatch = z.object({ title, status, priority }).partial();

const fail = (code, message) => Object.assign(new Error(message), { status: code });

module.exports = function createApp({ db, secret, authLimit = 20 }) {
  const app = express();
  // upgradeInsecureRequests is off so the app also works over plain HTTP on a LAN
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(express.json({ limit: '10kb' }));

  const sign = (id, userEmail) => ({
    token: jwt.sign({ sub: String(id) }, secret, { expiresIn: '8h' }),
    email: userEmail,
  });
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: authLimit });

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.post('/api/auth/register', limiter, async (req, res) => {
    const body = credentials.parse(req.body);
    const hash = await bcrypt.hash(body.password, 10);
    try {
      const { lastInsertRowid } = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(body.email, hash);
      res.status(201).json(sign(lastInsertRowid, body.email));
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') throw fail(409, 'Email already registered');
      throw err;
    }
  });

  app.post('/api/auth/login', limiter, async (req, res) => {
    const body = credentials.parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(body.email);
    if (!user || !(await bcrypt.compare(body.password, user.password_hash))) throw fail(401, 'Wrong email or password');
    res.json(sign(user.id, body.email));
  });

  // Everything below needs a valid token
  app.use('/api', (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    try {
      req.userId = Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub);
    } catch {
      throw fail(401, 'Please sign in');
    }
    next();
  });

  // Non-members get 404 so they cannot probe for project ids
  const project = (req) => {
    const row = db.prepare(`SELECT p.* FROM projects p JOIN members m ON m.project_id = p.id
      WHERE p.id = ? AND m.user_id = ?`).get(req.params.pid, req.userId);
    if (!row) throw fail(404, 'Project not found');
    return row;
  };
  const task = (projectId, id) => {
    const row = db.prepare('SELECT * FROM tasks WHERE id = ? AND project_id = ?').get(id, projectId);
    if (!row) throw fail(404, 'Task not found');
    return row;
  };

  app.get('/api/projects', (req, res) => {
    res.json(db.prepare(`SELECT p.id, p.name, p.owner_id = ? AS isOwner FROM projects p
      JOIN members m ON m.project_id = p.id WHERE m.user_id = ? ORDER BY p.id`).all(req.userId, req.userId));
  });

  const createProject = db.transaction((name, userId) => {
    const id = Number(db.prepare('INSERT INTO projects (name, owner_id) VALUES (?, ?)').run(name, userId).lastInsertRowid);
    db.prepare('INSERT INTO members (project_id, user_id) VALUES (?, ?)').run(id, userId);
    return id;
  });
  app.post('/api/projects', (req, res) => {
    const { name } = projectBody.parse(req.body);
    res.status(201).json({ id: createProject(name, req.userId), name, isOwner: 1 });
  });

  app.delete('/api/projects/:pid', (req, res) => {
    const p = project(req);
    if (p.owner_id !== req.userId) throw fail(403, 'Only the owner can delete a project');
    db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
    res.sendStatus(204);
  });

  app.post('/api/projects/:pid/members', (req, res) => {
    const p = project(req);
    if (p.owner_id !== req.userId) throw fail(403, 'Only the owner can add members');
    const body = memberBody.parse(req.body);
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(body.email);
    if (!user) throw fail(404, 'No user with that email');
    db.prepare('INSERT OR IGNORE INTO members (project_id, user_id) VALUES (?, ?)').run(p.id, user.id);
    res.sendStatus(204);
  });

  app.get('/api/projects/:pid/tasks', (req, res) => {
    res.json(db.prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY id').all(project(req).id));
  });

  app.post('/api/projects/:pid/tasks', (req, res) => {
    const p = project(req);
    const body = newTask.parse(req.body);
    const { lastInsertRowid } = db.prepare('INSERT INTO tasks (project_id, title, priority) VALUES (?, ?, ?)')
      .run(p.id, body.title, body.priority);
    res.status(201).json(task(p.id, lastInsertRowid));
  });

  app.patch('/api/projects/:pid/tasks/:tid', (req, res) => {
    const p = project(req);
    const next = { ...task(p.id, req.params.tid), ...taskPatch.parse(req.body) };
    db.prepare('UPDATE tasks SET title = ?, status = ?, priority = ? WHERE id = ?')
      .run(next.title, next.status, next.priority, next.id);
    res.json(next);
  });

  app.delete('/api/projects/:pid/tasks/:tid', (req, res) => {
    const p = project(req);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(task(p.id, req.params.tid).id);
    res.sendStatus(204);
  });

  app.use('/api', () => { throw fail(404, 'Not found'); });
  app.use(express.static(path.join(__dirname, '../../client/dist')));

  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    }
    const code = err.status || 500;
    if (code === 500) console.error(err);
    res.status(code).json({ error: code === 500 ? 'Server error' : err.message });
  });

  return app;
};
