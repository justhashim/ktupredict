export const SITE = { url: 'https://ktupredict.live', name: 'KTUPredict' } as const;
export const RESULTS_URL = '/results/';
export const REPO_URL = 'https://github.com/justhashim/ktupredict';

export const AUTHOR = {
  name: 'Hashim Mohamed',
  fullName: 'Hashim Mohamed T A',
  url: 'https://hashimweb.netlify.app/',
  profiles: [
    { label: 'Portfolio', url: 'https://hashimweb.netlify.app/' },
    { label: 'GitHub', url: 'https://github.com/justhashim' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/hashimmohamedta/' },
    { label: 'Medium', url: 'https://hashimmohamedta.medium.com/' },
    { label: 'Instagram', url: 'https://www.instagram.com/ha._shim_/' },
  ],
} as const;

export const FORM = {
  url: 'https://docs.google.com/forms/d/e/1FAIpQLSdny13r4zzwfQwvKS3qzbtRh9U3YioSrECGkmtzn5M3VX6BYw/viewform',
  branch: 'entry.1317500550',
  code: 'entry.1849867850',
  name: 'entry.231251397',
  branchOptions: [
    'Computer Science and Engineering',
    'Electronics and Communication Engineering',
    'Electrical and Electronics Engineering',
    'Mechanical Engineering',
    'Civil Engineering',
  ],
} as const;

export const NOT_AFFILIATED = 'Not affiliated with APJ Abdul Kalam Technological University';

export const SUPPORT = { url: '/support/', upiId: 'hashimmohammed212-1@oksbi' } as const;

export const DONATION_JAR = {
  label: 'Exam-week chaya jar',
  period: 'Dec 2026 exams',
  raised: 115,
  goal: 500,
  supporters: 5,
  updatedAt: '2026-12-06',
} as const;

/** Google AdSense publisher ID (public). Override with PUBLIC_ADSENSE_CLIENT; set it to `off` to disable ads. */
export const ADSENSE_CLIENT = 'ca-pub-1144336391214857';

export const CONTACT_EMAIL = 'hashimmohammed212@gmail.com';

/** Optional public channel URLs for course alerts. Override with PUBLIC_TELEGRAM_URL / PUBLIC_WHATSAPP_URL. */
export const CHANNELS = {
  telegram: 'https://t.me/ktupredict',
  whatsapp: 'https://whatsapp.com/channel/0029VbEai0a17EmwohI6C52E',
} as const;
