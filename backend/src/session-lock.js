import { randomUUID } from 'node:crypto';
import { getLock, setLock, clearLock } from './db.js';

const EXPIRY_MS = 18_000; // release lock after 18 s without a heartbeat

// On startup: reload persisted lock; discard if already expired.
function loadPersistedLock() {
  const row = getLock();
  if (!row) return null;
  if (Date.now() - row.last_seen > EXPIRY_MS) {
    clearLock();
    return null;
  }
  return { token: row.token, lastSeen: row.last_seen };
}

let lock = loadPersistedLock();

function persist() {
  if (lock) setLock(lock.token, lock.lastSeen);
  else      clearLock();
}

function expired() {
  return lock && Date.now() - lock.lastSeen > EXPIRY_MS;
}

function current() {
  if (expired()) { lock = null; clearLock(); }
  return lock;
}

export function isLocked()       { return current() !== null; }
export function validate(token)  { return current()?.token === token; }

export function claim() {
  if (isLocked()) return null;
  lock = { token: randomUUID(), lastSeen: Date.now() };
  persist();
  return lock.token;
}

export function heartbeat(token) {
  if (!validate(token)) return false;
  lock.lastSeen = Date.now();
  setLock(lock.token, lock.lastSeen);
  return true;
}

export function release(token) {
  if (!validate(token)) return false;
  lock = null;
  clearLock();
  return true;
}

// steal() always succeeds — caller must clear deployment data before calling.
export function steal() {
  lock = { token: randomUUID(), lastSeen: Date.now() };
  persist();
  return lock.token;
}

export function status() {
  return { locked: isLocked() };
}
