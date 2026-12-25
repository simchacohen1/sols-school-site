/* The boys' "Add to Gallery" button that used to live here was removed (owner, Dec 2026). Do not bring it back:
   tests/gallery-button-removed.test.cjs. The file stays because firebase-config.js and many pages load it, and it
   loads the teacher toolbar on all of them. */
(function () {
  if (typeof document === 'undefined' || window.__fttTeacherToolbarLoading) return;
  window.__fttTeacherToolbarLoading = true;
  const current = document.currentScript;
  if (!current || !current.src) return;
  const script = document.createElement('script');
  script.src = new URL('teacher-global-controls.js?v=20261222-now2-demo1', current.src).href;
  script.async = true;
  (document.head || document.documentElement).appendChild(script);
})();
