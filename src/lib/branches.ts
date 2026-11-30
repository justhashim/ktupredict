/** Branch labels and slugs used in /branch/<slug>/ URLs. */
export interface BranchInfo { readonly name: string; readonly slug: 'cse' | 'ece' | 'eee' | 'me' | 'ce' | 'el'; readonly short: string }

export const BRANCHES: readonly BranchInfo[] = [
  { name: 'Computer Science and Engineering', slug: 'cse', short: 'Computer Science' },
  { name: 'Electronics and Communication Engineering', slug: 'ece', short: 'Electronics & Communication' },
  { name: 'Electrical and Electronics Engineering', slug: 'eee', short: 'Electrical & Electronics' },
  { name: 'Mechanical Engineering', slug: 'me', short: 'Mechanical' },
  { name: 'Civil Engineering', slug: 'ce', short: 'Civil' },
  { name: 'Electrical and Computer Engineering', slug: 'el', short: 'Electrical & Computer' },
];

export const SEMESTERS: readonly string[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];

export const branchBySlug = (slug: string): BranchInfo | undefined => BRANCHES.find((b) => b.slug === slug);

/** The two KTU B.Tech schemes a student can be on, newest first. */
export interface SchemeInfo { readonly id: '2024' | '2019'; readonly label: string }
export const SCHEMES: readonly SchemeInfo[] = [
  { id: '2024', label: '2024 scheme' },
  { id: '2019', label: '2019 scheme' },
];
export const schemeById = (id: string): SchemeInfo | undefined => SCHEMES.find((s) => s.id === id);
