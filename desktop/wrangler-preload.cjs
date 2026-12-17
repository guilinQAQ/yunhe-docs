// Wrangler bundles yargs, which assumes any process with `process.versions.electron`
// is a bundled Electron GUI app and strips an extra argv element. Our sidecar is
// regular Node-compatible mode (ELECTRON_RUN_AS_NODE), so tell yargs to treat
// argv like Node's [execPath, script, ...args].
process.defaultApp = true;
