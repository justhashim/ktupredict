import {
  describePushPrefs,
  EMPTY_PUSH_PREFS,
  hasAnyPushTarget,
  isCourseAlertActive,
  isSemesterAlertActive,
  normalizePushPrefs,
  toggleCourseAlert,
  toggleSemesterAlert,
  type PushPrefs,
} from '../lib/push-prefs.ts';

const STORAGE_KEY = 'ktupredict-push-prefs';

interface PushConfigResponse {
  enabled: boolean;
  vapidPublicKey: string | null;
}

function readLocalPrefs(): PushPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PUSH_PREFS;
    return normalizePushPrefs(JSON.parse(raw) as Partial<PushPrefs>);
  } catch {
    return EMPTY_PUSH_PREFS;
  }
}

function writeLocalPrefs(prefs: PushPrefs): void {
  try {
    if (!hasAnyPushTarget(prefs)) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked */
  }
}

function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function supportsWebPush(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

let configPromise: Promise<PushConfigResponse> | null = null;
function fetchPushConfig(): Promise<PushConfigResponse> {
  if (!configPromise) {
    configPromise = fetch('/api/push/config')
      .then(async (r) => (r.ok ? (await r.json()) as PushConfigResponse : { enabled: false, vapidPublicKey: null }))
      .catch(() => ({ enabled: false, vapidPublicKey: null }));
  }
  return configPromise;
}

async function getExistingSubscription(): Promise<PushSubscription | null> {
  if (!supportsWebPush()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    return reg ? await reg.pushManager.getSubscription() : null;
  } catch {
    return null;
  }
}

async function ensureSubscription(vapidPublicKey: string): Promise<PushSubscription> {
  const permission = Notification.permission === 'default'
    ? await Notification.requestPermission()
    : Notification.permission;
  if (permission !== 'granted') {
    throw new Error(permission === 'denied' ? 'permission-denied' : 'permission-dismissed');
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}

async function syncServerSubscribe(subscription: PushSubscription, prefs: PushPrefs): Promise<PushPrefs> {
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: subscription.toJSON(), ...prefs }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error || 'Could not save notification preferences.');
  }
  const saved = normalizePushPrefs(await res.json() as Partial<PushPrefs>);
  writeLocalPrefs(saved);
  return saved;
}

async function syncServerUnsubscribe(subscription: PushSubscription | null): Promise<void> {
  if (subscription) {
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => {});
    await subscription.unsubscribe().catch(() => {});
  }
  writeLocalPrefs(EMPTY_PUSH_PREFS);
}

async function loadCurrentPrefs(): Promise<{ prefs: PushPrefs; subscribed: boolean; cfg: PushConfigResponse }> {
  const cfg = await fetchPushConfig();
  const sub = await getExistingSubscription();
  if (!sub || !cfg.enabled) {
    return { prefs: readLocalPrefs(), subscribed: false, cfg };
  }
  try {
    const res = await fetch('/api/push/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    if (res.ok) {
      const data = await res.json() as { subscribed?: boolean } & Partial<PushPrefs>;
      if (data.subscribed) {
        const normalized = normalizePushPrefs(data);
        writeLocalPrefs(normalized);
        return { prefs: normalized, subscribed: true, cfg };
      }
      writeLocalPrefs(EMPTY_PUSH_PREFS);
      return { prefs: EMPTY_PUSH_PREFS, subscribed: false, cfg };
    }
  } catch {
    /* ignore transient status failure */
  }
  return { prefs: readLocalPrefs(), subscribed: true, cfg };
}

function unsupportedMessage(hasLink = true): string {
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const base = isIos
    ? 'On iPhone/iPad, tap Share -> Add to Home Screen first to enable push notifications.'
    : 'This browser does not support push notifications.';
  return hasLink ? `${base} You can still follow via RSS or our channels.` : base;
}

function setStatus(el: HTMLElement | null, msg: string, isError = false): void {
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
  el.dataset.state = isError ? 'error' : 'ok';
}

function initCourseButtons(getState: () => PushPrefs, onChange: (next: PushPrefs) => void): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-notify-course]');
  for (const btn of buttons) {
    const code = btn.dataset.notifyCourse ?? '';
    if (!code) continue;
    const wrap = btn.closest('[data-alerts-root]');
    const status = wrap?.querySelector<HTMLElement>('[data-notify-status]') ?? null;
    const render = (prefs: PushPrefs, subscribed: boolean) => {
      const active = subscribed && isCourseAlertActive(prefs, code);
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
      const label = btn.querySelector<HTMLElement>('[data-notify-label]');
      if (label) label.textContent = active ? `Notifying when ${code} is ready` : 'Notify me when ready';
    };
    render(getState(), supportsWebPush() && hasAnyPushTarget(getState()));

    btn.addEventListener('click', async () => {
      if (!supportsWebPush()) {
        setStatus(status, unsupportedMessage(), true);
        return;
      }
      const cfg = await fetchPushConfig();
      if (!cfg.enabled || !cfg.vapidPublicKey) {
        setStatus(status, 'Browser push is not enabled yet. Follow via RSS or Telegram on the Updates page.', true);
        return;
      }
      btn.disabled = true;
      try {
        const { prefs, subscribed } = await loadCurrentPrefs();
        const currentlyOn = subscribed && isCourseAlertActive(prefs, code);
        const next = toggleCourseAlert(prefs, code, !currentlyOn);
        if (!hasAnyPushTarget(next)) {
          await syncServerUnsubscribe(await getExistingSubscription());
          onChange(EMPTY_PUSH_PREFS);
          render(EMPTY_PUSH_PREFS, false);
          setStatus(status, `Turned off notifications for ${code}.`);
        } else {
          const sub = await ensureSubscription(cfg.vapidPublicKey);
          const saved = await syncServerSubscribe(sub, next);
          onChange(saved);
          render(saved, true);
          setStatus(status, currentlyOn
            ? `Removed ${code} alert. Other alerts stay on.`
            : `We'll send a notification as soon as ${code} is published.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'permission-denied') {
          setStatus(status, 'Notifications are blocked in browser settings. Allow them for this site or use RSS.', true);
        } else if (msg === 'permission-dismissed') {
          setStatus(status, 'Notification permission was dismissed.');
        } else {
          setStatus(status, msg || 'Could not update notification settings.', true);
        }
      } finally {
        btn.disabled = false;
      }
    });
  }
}

function initSemesterButtons(getState: () => PushPrefs, onChange: (next: PushPrefs) => void): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-notify-branch][data-notify-sem]');
  for (const btn of buttons) {
    const branch = btn.dataset.notifyBranch ?? '';
    const sem = btn.dataset.notifySem ?? '';
    if (!branch || !sem) continue;
    const wrap = btn.closest('[data-alerts-root]');
    const status = wrap?.querySelector<HTMLElement>('[data-notify-status]') ?? null;
    const labelText = `${branch.toUpperCase()} ${sem}`;

    const render = (prefs: PushPrefs, subscribed: boolean) => {
      const active = subscribed && isSemesterAlertActive(prefs, branch, sem);
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
      const label = btn.querySelector<HTMLElement>('[data-notify-label]');
      if (label) label.textContent = active ? `Alerts on for ${labelText}` : `Notify me for ${labelText}`;
    };
    render(getState(), hasAnyPushTarget(getState()));

    btn.addEventListener('click', async () => {
      if (!supportsWebPush()) {
        setStatus(status, unsupportedMessage(), true);
        return;
      }
      const cfg = await fetchPushConfig();
      if (!cfg.enabled || !cfg.vapidPublicKey) {
        setStatus(status, 'Browser push is not enabled yet. Use RSS or Telegram on the Updates page.', true);
        return;
      }
      btn.disabled = true;
      try {
        const { prefs, subscribed } = await loadCurrentPrefs();
        const currentlyOn = subscribed && isSemesterAlertActive(prefs, branch, sem);
        if (currentlyOn && prefs.all) {
          setStatus(status, 'You are subscribed to all new courses. Manage this on the Updates page.');
          return;
        }
        const next = toggleSemesterAlert(prefs, branch, sem, !currentlyOn);
        if (!hasAnyPushTarget(next)) {
          await syncServerUnsubscribe(await getExistingSubscription());
          onChange(EMPTY_PUSH_PREFS);
          render(EMPTY_PUSH_PREFS, false);
          setStatus(status, `Turned off ${labelText} alerts.`);
        } else {
          const sub = await ensureSubscription(cfg.vapidPublicKey);
          const saved = await syncServerSubscribe(sub, next);
          onChange(saved);
          render(saved, true);
          setStatus(status, currentlyOn
            ? `Removed ${labelText} from your alerts.`
            : `We'll notify you whenever a new ${labelText} course goes live.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'permission-denied') {
          setStatus(status, 'Notifications are blocked in browser settings. Allow them for this site or use RSS.', true);
        } else if (msg === 'permission-dismissed') {
          setStatus(status, 'Notification permission was dismissed.');
        } else {
          setStatus(status, msg || 'Could not update notification settings.', true);
        }
      } finally {
        btn.disabled = false;
      }
    });
  }
}

function initAlertsPanel(onChange: (next: PushPrefs) => void): void {
  const panel = document.querySelector<HTMLElement>('[data-alerts-panel]');
  if (!panel) return;

  const form = panel.querySelector<HTMLFormElement>('[data-alerts-form]');
  const allInput = panel.querySelector<HTMLInputElement>('input[name="alert-scope"][value="all"]');
  const filterInput = panel.querySelector<HTMLInputElement>('input[name="alert-scope"][value="filtered"]');
  const filterGroups = panel.querySelector<HTMLElement>('[data-alerts-filters]');
  const branchBoxes = [...panel.querySelectorAll<HTMLInputElement>('input[name="alert-branch"]')];
  const semBoxes = [...panel.querySelectorAll<HTMLInputElement>('input[name="alert-sem"]')];
  const saveBtn = panel.querySelector<HTMLButtonElement>('[data-alerts-save]');
  const offBtn = panel.querySelector<HTMLButtonElement>('[data-alerts-off]');
  const status = panel.querySelector<HTMLElement>('[data-notify-status]');
  const coursesWrap = panel.querySelector<HTMLElement>('[data-alerts-courses]');
  const coursesList = panel.querySelector<HTMLElement>('[data-alerts-course-list]');
  const copyRssBtn = panel.querySelector<HTMLButtonElement>('[data-copy-rss]');

  let activePrefs = readLocalPrefs();
  let isSubscribed = false;

  const syncScopeDisabled = () => {
    const all = Boolean(allInput?.checked);
    if (filterGroups) filterGroups.hidden = all;
  };

  const renderCourses = (prefs: PushPrefs) => {
    if (!coursesWrap || !coursesList) return;
    if (prefs.courses.length === 0) {
      coursesWrap.hidden = true;
      coursesList.replaceChildren();
      return;
    }
    coursesWrap.hidden = false;
    coursesList.replaceChildren(...prefs.courses.map((code) => {
      const chip = document.createElement('span');
      chip.className = 'course-chip';
      const link = document.createElement('a');
      link.href = `/${code}/`;
      link.textContent = code;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'chip-rm';
      rm.dataset.removeCourse = code;
      rm.setAttribute('aria-label', `Remove ${code} alert`);
      rm.textContent = '×';
      chip.append(link, rm);
      return chip;
    }));
  };

  const applyToForm = (prefs: PushPrefs, subscribed: boolean) => {
    activePrefs = prefs;
    isSubscribed = subscribed;
    if (allInput && filterInput) {
      allInput.checked = prefs.all;
      filterInput.checked = !prefs.all;
    }
    for (const box of branchBoxes) box.checked = prefs.branches.includes(box.value);
    for (const box of semBoxes) box.checked = prefs.semesters.includes(box.value);
    syncScopeDisabled();
    renderCourses(prefs);
    if (saveBtn) saveBtn.textContent = subscribed ? 'Save alert preferences' : 'Turn on browser notifications';
    if (offBtn) offBtn.hidden = !subscribed;
    if (subscribed) setStatus(status, describePushPrefs(prefs));
  };

  const readFormPrefs = (): PushPrefs => {
    const all = Boolean(allInput?.checked);
    const branches = all ? [] : branchBoxes.filter((b) => b.checked).map((b) => b.value);
    const semesters = all ? [] : semBoxes.filter((b) => b.checked).map((b) => b.value);
    return normalizePushPrefs({ all, branches, semesters, courses: activePrefs.courses });
  };

  applyToForm(activePrefs, false);
  void loadCurrentPrefs().then(({ prefs, subscribed, cfg }) => {
    if (subscribed) applyToForm(prefs, true);
    if (!supportsWebPush()) {
      setStatus(status, unsupportedMessage(false));
      if (saveBtn) saveBtn.disabled = true;
    } else if (!cfg.enabled) {
      if (saveBtn) saveBtn.title = 'Browser push requires VAPID keys and KV storage on Cloudflare';
    }
  });

  allInput?.addEventListener('change', syncScopeDisabled);
  filterInput?.addEventListener('change', syncScopeDisabled);

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supportsWebPush()) {
      setStatus(status, unsupportedMessage(false), true);
      return;
    }
    const next = readFormPrefs();
    if (!hasAnyPushTarget(next)) {
      setStatus(status, 'Pick at least one branch or semester, or choose "All new courses".', true);
      return;
    }
    const cfg = await fetchPushConfig();
    if (!cfg.enabled || !cfg.vapidPublicKey) {
      setStatus(status, 'Browser push is not configured on this server yet. Use the RSS feed or channel links below.', true);
      return;
    }
    if (saveBtn) saveBtn.disabled = true;
    try {
      const sub = await ensureSubscription(cfg.vapidPublicKey);
      const saved = await syncServerSubscribe(sub, next);
      applyToForm(saved, true);
      onChange(saved);
      setStatus(status, describePushPrefs(saved));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'permission-denied') {
        setStatus(status, 'Notifications are blocked in your browser settings. Allow them for this site or use RSS.', true);
      } else if (msg === 'permission-dismissed') {
        setStatus(status, 'Notification permission was dismissed.');
      } else {
        setStatus(status, msg || 'Could not save notification preferences.', true);
      }
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  offBtn?.addEventListener('click', async () => {
    offBtn.disabled = true;
    try {
      await syncServerUnsubscribe(await getExistingSubscription());
      applyToForm(EMPTY_PUSH_PREFS, false);
      onChange(EMPTY_PUSH_PREFS);
      setStatus(status, 'Browser notifications turned off.');
    } finally {
      offBtn.disabled = false;
    }
  });

  coursesList?.addEventListener('click', async (e) => {
    const rm = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-remove-course]');
    const code = rm?.dataset.removeCourse;
    if (!code) return;
    const next = toggleCourseAlert(activePrefs, code, false);
    if (!isSubscribed) {
      writeLocalPrefs(next);
      applyToForm(next, false);
      return;
    }
    try {
      if (!hasAnyPushTarget(next)) {
        await syncServerUnsubscribe(await getExistingSubscription());
        applyToForm(EMPTY_PUSH_PREFS, false);
        onChange(EMPTY_PUSH_PREFS);
        setStatus(status, 'Browser notifications turned off.');
      } else {
        const sub = await getExistingSubscription();
        if (sub) {
          const saved = await syncServerSubscribe(sub, next);
          applyToForm(saved, true);
          onChange(saved);
        }
      }
    } catch {
      setStatus(status, `Could not remove ${code}.`, true);
    }
  });

  copyRssBtn?.addEventListener('click', async () => {
    const rssUrl = new URL('/rss.xml', location.origin).href;
    try {
      await navigator.clipboard.writeText(rssUrl);
      const prev = copyRssBtn.textContent;
      copyRssBtn.textContent = 'RSS link copied';
      window.setTimeout(() => { if (copyRssBtn) copyRssBtn.textContent = prev; }, 2000);
    } catch {
      setStatus(status, `Feed URL: ${rssUrl}`);
    }
  });
}

export function initCourseAlerts(): void {
  let state = readLocalPrefs();
  const updateState = (next: PushPrefs) => { state = next; };
  initAlertsPanel(updateState);
  initCourseButtons(() => state, updateState);
  initSemesterButtons(() => state, updateState);

  void loadCurrentPrefs().then(({ prefs, subscribed }) => {
    if (!subscribed) return;
    state = prefs;
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-notify-course]')) {
      const code = btn.dataset.notifyCourse ?? '';
      const active = isCourseAlertActive(prefs, code);
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
      const label = btn.querySelector<HTMLElement>('[data-notify-label]');
      if (label) label.textContent = active ? `Notifying when ${code} is ready` : 'Notify me when ready';
    }
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-notify-branch][data-notify-sem]')) {
      const branch = btn.dataset.notifyBranch ?? '';
      const sem = btn.dataset.notifySem ?? '';
      const active = isSemesterAlertActive(prefs, branch, sem);
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
      const label = btn.querySelector<HTMLElement>('[data-notify-label]');
      if (label) label.textContent = active ? `Alerts on for ${branch.toUpperCase()} ${sem}` : `Notify me for ${branch.toUpperCase()} ${sem}`;
    }
  });
}
