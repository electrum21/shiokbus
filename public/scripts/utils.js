// ── SHARED UTILITIES (utils.js) ──
// Small helpers with no app state. Loaded first, so every other script can use them.

// For failures the app recovers from: the user sees a fallback, but the cause stays visible in the console.
function logError(where, err) {
  console.warn(`[shiokbus] ${where}:`, err);
}
