import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { pipeline } from 'stream/promises';
import Database from 'better-sqlite3';
import cron from 'node-cron';
import { config } from '../config';
import { db } from '../db';
import { deliverPrivacyErasureOutbox } from './sonder-erasure-bridge';
import { deliverSalesOutbox, scrubExpiredSalesOutbox } from './sonder-sales-bridge';
import { validateMetaConnections } from './meta-channel-oauth';

const BACKUP_DIR = path.join(config.dataDir, 'backups');
const MAX_LOCAL_BACKUPS = 14;
let bridgeJobRunning = false;
let bridgeWarningAt = 0;

export async function runOccupancyBridgeJobs(): Promise<void> {
  if (bridgeJobRunning) return;
  bridgeJobRunning = true;
  try {
    const sales = await deliverSalesOutbox();
    if (!sales.configured && String(process.env.SALES_BRIDGE_REQUIRED || '').toLowerCase() === 'true') {
      const now = Date.now();
      if (now - bridgeWarningAt > 60 * 60_000) {
        bridgeWarningAt = now;
        console.error('[occupancy] Sales bridge is required but not configured');
      }
    }
    if (sales.delivered || sales.failed) {
      console.log(`[occupancy] sales outbox delivered=${sales.delivered} failed=${sales.failed}`);
    }

    const privacy = await deliverPrivacyErasureOutbox();
    if (privacy.delivered || privacy.failed) {
      console.log(`[occupancy] privacy outbox delivered=${privacy.delivered} failed=${privacy.failed}`);
    }
  } catch (error) {
    console.error('[occupancy] outbox job failed:', error);
  } finally {
    bridgeJobRunning = false;
  }
}

export async function createLocalOccupancyBackup(): Promise<string> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rawPath = path.join(BACKUP_DIR, `occupancy-${stamp}.sqlite`);
  const archivePath = `${rawPath}.gz`;

  try {
    await db.backup(rawPath);
    const verificationDb = new Database(rawPath, { readonly: true, fileMustExist: true });
    const check = verificationDb.pragma('quick_check', { simple: true });
    verificationDb.close();
    if (check !== 'ok') throw new Error(`SQLite quick_check failed: ${String(check)}`);

    await pipeline(
      fs.createReadStream(rawPath),
      zlib.createGzip({ level: 6 }),
      fs.createWriteStream(archivePath),
    );
    fs.unlinkSync(rawPath);

    const backups = fs.readdirSync(BACKUP_DIR)
      .filter((name) => /^occupancy-.*\.sqlite\.gz$/.test(name))
      .sort()
      .reverse();
    for (const expired of backups.slice(MAX_LOCAL_BACKUPS)) {
      fs.unlinkSync(path.join(BACKUP_DIR, expired));
    }
    console.log(`[occupancy] local backup created: ${path.basename(archivePath)}`);
    return archivePath;
  } catch (error) {
    for (const candidate of [rawPath, archivePath]) {
      try { if (fs.existsSync(candidate)) fs.unlinkSync(candidate); } catch {}
    }
    throw error;
  }
}

export function startOccupancyScheduler(): void {
  void runOccupancyBridgeJobs();
  cron.schedule('* * * * *', () => { void runOccupancyBridgeJobs(); }, { timezone: config.tz });
  cron.schedule('20 2 * * *', () => {
    void createLocalOccupancyBackup().catch((error) => console.error('[occupancy] backup failed:', error));
  }, { timezone: config.tz });
  cron.schedule('40 2 * * *', () => {
    try {
      const scrubbed = scrubExpiredSalesOutbox();
      if (scrubbed > 0) console.log(`[occupancy] scrubbed ${scrubbed} expired lead payload(s)`);
    } catch (error) {
      console.error('[occupancy] retention scrub failed:', error);
    }
  }, { timezone: config.tz });
  cron.schedule('15 3 * * *', () => {
    void validateMetaConnections()
      .then((result) => {
        if (result.checked || result.failed) {
          console.log(`[occupancy] Meta credentials checked=${result.checked} failed=${result.failed}`);
        }
      })
      .catch((error) => console.error('[occupancy] Meta credential validation failed:', error));
  }, { timezone: config.tz });
  console.log('[occupancy] scheduler enabled: outbox, privacy, local backup, retention, Meta validation');
}
