const express = require('express');
const fs = require('fs');
const path = require('path');

const SECRET = 'x'.repeat(40);
const NAME = `${Date.now()}_synctest.png`;
const FILE = path.join(__dirname, '../public/uploads/vehicles', NAME);

test('local upload is pushed to live; bad secret/name rejected; misses redirect', async () => {
  process.env.UPLOADS_SYNC_SECRET = SECRET;
  const { pushUpload, receiveUpload, redirectMissingToLive } = require('./uploadSync');
  const live = express();
  live.post('/api/uploads-sync/:folder/:filename', receiveUpload);
  const server = live.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const tmp = path.join(require('os').tmpdir(), NAME);
  fs.writeFileSync(tmp, 'png-bytes');
  try {
    process.env.UPLOADS_SYNC_URL = base;
    await pushUpload(`/uploads/vehicles/${NAME}`, tmp);
    expect(fs.readFileSync(FILE, 'utf8')).toBe('png-bytes');

    const post = (url, secret) => fetch(base + url, { method: 'POST', headers: { 'x-sync-secret': secret }, body: 'x' });
    expect((await post(`/api/uploads-sync/vehicles/1_a.png`, 'wrong')).status).toBe(403);
    expect((await post(`/api/uploads-sync/vehicles/evil.html`, SECRET)).status).toBe(400);
    expect((await post(`/api/uploads-sync/..%2F..%2Fx/1_a.png`, SECRET)).status).toBe(400);

    const res = { redirect: jest.fn() };
    redirectMissingToLive({ path: '/vehicles/a.png' }, res, jest.fn());
    expect(res.redirect).toHaveBeenCalledWith(302, `${base}/uploads/vehicles/a.png`);
  } finally {
    server.close();
    fs.rmSync(tmp, { force: true });
    fs.rmSync(FILE, { force: true });
  }
});
