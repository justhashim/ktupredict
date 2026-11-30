import { FORM } from '../site.config.ts';

export interface RequestTarget {
  code: string;
  name: string;
  branches: string[];
}

/** Prefilled link to the course request form. Values are encoded, never concatenated raw. */
export function requestUrl(c: RequestTarget): string {
  const p = new URLSearchParams();
  p.set('usp', 'pp_url');
  const branch = c.branches[0];
  if (branch) {
    if (FORM.branchOptions.some((option) => option === branch)) {
      p.set(FORM.branch, branch);
    } else {
      p.set(FORM.branch, '__other_option__');
      p.set(`${FORM.branch}.other_option_response`, branch);
    }
  }
  p.set(FORM.code, c.code);
  p.set(FORM.name, c.name);
  return `${FORM.url}?${p.toString()}`;
}
