// Tiny JSON-file persistence. Good enough for a single-node deployment;
// swap for Postgres/Redis if this ever runs on more than one instance.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MAX_LOG = 300;
const MAX_ACTIVITY = 200;

const empty = () => ({ leads: [], jobs: [], apiLog: [], activity: [] });

let db = empty();
let saveTimer = null;

function load() {
  try {
    if (fs.existsSync(DB_FILE)) {
      db = { ...empty(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
    }
  } catch (err) {
    console.error('[store] could not read db.json, starting fresh:', err.message);
    db = empty();
  }
}

// On Windows the rename can fail for a moment while an editor, indexer or
// antivirus has db.json open, so retry briefly, then fall back to a direct write.
function writeDb(attempt = 0) {
  const json = JSON.stringify(db, null, 2);
  const tmp = DB_FILE + '.tmp';
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    if (attempt < 5 && ['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
      setTimeout(() => writeDb(attempt + 1), 100 * (attempt + 1));
      return;
    }
    try {
      fs.writeFileSync(DB_FILE, json);
      fs.rmSync(tmp, { force: true });
    } catch (err2) {
      console.error('[store] could not save db.json:', err2.message);
    }
  }
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeDb, 150);
}

const id = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

module.exports = {
  load,
  persist,
  id,

  reset() {
    db = empty();
    persist();
  },

  // leads
  leads: () => db.leads,
  lead: (leadId) => db.leads.find((l) => l.id === leadId),
  leadByPhone: (phone) => db.leads.find((l) => l.phone === phone),
  addLead(lead) {
    db.leads.unshift(lead);
    persist();
    return lead;
  },

  // scheduled follow-ups
  jobs: () => db.jobs,
  addJob(job) {
    db.jobs.push(job);
    persist();
    return job;
  },
  pruneJobs() {
    const cutoff = Date.now() - 24 * 3600_000;
    db.jobs = db.jobs.filter((j) => j.status === 'pending' || j.runAt > cutoff);
  },

  // Kipps API call log (shown in the console view)
  apiLog: () => db.apiLog,
  addApiLog(entry) {
    db.apiLog.unshift(entry);
    if (db.apiLog.length > MAX_LOG) db.apiLog.length = MAX_LOG;
    persist();
  },

  // activity feed
  activity: () => db.activity,
  addActivity(item) {
    db.activity.unshift(item);
    if (db.activity.length > MAX_ACTIVITY) db.activity.length = MAX_ACTIVITY;
    persist();
  },
};
