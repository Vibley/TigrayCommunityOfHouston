const track = document.querySelector('.hero-slides');

if (track && track.children.length > 1) {
  const controls = document.querySelector('.hero-slide-controls');
  const counter = controls.querySelector('.hero-slide-count');
  const total = track.children.length;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const toggle = controls.querySelector('[data-rotate]');
  let paused = reducedMotion.matches;
  let timer;
  function schedule() {
    clearTimeout(timer);
    toggle.textContent = paused ? 'Play' : 'Pause';
    counter.setAttribute('aria-live', paused ? 'polite' : 'off');
    if (!paused && !document.hidden) timer = setTimeout(() => move(1), 30000);
  }
  const currentPhoto = () => Math.round(track.scrollLeft / track.clientWidth);
  const updateCounter = () => {
    counter.textContent = `${currentPhoto() + 1} / ${total}`;
  };
  const move = step => {
    const next = (currentPhoto() + step + total) % total;
    track.scrollTo({
      left: next * track.clientWidth,
      behavior: reducedMotion.matches ? 'instant' : 'smooth'
    });
    schedule();
  };

  controls.hidden = false;
  updateCounter();
  schedule();
  document.addEventListener('visibilitychange', schedule);
  toggle.addEventListener('click', () => {
    paused = !paused;
    schedule();
  });
  reducedMotion.addEventListener('change', () => {
    paused = reducedMotion.matches;
    schedule();
  });
  track.addEventListener('pointerup', schedule);
  track.addEventListener('scroll', updateCounter, { passive: true });
  track.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1);
  });
  controls.addEventListener('click', event => {
    const button = event.target.closest('[data-photo-step]');
    if (button) move(Number(button.dataset.photoStep));
  });
}
