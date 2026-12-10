process.env.NODE_ENV = 'test';
process.env.OWNER_PIN = '9999';
process.env.STAFF_PIN = '1234';
process.env.APP_TZ = 'Asia/Manila';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createDatabase } = require('../src/db');
const { createApp } = require('../src/app');

let db;
let app;

beforeEach(async () => {
  db = await createDatabase(':memory:');
  app = createApp({ db });
});
afterEach(() => db.close());

describe('member app (PWA)', () => {
  test('manifest is scoped to the member portal and installable', async () => {
    const res = await request(app).get('/member.webmanifest');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/json/);
    const m = JSON.parse(res.text);
    expect(m.start_url).toBe('/member');
    expect(m.scope).toBe('/member');
    expect(m.display).toBe('standalone');
    const sizes = m.icons.map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  test('every icon in the manifest exists', async () => {
    const m = JSON.parse((await request(app).get('/member.webmanifest')).text);
    for (const icon of m.icons) {
      const res = await request(app).get(icon.src);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/image\/png/);
    }
    expect((await request(app).get('/icons/apple-touch-icon.png')).status).toBe(200);
  });

  test('service worker is served and only caches member files', async () => {
    const res = await request(app).get('/member-sw.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.text).toContain("'/member'");
    expect(res.text).not.toContain('/api/');
    // every file the worker pre-saves must exist
    const shell = [...res.text.matchAll(/^\s+'(\/[^']+)',$/gm)].map((x) => x[1]).filter((p) => p !== '/member');
    expect(shell.length).toBeGreaterThan(3);
    for (const p of shell) {
      expect(fs.existsSync(path.join(__dirname, '..', 'public', p))).toBe(true);
    }
  });

  test('only the member page links the manifest (staff pages are not installable)', async () => {
    const member = await request(app).get('/member');
    expect(member.status).toBe(200);
    expect(member.text).toContain('rel="manifest"');
    expect(member.text).toContain('/member-sw.js');
    for (const page of ['/', '/checkin', '/members', '/payments', '/card']) {
      const res = await request(app).get(page);
      expect(res.text).not.toContain('rel="manifest"');
      expect(res.text).not.toContain('serviceWorker');
    }
  });
});
