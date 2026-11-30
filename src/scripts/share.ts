const link = document.querySelector<HTMLAnchorElement>('[data-share]');
if (link && typeof navigator.share === 'function') {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const { shareTitle, shareUrl } = link.dataset;
    navigator.share({ title: shareTitle, text: shareTitle, url: shareUrl }).catch(() => { /* cancelled */ });
  });
}
