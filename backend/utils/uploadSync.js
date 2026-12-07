const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

/**
 * Local and live share one MongoDB but not one disk, so an /uploads path saved on one
 * machine 404s on the other. The live server holds every file:
 * - a machine with UPLOADS_SYNC_URL set (local dev) pushes each new upload to live
 *   and redirects /uploads misses to live;
 * - live (UPLOADS_SYNC_SECRET only) accepts those pushes on POST /api/uploads-sync.
 */
const UPLOADS_DIR = path.join(__dirname, '../public/uploads');
const FOLDERS = ['vehicles', 'offers', 'vehicle-documents', 'driver-documents', 'avatars'];
const FILENAME = /^\d+_[a-z0-9]+\.(jpe?g|png|webp|gif|pdf)$/; // the names LocalStorageEngine generates

const liveUrl = () => (process.env.UPLOADS_SYNC_URL || '').replace(/\/$/, '');
const secret = () => process.env.UPLOADS_SYNC_SECRET || '';
const sha = (s) => crypto.createHash('sha256').update(String(s || '')).digest();
const secretOk = (given) => secret().length >= 32 && crypto.timingSafeEqual(sha(given), sha(secret()));

// Never throws: a failed push must not fail the local upload
const pushUpload = async (relativeUrl, absPath) => {
  if (!liveUrl() || !secret()) return;
  try {
    const res = await fetch(`${liveUrl()}/api/uploads-sync${relativeUrl.replace(/^\/uploads/, '')}`, {
      method: 'POST',
      headers: { 'x-sync-secret': secret(), 'content-type': 'application/octet-stream' },
      body: await fs.promises.readFile(absPath),
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) console.warn(`Upload sync to live failed (${res.status}):`, relativeUrl);
  } catch (err) {
    console.warn('Upload sync to live failed:', relativeUrl, err.message);
  }
};

const receiveUpload = [
  express.raw({ type: '*/*', limit: '20mb' }),
  async (req, res) => {
    const { folder, filename } = req.params;
    if (!secretOk(req.get('x-sync-secret'))) return res.status(403).json({ success: false });
    if (!FOLDERS.includes(folder) || !FILENAME.test(filename) || !Buffer.isBuffer(req.body) || !req.body.length) {
      return res.status(400).json({ success: false });
    }
    try {
      await fs.promises.mkdir(path.join(UPLOADS_DIR, folder), { recursive: true });
      await fs.promises.writeFile(path.join(UPLOADS_DIR, folder, filename), req.body, { flag: 'wx' });
    } catch (err) {
      if (err.code !== 'EEXIST') {
        console.error('Upload sync write failed:', err);
        return res.status(500).json({ success: false });
      }
    }
    res.json({ success: true });
  }
];

// Mounted on /uploads after express.static: a file this machine doesn't have is fetched from live
const redirectMissingToLive = (req, res, next) => {
  if (!liveUrl()) return next();
  res.redirect(302, `${liveUrl()}/uploads${req.path}`);
};

module.exports = { pushUpload, receiveUpload, redirectMissingToLive };
