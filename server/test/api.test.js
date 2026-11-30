const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const openDb = require('../src/db');
const createApp = require('../src/app');

const app = createApp({ db: openDb(':memory:'), secret: 'test-secret', authLimit: 1000 });
const password = 'password123';
const register = async (email) => (await request(app).post('/api/auth/register').send({ email, password })).body.token;
const as = (token, method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);

test('task board API', async (t) => {
  const alice = await register('alice@example.com');
  const bob = await register('bob@example.com');
  let pid;
  let tid;

  await t.test('rejects duplicate, weak and wrong credentials', async () => {
    await request(app).post('/api/auth/register').send({ email: 'alice@example.com', password }).expect(409);
    await request(app).post('/api/auth/register').send({ email: 'c@example.com', password: 'x' }).expect(400);
    await request(app).post('/api/auth/login').send({ email: 'alice@example.com', password: 'wrongpass1' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'ALICE@example.com', password }).expect(200);
  });

  await t.test('requires a token', async () => {
    await request(app).get('/api/projects').expect(401);
    await as('garbage', 'get', '/api/projects').expect(401);
  });

  await t.test('creates a project and task', async () => {
    pid = (await as(alice, 'post', '/api/projects').send({ name: 'Hackathon' }).expect(201)).body.id;
    const { body } = await as(alice, 'post', `/api/projects/${pid}/tasks`).send({ title: 'Demo' }).expect(201);
    tid = body.id;
    assert.equal(body.status, 'todo');
    assert.equal(body.priority, 'medium');
  });

  await t.test('hides the project from non-members', async () => {
    await as(bob, 'get', `/api/projects/${pid}/tasks`).expect(404);
    await as(bob, 'delete', `/api/projects/${pid}`).expect(404);
  });

  await t.test('lets members work but not delete the project', async () => {
    await as(alice, 'post', `/api/projects/${pid}/members`).send({ email: 'bob@example.com' }).expect(204);
    const moved = await as(bob, 'patch', `/api/projects/${pid}/tasks/${tid}`).send({ status: 'doing' }).expect(200);
    assert.equal(moved.body.status, 'doing');
    assert.equal(moved.body.priority, 'medium');
    await as(bob, 'delete', `/api/projects/${pid}`).expect(403);
  });

  await t.test('validates input', async () => {
    await as(alice, 'patch', `/api/projects/${pid}/tasks/${tid}`).send({ status: 'nope' }).expect(400);
    await as(alice, 'post', `/api/projects/${pid}/tasks`).send({ title: '  ' }).expect(400);
  });

  await t.test('deletes task and project', async () => {
    await as(alice, 'delete', `/api/projects/${pid}/tasks/${tid}`).expect(204);
    await as(alice, 'delete', `/api/projects/${pid}`).expect(204);
    assert.deepEqual((await as(alice, 'get', '/api/projects')).body, []);
  });
});
