// Sets light or dark before anything is drawn, so the wrong one never flashes. Loaded on its own because the page allows no inline scripts.
(() => {
  const root = document.documentElement;
  const device = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    let choice = null;
    try {
      choice = localStorage.getItem('onevault-theme');
    } catch {
      // Storage is blocked: follow the device.
    }
    const hour = new Date().getHours();
    const dark = choice === 'dark' || (choice === 'night' ? hour >= 19 || hour < 7 : choice !== 'light' && device.matches);
    const theme = dark ? 'dark' : 'light';
    if (root.dataset.theme === theme) return;
    root.dataset.theme = theme;
    // Colours the phone's status bar.
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0b0a08' : '#f8f6f1';
  };
  apply();
  device.addEventListener('change', apply);
  document.addEventListener('visibilitychange', apply);
  addEventListener('storage', apply);
  addEventListener('onevault-theme', apply);
  setInterval(apply, 60_000);
})();
