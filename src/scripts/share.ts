const rail = document.querySelector<HTMLElement>('.rail');
const link = rail?.querySelector<HTMLAnchorElement>('[data-share]');
if (rail && link && typeof navigator.share === 'function') {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    navigator.share({ title: rail.dataset.shareTitle ?? '', text: rail.dataset.shareText ?? '', url: rail.dataset.shareUrl ?? '' }).catch(() => { /* cancelled */ });
  });
}
