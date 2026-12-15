// One-time setup: creates the custom fields and tags AdmitFlow writes to.
//   npm run setup:kipps
const config = require('../server/config');
const store = require('../server/store');
const kipps = require('../server/kipps');

(async () => {
  if (config.mode !== 'live') {
    console.log('KIPPS_API_KEY (or KIPPS_USERNAME/PASSWORD) is not set, so there is nothing to set up yet.');
    process.exit(0);
  }
  store.load();
  console.log(`Setting up Kipps workspace at ${config.kipps.baseUrl} …`);
  try {
    await kipps.ensureWorkspace();
    for (const entry of [...store.apiLog()].reverse()) {
      console.log(`  ${entry.ok ? '✔' : '✖'} ${entry.method.padEnd(5)} ${entry.path}  ${entry.label || ''} (${entry.status})`);
    }
    console.log('\nDone. Custom fields:', kipps.CUSTOM_FIELDS.map((f) => f.name).join(', '));
    console.log('Tags:', kipps.TAGS.join(', '));
  } catch (err) {
    console.error('\nSetup failed:', err.message);
    if (err.data) console.error(JSON.stringify(err.data, null, 2));
    process.exit(1);
  }
  setTimeout(() => process.exit(0), 300);
})();
