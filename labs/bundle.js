/* Teacher Labs: join a tool's files into ONE html page, in the teacher's browser, before upload.
 * The tool runs in a locked box that cannot load anything (no network), so everything it uses must be inside the page:
 *   <script src="game.js">            -> <script>...the file...</script>
 *   <script src="sols-lab.js">         -> the SOLS helper (labs/sols-lab.js), even if he did not upload it
 *   <link rel="stylesheet" href="x.css"> -> <style>...</style>
 *   src="cat.png", url(cat.png), "cat.png" in a script -> the picture / sound itself (a data: address)
 * Anything it points at that was not uploaded is reported (missing), and outside addresses (http...) are reported (outside),
 * so the upload page can say what will not work. This is a convenience, not a security step: the locked box is.
 * Works in the browser (window.B3LabBundle) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3LabBundle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TEXT = /\.(html?|m?js|css|json|txt)$/i;
  var HELPER = 'sols-lab.js';

  function norm(p) { return String(p || '').replace(/\\/g, '/').replace(/[?#].*$/, '').replace(/^\.\//, '').replace(/^\/+/, ''); }
  function base(p) { var n = norm(p); return n.slice(n.lastIndexOf('/') + 1); }
  function isOutside(p) { return /^(https?:)?\/\//i.test(String(p || '').trim()); }
  function isInline(p) { return /^(data:|blob:|#|javascript:|mailto:)/i.test(String(p || '').trim()); }
  function safeScript(text) { return String(text).replace(/<\/(script)/gi, '<\\/$1'); }
  function safeStyle(text) { return String(text).replace(/<\/(style)/gi, '<\\/$1'); }
  function attr(tag, name) {
    var m = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
    return m ? (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]) : null;
  }

  /* files: [{ name: 'folder/game.js', text: '...' } or { name: 'cat.png', dataUrl: 'data:image/png;base64,...' }]
   * opts: { helper: text of sols-lab.js, main: name of the page (optional), maxChars: stop when more than this is joined (optional) }
   * -> { html, main, missing: [...], outside: [...], used: [...] } or throws Error with a plain message. */
  function bundle(files, opts) {
    opts = opts || {};
    var list = (Array.isArray(files) ? files : []).filter(function (f) { return f && typeof f.name === 'string'; });
    var pages = list.filter(function (f) { return /\.html?$/i.test(f.name) && typeof f.text === 'string'; });
    if (!pages.length) throw new Error('Choose your tool\'s .html page (and its other files).');
    var main = null;
    if (opts.main) main = pages.filter(function (f) { return norm(f.name) === norm(opts.main); })[0] || null;
    if (!main) main = pages.filter(function (f) { return base(f.name).toLowerCase() === 'index.html'; })[0] || null;
    if (!main && pages.length === 1) main = pages[0];
    if (!main) throw new Error('There is more than one .html page. Name the main one index.html, or upload one page.');
    // Paths are looked up from the main page's folder; a unique file name also matches (files from different folders).
    var dir = norm(main.name).indexOf('/') >= 0 ? norm(main.name).slice(0, norm(main.name).lastIndexOf('/') + 1) : '';
    var byPath = {}, byBase = {}, baseCount = {};
    list.forEach(function (f) {
      var n = norm(f.name);
      byPath[n] = f;
      if (dir && n.indexOf(dir) === 0) byPath[n.slice(dir.length)] = f;
      var b = base(n).toLowerCase();
      baseCount[b] = (baseCount[b] || 0) + 1; byBase[b] = f;
    });
    var missing = {}, outside = {}, used = {}, joined = 0;
    // The same picture may be used many times: with a limit, stop before the page grows out of hand.
    function add(text) {
      joined += text.length;
      if (opts.maxChars && joined > opts.maxChars) throw new Error('This tool is too big when its files are joined into one page. Use smaller pictures and sounds.');
      return text;
    }
    function find(ref) {
      if (!ref || isInline(ref)) return null;
      if (isOutside(ref)) { outside[String(ref).trim()] = true; return null; }
      var n = norm(ref).replace(/^(\.\.\/)+/, '');
      var f = byPath[n] || (baseCount[base(n).toLowerCase()] === 1 ? byBase[base(n).toLowerCase()] : null);
      if (f) used[norm(f.name)] = true;
      return f;
    }
    function asData(f) {
      if (f.dataUrl) return add(f.dataUrl);
      var type = /\.css$/i.test(f.name) ? 'text/css' : /\.json$/i.test(f.name) ? 'application/json' : 'text/plain';
      return add('data:' + type + ';charset=utf-8,' + encodeURIComponent(f.text));
    }
    function textOf(f) { return typeof f.text === 'string' ? f.text : null; }
    // A picture/sound/file named in quotes inside a script or page: swap in the file itself.
    function swapQuoted(text) {
      return text.replace(/(["'`])([^"'`\s<>]{1,200}\.(png|jpe?g|gif|webp|svg|mp3|wav|ogg|m4a|mp4|webm|woff2?|ttf|otf|json))\1/gi, function (all, q, ref) {
        if (isOutside(ref) || isInline(ref)) return all;
        var f = find(ref);
        return f ? q + asData(f) + q : all;
      });
    }
    function cssUrls(css) {
      return String(css).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, function (all, q, ref) {
        if (isInline(ref)) return all;
        var f = find(ref);
        if (!f) { if (!isOutside(ref)) missing[norm(ref)] = true; return all; }
        return 'url("' + asData(f) + '")';
      });
    }
    var html = main.text;
    // <script src=...></script>
    html = html.replace(/<script\b([^>]*)\bsrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)([^>]*)>\s*<\/script\s*>/gi, function (all, before, rawSrc, after) {
      var src = rawSrc.replace(/^["']|["']$/g, '');
      var keepType = /\btype\s*=\s*["']?module/i.test(before + after) ? ' type="module"' : '';
      if (base(src).toLowerCase() === HELPER && !find(src)) {
        if (typeof opts.helper !== 'string') { missing[HELPER] = true; return all; }
        return '<script data-sols-lab="1">' + safeScript(opts.helper) + '\n</script>';
      }
      var f = find(src);
      if (!f || textOf(f) === null) { if (!isOutside(src)) missing[norm(src)] = true; return all; }
      return '<script' + keepType + '>' + safeScript(swapQuoted(add(f.text))) + '\n</script>';
    });
    // <link rel="stylesheet" href=...>
    html = html.replace(/<link\b[^>]*>/gi, function (tag) {
      var rel = String(attr(tag, 'rel') || '').toLowerCase(), href = attr(tag, 'href');
      if (!href) return tag;
      if (rel.indexOf('stylesheet') >= 0) {
        var f = find(href);
        if (!f || textOf(f) === null) { if (!isOutside(href)) missing[norm(href)] = true; return tag; }
        return '<style>' + safeStyle(cssUrls(add(f.text))) + '\n</style>';
      }
      if (rel.indexOf('icon') >= 0) { var ic = find(href); return ic ? tag.replace(href, asData(ic)) : tag; }
      return tag;
    });
    // <style> blocks and style="" attributes: url(...)
    html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, function (all, a, css, c) { return a + cssUrls(css) + c; });
    // src= / poster= on pictures, sounds and video
    html = html.replace(/<(img|audio|video|source|input|track|image)\b[^>]*>/gi, function (tag) {
      return tag.replace(/(\s(?:src|poster|href|xlink:href)\s*=\s*)("([^"]*)"|'([^']*)')/gi, function (all, pre, quoted, d, s) {
        var ref = d != null ? d : s;
        if (!ref || isInline(ref)) return all;
        var f = find(ref);
        if (!f) { if (!isOutside(ref)) missing[norm(ref)] = true; return all; }
        return pre + '"' + asData(f) + '"';
      });
    });
    // Inline scripts: file names in quotes (e.g. new Audio("ding.mp3")).
    html = html.replace(/(<script\b(?![^>]*data-sols-lab)[^>]*>)([\s\S]*?)(<\/script>)/gi, function (all, a, js, c) { return a + swapQuoted(js) + c; });
    // Outside scripts / styles that will not load in the locked box.
    var outsideRe = /<(script|link|img|iframe|audio|video|source)\b[^>]*\b(src|href)\s*=\s*["']?((https?:)?\/\/[^"'\s>]+)/gi, m;
    while ((m = outsideRe.exec(html))) outside[m[3]] = true;
    return { html: html, main: norm(main.name), missing: Object.keys(missing), outside: Object.keys(outside), used: Object.keys(used) };
  }

  function isTextName(name) { return TEXT.test(String(name || '')); }
  return { bundle: bundle, isTextName: isTextName, norm: norm };
});
