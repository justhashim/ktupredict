// The one motion on the site: each top-topic tag settles in when its row first scrolls into view,
// a few at a time. Without JS (or IntersectionObserver) the tags are simply shown.
const stamps = Array.from(document.querySelectorAll<HTMLElement>('.tier.must, .stamp[data-land]'));
if (!('IntersectionObserver' in window)) {
  stamps.forEach((s) => s.classList.add('in'));
} else {
  const io = new IntersectionObserver((entries) => {
    entries
      .filter((e) => e.isIntersecting)
      .map((e) => e.target as HTMLElement)
      .forEach((el, i) => {
        el.style.setProperty('--i', String(i));
        el.classList.add('in');
        io.unobserve(el);
      });
  }, { rootMargin: '0px 0px -10% 0px' });
  stamps.forEach((s) => io.observe(s));
}
