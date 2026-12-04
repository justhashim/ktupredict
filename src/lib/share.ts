import type { Course } from './courses.ts';

export interface SharePayload {
  readonly title: string;
  readonly summary: string;
  readonly waHref: string;
}

/** Build course-specific WhatsApp share text and OG summary without exposing untrusted angle brackets. */
export function buildSharePayload(params: {
  code: string;
  name: string;
  course: Course | null;
  pageUrl: string;
}): SharePayload {
  const safeCode = params.code.replace(/[<>]/g, '');
  const safeName = params.name.replace(/[<>]/g, '');
  const { course, pageUrl } = params;

  if (!course) {
    const title = `${safeCode} ${safeName} on KTUPredict`;
    const summary = 'Request this course so it gets forecast next';
    const text = `Request ${safeCode} ${safeName} on KTUPredict so it gets forecast next: ${pageUrl}`;
    return { title, summary, waHref: `https://wa.me/?text=${encodeURIComponent(text)}` };
  }

  const pdfCount = (course.pdf.set1 ? 1 : 0) + (course.pdf.set2 ? 1 : 0);
  const papers = pdfCount === 2 ? ' + 2 practice PDFs' : pdfCount === 1 ? ' + practice PDF' : '';
  const title = `${safeCode} ${safeName} exam forecast`;

  let summary: string;
  if (course.status === 'archive' && course.archive) {
    const a = course.archive;
    summary = `Top ${a.n} topics covered ${a.score}/${a.total} on ${a.exam}`;
  } else if (course.headline) {
    const h = course.headline;
    summary = `Top ${h.n} topics (~${h.score}/${h.total} on past papers)${papers}`;
  } else {
    summary = `Ranked syllabus topics${papers}`;
  }

  const text = `${safeCode} ${safeName} — ${summary}: ${pageUrl}`;
  return { title, summary, waHref: `https://wa.me/?text=${encodeURIComponent(text)}` };
}
