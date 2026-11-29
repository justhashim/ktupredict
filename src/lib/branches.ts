import { CORE_BRANCHES } from '../site.config.ts';

/** The five core branches, with the short slug used in /branch/<slug>/ URLs and a short display name. */
export interface BranchInfo { readonly name: string; readonly slug: string; readonly short: string; readonly icon: 'cse' | 'ece' | 'eee' | 'me' | 'ce' }

const INFO: Readonly<Record<string, Omit<BranchInfo, 'name'>>> = {
  'Computer Science and Engineering': { slug: 'cse', short: 'Computer Science', icon: 'cse' },
  'Electronics and Communication Engineering': { slug: 'ece', short: 'Electronics & Communication', icon: 'ece' },
  'Electrical and Electronics Engineering': { slug: 'eee', short: 'Electrical & Electronics', icon: 'eee' },
  'Mechanical Engineering': { slug: 'me', short: 'Mechanical', icon: 'me' },
  'Civil Engineering': { slug: 'ce', short: 'Civil', icon: 'ce' },
};

export const BRANCHES: readonly BranchInfo[] = CORE_BRANCHES.filter((n) => n in INFO).map((name) => ({ name, ...INFO[name] }));

export const SEMESTERS: readonly string[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];

export const branchBySlug = (slug: string): BranchInfo | undefined => BRANCHES.find((b) => b.slug === slug);

/** The two KTU B.Tech schemes a student can be on, newest first. */
export interface SchemeInfo { readonly id: '2024' | '2019'; readonly label: string; readonly who: string }
export const SCHEMES: readonly SchemeInfo[] = [
  { id: '2024', label: '2024 scheme', who: 'You joined B.Tech in 2024 or later' },
  { id: '2019', label: '2019 scheme', who: 'You joined B.Tech between 2019 and 2023' },
];
export const schemeById = (id: string): SchemeInfo | undefined => SCHEMES.find((s) => s.id === id);
