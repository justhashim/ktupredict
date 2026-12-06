export interface PushPrefs {
  all: boolean;
  branches: string[];
  semesters: string[];
  courses: string[];
}

export const EMPTY_PUSH_PREFS: PushPrefs = {
  all: false,
  branches: [],
  semesters: [],
  courses: [],
};

const VALID_BRANCHES = new Set(['cse', 'ece', 'eee', 'me', 'ce', 'el']);
const VALID_SEMESTERS = new Set(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']);
const COURSE_RE = /^[A-Z0-9]{2,16}$/;

export function normalizePushPrefs(raw: Partial<PushPrefs> | null | undefined): PushPrefs {
  return {
    all: Boolean(raw?.all),
    branches: [...new Set((raw?.branches ?? []).map((b) => String(b).trim().toLowerCase()).filter((b) => VALID_BRANCHES.has(b)))].sort(),
    semesters: [...new Set((raw?.semesters ?? []).map((s) => String(s).trim().toUpperCase()).filter((s) => VALID_SEMESTERS.has(s)))].sort(),
    courses: [...new Set((raw?.courses ?? []).map((c) => String(c).trim().toUpperCase()).filter((c) => COURSE_RE.test(c)))].sort().slice(0, 30),
  };
}

export function hasAnyPushTarget(prefs: PushPrefs): boolean {
  return prefs.all || prefs.branches.length > 0 || prefs.semesters.length > 0 || prefs.courses.length > 0;
}

export function isCourseAlertActive(prefs: PushPrefs, code: string): boolean {
  return prefs.courses.includes(code.trim().toUpperCase());
}

export function isSemesterAlertActive(prefs: PushPrefs, branch: string, semester: string): boolean {
  const b = branch.trim().toLowerCase();
  const s = semester.trim().toUpperCase();
  if (prefs.all) return true;
  return prefs.branches.includes(b) && (prefs.semesters.length === 0 || prefs.semesters.includes(s));
}

export function toggleCourseAlert(prefs: PushPrefs, code: string, enabled: boolean): PushPrefs {
  const upper = code.trim().toUpperCase();
  const courses = enabled
    ? [...prefs.courses, upper]
    : prefs.courses.filter((c) => c !== upper);
  return normalizePushPrefs({ ...prefs, courses });
}

export function toggleSemesterAlert(prefs: PushPrefs, branch: string, semester: string, enabled: boolean): PushPrefs {
  const b = branch.trim().toLowerCase();
  const s = semester.trim().toUpperCase();
  if (enabled) {
    return normalizePushPrefs({
      ...prefs,
      branches: [...prefs.branches, b],
      semesters: [...prefs.semesters, s],
    });
  }
  const branches = prefs.branches.filter((x) => x !== b);
  const semesters = branches.length === 0 ? [] : prefs.semesters.filter((x) => x !== s);
  return normalizePushPrefs({ ...prefs, all: false, branches, semesters });
}

export function describePushPrefs(prefs: PushPrefs): string {
  const parts: string[] = [];
  if (prefs.all) {
    parts.push('all new courses');
  } else if (prefs.branches.length > 0 || prefs.semesters.length > 0) {
    const branchText = prefs.branches.length > 0 ? prefs.branches.map((b) => b.toUpperCase()).join(', ') : 'all branches';
    const semText = prefs.semesters.length > 0 ? prefs.semesters.join(', ') : 'all semesters';
    parts.push(`${branchText} (${semText})`);
  }
  if (prefs.courses.length > 0) {
    parts.push(`${prefs.courses.length} saved ${prefs.courses.length === 1 ? 'course' : 'courses'}`);
  }
  return parts.length > 0 ? `Alerts on for ${parts.join(' + ')}.` : 'Notifications are off.';
}
