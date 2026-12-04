// Focus session: one topic, one short timed block, fewer distractions, then a recall prompt.
// Why: a short fixed block lowers the cost of starting (procrastination tracks how aversive a task
// feels up front), dimming everything else removes competing cues, and explaining from memory at
// the end (retrieval practice) fixes the topic better than rereading it.
// State lives in sessionStorage so a reload mid-session keeps the clock; nothing leaves the browser.

const KEY = 'ktupredict-focus';
const SESSION_MINUTES = 25;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const SESSION_MS = SESSION_MINUTES * SECONDS_PER_MINUTE * MS_PER_SECOND;
const TICK_MS = MS_PER_SECOND;
const pad = (n: number): string => String(n).padStart('00'.length, '0');

interface Session { readonly code: string; readonly rank: number; readonly name: string; readonly endsAt: number; readonly pausedLeft?: number }

const root = document.querySelector<HTMLElement>('#topics');
const code = root?.dataset.course;
const startBtn = document.querySelector<HTMLButtonElement>('[data-focus-start]');
const bar = document.querySelector<HTMLElement>('[data-focus-bar]');

const read = (): Session | null => {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
    return s && s.code === code && Number.isInteger(s.rank) && typeof s.endsAt === 'number' ? s : null;
  } catch {
    return null;
  }
};
const write = (s: Session | null): void => {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY);
  } catch { /* storage blocked: the session lasts until reload */ }
};

const mmss = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / MS_PER_SECOND));
  return `${pad(Math.floor(total / SECONDS_PER_MINUTE))}:${pad(total % SECONDS_PER_MINUTE)}`;
};

if (root && code && startBtn && bar) {
  const baseTitle = document.title;
  const topicEl = bar.querySelector<HTMLAnchorElement>('[data-focus-topic]');
  const timeEl = bar.querySelector<HTMLElement>('[data-focus-time]');
  const pauseBtn = bar.querySelector<HTMLButtonElement>('[data-focus-pause]');
  const endBtn = bar.querySelector<HTMLButtonElement>('[data-focus-end]');
  const msgEl = bar.querySelector<HTMLElement>('[data-focus-msg]');
  const doneBtn = bar.querySelector<HTMLButtonElement>('[data-focus-done]');
  const shareLink = bar.querySelector<HTMLAnchorElement>('[data-focus-share]');
  let session = read();
  let timer: number | undefined;

  const firstOpen = (): { rank: number; name: string } | null => {
    // A topic due for review comes first, then the next one not yet revised.
    const all = [...root.querySelectorAll<HTMLElement>('li.topic')];
    const row = all.find((li) => li.classList.contains('is-due')) ?? all.find((li) => !li.classList.contains('is-done'));
    return row ? { rank: Number(row.dataset.rank), name: row.querySelector('.tn')?.textContent?.trim() ?? '' } : null;
  };
  const leftOf = (s: Session): number => s.pausedLeft ?? s.endsAt - Date.now();
  const say = (text: string): void => { msgEl?.replaceChildren(text); };

  const paint = (): void => {
    const on = session !== null;
    document.documentElement.classList.toggle('focus-on', on);
    bar.toggleAttribute('hidden', !on);
    root.querySelectorAll('li.topic.focus-current').forEach((li) => li.classList.remove('focus-current'));
    if (!session) {
      document.title = baseTitle;
      return;
    }
    const s = session;
    root.querySelector(`#t${s.rank}`)?.classList.add('focus-current');
    topicEl?.setAttribute('href', `#t${s.rank}`);
    topicEl?.replaceChildren(`#${s.rank} ${s.name}`);
    const left = leftOf(s);
    const finished = left <= 0;
    timeEl?.replaceChildren(finished ? '00:00' : mmss(left));
    pauseBtn?.toggleAttribute('hidden', finished);
    pauseBtn?.replaceChildren(s.pausedLeft === undefined ? 'Pause' : 'Resume');
    doneBtn?.toggleAttribute('hidden', !finished);
    shareLink?.toggleAttribute('hidden', !finished);
    bar.classList.toggle('is-finished', finished);
    document.title = finished ? `Done · ${baseTitle}` : `${mmss(left)} · Focus · ${baseTitle}`;
    if (finished) say('Time. Close the notes and explain this topic out loud from memory for two minutes, then take a five-minute break.');
  };

  const stopTicking = (): void => { window.clearInterval(timer); timer = undefined; };
  const tick = (): void => {
    paint();
    if (session && leftOf(session) <= 0) stopTicking();
  };
  const startTicking = (): void => {
    stopTicking();
    timer = window.setInterval(tick, TICK_MS);
  };

  const begin = (): void => {
    const t = firstOpen();
    if (!t) return;
    session = { code, rank: t.rank, name: t.name, endsAt: Date.now() + SESSION_MS };
    write(session);
    say('Only this topic for 25 minutes. Read it, then try the past questions.');
    paint();
    startTicking();
    document.querySelector(`#t${t.rank}`)?.scrollIntoView({ block: 'start' });
  };
  const end = (): void => {
    session = null;
    write(null);
    stopTicking();
    say('');
    paint();
  };

  startBtn.removeAttribute('hidden');
  startBtn.addEventListener('click', begin);
  endBtn?.addEventListener('click', end);
  pauseBtn?.addEventListener('click', () => {
    if (!session) return;
    session = session.pausedLeft === undefined
      ? { ...session, pausedLeft: leftOf(session) }
      : { code: session.code, rank: session.rank, name: session.name, endsAt: Date.now() + (session.pausedLeft ?? 0) };
    write(session);
    if (session.pausedLeft === undefined) startTicking(); else stopTicking();
    say(session.pausedLeft === undefined ? 'Back to it.' : 'Paused. The clock waits for you.');
    paint();
  });
  doneBtn?.addEventListener('click', () => {
    if (!session) return;
    const toggle = root.querySelector<HTMLButtonElement>(`button[data-done="${session.rank}"]`);
    if (toggle && (toggle.getAttribute('aria-pressed') === 'false' || toggle.classList.contains('is-due'))) toggle.click();
    end();
  });
  // Leaving the tab is the commonest distraction: on return, say plainly how much time is left.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !session || session.pausedLeft !== undefined) return;
    const left = leftOf(session);
    if (left > 0) say(`Welcome back. ${mmss(left)} left on this topic.`);
    paint();
  });

  if (session) {
    paint();
    if (session.pausedLeft === undefined) startTicking();
  }
}
