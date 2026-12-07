/* Screenshot for the "Report a bug" button (report-bug.js). Downloaded only when the button is tapped.
 *
 * No library and no screen-sharing prompt: the visible part of the page is rebuilt as a picture inside the browser
 * (each visible element with its drawn style, written into an SVG "foreignObject", then drawn on a canvas and saved
 * as a small JPEG). Nothing leaves the browser except that final small picture, sent with the report.
 *
 * Never captured: password fields, any field named like a password or passcode (they are drawn empty), anything marked
 * data-private (drawn as a grey box), key presses. Pictures from other websites are left out (they would block the
 * capture). It is best effort: a page that cannot be drawn simply sends the report without a picture.
 * Budget: at most 3500 elements and about 1.5 seconds of work, so it cannot freeze a slow computer.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.B3ReportBugShot = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var PROPS = ['display', 'position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-radius', 'box-sizing', 'box-shadow',
    'color', 'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'opacity', 'visibility', 'overflow-x', 'overflow-y',
    'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-decoration-line', 'text-transform', 'text-indent', 'text-overflow', 'white-space', 'word-break', 'overflow-wrap', 'vertical-align', 'direction',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-items', 'align-self', 'align-content', 'justify-content', 'order', 'gap', 'row-gap', 'column-gap',
    'grid-template-columns', 'grid-template-rows', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end',
    'float', 'clear', 'z-index', 'transform', 'transform-origin', 'list-style-type', 'list-style-position', 'table-layout', 'border-collapse', 'border-spacing'];
  var SKIP = /^(script|style|noscript|link|meta|template|head|title|iframe|object|embed|audio|source|track|datalist|map|area)$/i;
  var VOID = /^(br|hr|wbr|col)$/i;
  var SENSITIVE = /pass|passcode|\bpin\b|secret|token|otp|one-time|\bcode\b/i;

  function esc(text) { return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, ''); }

  function sensitiveField(el) {
    var tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return false;
    if (String(el.type || '').toLowerCase() === 'password' || el.hasAttribute('data-private')) return true;
    return SENSITIVE.test([el.getAttribute('name'), el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('autocomplete')].join(' '));
  }

  function styleOf(el, cs, rect, bodyRect) {
    var out = [];
    for (var i = 0; i < PROPS.length; i++) {
      var v = cs.getPropertyValue(PROPS[i]);
      if (!v || v === 'normal' && PROPS[i] !== 'font-style') continue;
      if (PROPS[i] === 'background-image' && v !== 'none' && !/gradient\(/.test(v) && v.indexOf('url("data:') !== 0) v = 'none'; // other websites' pictures cannot load here
      out.push(PROPS[i] + ':' + v.replace(/"/g, "'") + ';');
    }
    if (cs.position === 'fixed') { // a fixed bar sits where it is drawn now
      out.push('position:absolute;left:' + (rect.left - bodyRect.left) + 'px;top:' + (rect.top - bodyRect.top) + 'px;right:auto;bottom:auto;');
    } else if (cs.position === 'sticky') out.push('position:relative;');
    return out.join('');
  }

  // A small picture of a canvas, video frame or same-origin image (null when the browser will not allow it).
  function bitmap(source, w, h) {
    try {
      var sw = source.naturalWidth || source.videoWidth || source.width, sh = source.naturalHeight || source.videoHeight || source.height;
      if (!sw || !sh) return null;
      var k = Math.min(1, 700 / Math.max(sw, sh)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.6);
    } catch (e) { return null; }
  }

  function build(ignoreSelector) {
    var vw = window.innerWidth, vh = window.innerHeight, count = 0, t0 = Date.now(), images = 0;
    var body = document.body, bodyRect = body.getBoundingClientRect();
    function inView(r) { return !(r.bottom < -4 || r.top > vh + 4 || r.right < -4 || r.left > vw + 4); }

    function svgClone(svg) {
      var clone = svg.cloneNode(true), a = [svg].concat([].slice.call(svg.querySelectorAll('*'))), b = [clone].concat([].slice.call(clone.querySelectorAll('*')));
      for (var i = 0; i < a.length && i < 400; i++) {
        var cs = getComputedStyle(a[i]), st = '';
        ['fill', 'stroke', 'stroke-width', 'opacity', 'color', 'font-size', 'font-family', 'font-weight'].forEach(function (p) { st += p + ':' + cs.getPropertyValue(p).replace(/"/g, "'") + ';'; });
        b[i].setAttribute('style', st);
      }
      var r = svg.getBoundingClientRect();
      clone.setAttribute('width', r.width); clone.setAttribute('height', r.height);
      if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      return new XMLSerializer().serializeToString(clone);
    }

    function walk(node, isRoot) {
      if (node.nodeType === 3) return esc(node.nodeValue);
      if (node.nodeType !== 1 || count > 3500 || Date.now() - t0 > 1500) return '';
      var tag = node.tagName.toLowerCase();
      if (SKIP.test(tag) || (ignoreSelector && node.matches(ignoreSelector))) return '';
      var cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' && !node.firstElementChild) return '';
      var rect = node.getBoundingClientRect();
      if (!isRoot && tag !== 'html' && !inView(rect) && cs.position !== 'fixed') return '';
      count += 1;
      var st = styleOf(node, cs, rect, bodyRect);
      if (node.hasAttribute('data-private')) return '<div style="' + esc(st) + 'background:#cbd5e1;"></div>';
      if (tag === 'svg') return '<div style="' + esc(st) + '">' + svgClone(node) + '</div>';
      if (tag === 'canvas' || tag === 'video') {
        var data = bitmap(node);
        return data ? '<img src="' + esc(data) + '" style="' + esc(st) + '"/>' : '<div style="' + esc(st) + 'background:#e2e8f0;"></div>';
      }
      if (tag === 'img') {
        var shown = null;
        if (images < 14 && node.complete && node.naturalWidth) { images += 1; shown = bitmap(node); }
        return shown ? '<img src="' + esc(shown) + '" style="' + esc(st) + '"/>' : '<div style="' + esc(st) + 'background:#e2e8f0;"></div>';
      }
      if (tag === 'input') {
        var type = String(node.type || 'text').toLowerCase(), sens = sensitiveField(node);
        if (type === 'hidden') return '';
        var attrs = 'type="' + esc(/^(checkbox|radio|range|color|file|button|submit)$/.test(type) ? type : 'text') + '"';
        if (!sens && !/^(file|password)$/.test(type)) attrs += ' value="' + esc(node.value || '') + '"';
        if (node.checked) attrs += ' checked="checked"';
        return '<input ' + attrs + ' placeholder="' + esc(sens ? '' : node.placeholder || '') + '" readonly="readonly" style="' + esc(st) + '"/>';
      }
      if (tag === 'textarea') return '<div style="' + esc(st) + 'white-space:pre-wrap;">' + (sensitiveField(node) ? '' : esc(node.value || node.placeholder || '')) + '</div>';
      if (tag === 'select') { var o = node.options && node.options[node.selectedIndex]; return '<div style="' + esc(st) + '">' + (sensitiveField(node) ? '' : esc(o ? o.text : '')) + '</div>'; }
      var htmlTag = isRoot ? 'div' : (tag === 'html' ? 'div' : (/^[a-z][a-z0-9-]*$/.test(tag) && tag.indexOf('-') < 0 ? tag : 'div'));
      if (isRoot || tag === 'body') htmlTag = 'div';
      if (VOID.test(tag)) return '<' + htmlTag + ' style="' + esc(st) + '"/>';
      var inner = '';
      for (var c = node.firstChild; c; c = c.nextSibling) inner += walk(c, false);
      if (tag === 'a' || tag === 'button' || tag === 'label') htmlTag = tag === 'a' ? 'span' : tag;
      return '<' + htmlTag + ' style="' + esc(st) + '">' + inner + '</' + htmlTag + '>';
    }

    var bg = getComputedStyle(body).backgroundColor, htmlBg = getComputedStyle(document.documentElement).backgroundColor;
    var paper = (bg && bg !== 'rgba(0, 0, 0, 0)') ? bg : ((htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)') ? htmlBg : '#ffffff');
    var bodyHtml = walk(body, true);
    // The body is drawn where it is now (scrolled or not), inside a window-sized frame.
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + vw + '" height="' + vh + '" viewBox="0 0 ' + vw + ' ' + vh + '"><foreignObject x="0" y="0" width="' + vw + '" height="' + vh + '">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:' + vw + 'px;height:' + vh + 'px;overflow:hidden;background:' + esc(paper) + ';">' +
      '<div style="position:absolute;left:' + bodyRect.left + 'px;top:' + bodyRect.top + 'px;width:' + bodyRect.width + 'px;margin:0;">' + bodyHtml + '</div></div></foreignObject></svg>';
  }

  // Resolves a data:image/jpeg URL, at most ~400 000 characters. Rejects when the page cannot be drawn.
  function capture(options) {
    var ignore = options && options.ignore;
    return new Promise(function (resolve, reject) {
      var svg;
      try { svg = build(ignore); } catch (e) { return reject(e); }
      var img = new Image(), timer = setTimeout(function () { reject(new Error('timeout')); }, 6000);
      img.onload = function () {
        clearTimeout(timer);
        try {
          var vw = window.innerWidth, vh = window.innerHeight;
          for (var attempt = 0; attempt < 4; attempt++) {
            var k = Math.min(1, [900, 760, 620, 480][attempt] / vw), c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(vw * k)); c.height = Math.max(1, Math.round(vh * k));
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            var out = c.toDataURL('image/jpeg', [0.62, 0.5, 0.42, 0.35][attempt]);
            if (out.length <= 400000) return resolve(out);
          }
          reject(new Error('too big'));
        } catch (e) { reject(e); }
      };
      img.onerror = function () { clearTimeout(timer); reject(new Error('draw')); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  return { capture: capture, _build: build, _sensitive: SENSITIVE };
});
