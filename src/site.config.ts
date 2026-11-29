export const SITE = { url: 'https://ktupredict.vercel.app', name: 'KTUPredict' } as const;

export const FORM = {
  url: 'https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform',
  branch: 'entry.1317500550',
  code: 'entry.1849867850',
  name: 'entry.231251397',
} as const;

export const CORE_BRANCHES: readonly string[] = [
  'Computer Science and Engineering',
  'Electronics and Communication Engineering',
  'Electrical and Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
];

export const NOT_AFFILIATED = 'Not affiliated with APJ Abdul Kalam Technological University';

/** The owner's tip jar. One fixed URL; it is the only buymeachai.in link on the site. */
export const SUPPORT = { url: 'https://www.buymeachai.in/hashimmohamed', name: 'Hashim' } as const;
