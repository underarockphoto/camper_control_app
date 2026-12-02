import { createStore, useStore } from './store';
import { settings } from './settings';

export type Theme = 'light' | 'dark' | 'night';

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Picks the theme for the current time from the Settings → Display times. */
export function themeForNow(d = new Date()): Theme {
  const s = settings.get();
  if (!s.modeFollowsTime) return 'light';
  const now = d.getHours() * 60 + d.getMinutes();
  // Sort the three start times around the clock and find the latest one passed.
  const starts: Array<[number, Theme]> = [
    [mins(s.lightFrom), 'light'], [mins(s.darkFrom), 'dark'], [mins(s.nightFrom), 'night'],
  ];
  starts.sort((a, b) => a[0] - b[0]);
  let cur = starts[starts.length - 1][1];
  for (const [t, th] of starts) if (now >= t) cur = th;
  return cur;
}

// Set once when the app loads; the on-screen switch overrides it until reload.
export const themeStore = createStore<{ theme: Theme }>({ theme: themeForNow() });
export const useTheme = () => useStore(themeStore, (s) => s.theme);
export const setTheme = (theme: Theme) => themeStore.set({ theme });

function apply() {
  const t = themeStore.get().theme;
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', t === 'light' ? '#f6efe8' : t === 'dark' ? '#16110e' : '#000000');
}
themeStore.subscribe(apply);
apply();
