// Grow each topic's bar when its row scrolls into view, in small staggered batches.
// Without JS (or without IntersectionObserver) the bars are drawn at full width by CSS.
const bars = Array.from(document.querySelectorAll<HTMLElement>('.wbar'));
if (!('IntersectionObserver' in window)) {
  bars.forEach((b) => b.classList.add('in'));
} else {
  const io = new IntersectionObserver((entries) => {
    let i = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      if (!el.style.getPropertyValue('--i')) el.style.setProperty('--i', String(i++));
      el.classList.add('in');
      io.unobserve(el);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  bars.forEach((b) => io.observe(b));
}
