// Applies the saved theme before first paint, so a reader who picked light
// or dark never sees the other one flash. Loaded as a blocking file instead
// of an inline script, because the CSP allows scripts from 'self' only.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('diff:theme');
  } catch (e) {}
  if (theme !== 'light' && theme !== 'dark') return;
  document.documentElement.setAttribute('data-theme', theme);
  var color = theme === 'dark' ? '#030712' : '#f6f7f9';
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++)
    metas[i].setAttribute('content', color);
})();
