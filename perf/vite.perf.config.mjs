// The desktop build (vite.electron.config.js), pointed at the benchmark backend's port and
// written outside the app. Run from graphnotelm-fe:
//   PERF_OUT_DIR=<dir> node node_modules/vite/bin/vite.js build --config ../perf/vite.perf.config.mjs
import base from '../graphnotelm-fe/vite.electron.config.js'

export default {
  ...base,
  // Source maps let perf/profile-top.mjs name the minified functions in a profile.
  build: { ...base.build, outDir: process.env.PERF_OUT_DIR, emptyOutDir: true, sourcemap: true },
  define: { ...base.define, 'import.meta.env.VITE_API_URL': JSON.stringify(`http://localhost:${process.env.PERF_PORT || 5099}`) },
}
