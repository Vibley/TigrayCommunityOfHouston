function cleanLocation() {
  if (!location.hash) return;
  const target = document.getElementById(location.hash.slice(1));
  if (target?.dataset.path && encodeURI(target.dataset.path) !== location.pathname) {
    location.replace(target.dataset.path);
    return;
  }
  history.replaceState(null, '', location.pathname + location.search);
  target?.scrollIntoView();
}
cleanLocation();
window.addEventListener('hashchange', cleanLocation);

const quickToggle = document.querySelector('.quick-toggle');
if (quickToggle) {
  quickToggle.addEventListener('click', () => {
    quickToggle.setAttribute('aria-expanded', String(quickToggle.getAttribute('aria-expanded') !== 'true'));
  });
  quickToggle.classList.add('ready');
}

const navigation = document.querySelector('.header-inner nav');
if (navigation) {
  const icons = {
    '/': 'M3 11 12 3l9 8M5 9v12h5v-7h4v7h5V9',
    '/about': 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.4',
    '/events': 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 15h3',
    '/news': 'M5 20h14a2 2 0 0 0 2-2V7h-4M5 20a2 2 0 0 1-2-2V4h14v14q0 2 2 2M7 8h6m-6 4h6m-6 4h4',
    '/resources': 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    '/contact': 'M12 21 4 13C-3 6 7 0 12 7c5-7 15-1 8 6Z',
    '/become-a-member': 'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21q0-6 7-6t7 6M19 8v6m-3-3h6'
  };
  for (const link of navigation.querySelectorAll('a')) {
    let path = icons[link.getAttribute('href').replace(/\/$/, '') || '/'];
    if (link.classList.contains('membership-fee')) {
      path = 'M5 5h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V8q0-3 3-3ZM2 10h20M6 15h3';
    } else if (link.href.includes('/make-a-difference-for-houston-tigray-community')) {
      path = 'M12 21 3.6 12.4A5.5 5.5 0 0 1 12 5.3a5.5 5.5 0 0 1 8.4 7.1Z';
    }
    if (path) link.insertAdjacentHTML('afterbegin',
      '<svg class="nav-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>');
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'menu-toggle';
  toggle.setAttribute('aria-label', 'Main navigation');
  navigation.id ||= 'main-navigation';
  toggle.setAttribute('aria-controls', navigation.id);
  const closeMenu = () => toggle.setAttribute('aria-expanded', 'false');
  closeMenu();
  navigation.before(toggle);

  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('click', event => {
    if (!toggle.contains(event.target)) closeMenu();
  });
  navigation.parentElement.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      closeMenu();
      toggle.focus();
    }
  });
  window.matchMedia('(max-width: 1180px)').addEventListener('change', closeMenu);
}

document.querySelector('.skip')?.addEventListener('click', event => {
  const main = document.querySelector('main');
  if (!main) return;

  event.preventDefault();
  main.focus();
  main.scrollIntoView();
});
