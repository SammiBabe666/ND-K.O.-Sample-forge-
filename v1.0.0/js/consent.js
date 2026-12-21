/* Nola Drift · privacy choices (Google Consent Mode v2)
 *
 * One file, the same on noladrift.com, daily.noladrift.com and fx.noladrift.com.
 * Keep the copies identical: each repository's checks compare against this version.
 *   consent.js v1
 *
 * How it works
 *  - An inline snippet in <head>, BEFORE the Google Tag Manager snippet, sets the default
 *    consent: denied for visitors in the EU/EEA, the UK and Switzerland (Google decides the
 *    region), granted elsewhere, as before. It also re-applies a choice already made.
 *  - This file shows the banner to visitors whose browser uses a European time zone and who
 *    haven't chosen yet, and to anyone who presses a "privacy choices" link.
 *  - The choice is saved in one cookie for noladrift.com and all its subdomains, so choosing
 *    once covers every Nola Drift site. It is sent to Google as a consent update and pushed to
 *    the dataLayer as the event "nd_consent_update" for GTM triggers.
 *  - Declining also removes Google Analytics cookies already set.
 *  - Any element with data-consent-open opens the banner. If a page has none, a
 *    "privacy choices" link is added to its last <footer>.
 */
(function () {
  'use strict';
  var COOKIE = 'nd_consent';
  var YEAR = 60 * 60 * 24 * 365;
  var host = location.hostname;
  var domain = /(^|\.)noladrift\.com$/.test(host) ? '; Domain=.noladrift.com' : '';
  var secure = location.protocol === 'https:' ? '; Secure' : '';
  var script = document.currentScript;
  var theme = (script && script.getAttribute('data-theme')) || 'dark';
  // 'auto': match the page as it is actually showing (light or dark background)
  function pageIsDark() {
    var els = [document.body, document.documentElement];
    for (var i = 0; i < els.length; i++) {
      var c = els[i] && getComputedStyle(els[i]).backgroundColor;
      var m = c && c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (m && (m[4] === undefined || +m[4] > 0)) return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) < 128;
    }
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  function read() {
    var m = document.cookie.match(/(?:^|;\s*)nd_consent=(granted|denied)/);
    return m ? m[1] : null;
  }
  function europeanTimeZone() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      return /^Europe\//.test(tz) || /^(Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Asia\/(Nicosia|Famagusta)|Arctic\/Longyearbyen)$/.test(tz);
    } catch (e) { return false; }
  }
  function clearAnalyticsCookies() {
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (/^(_ga|_gid|_gat)/.test(name)) {
        ['', '; Domain=.noladrift.com', '; Domain=' + host].forEach(function (d) {
          document.cookie = name + '=; Max-Age=0; Path=/' + d;
        });
      }
    });
  }
  function choose(value) {
    document.cookie = COOKIE + '=' + value + '; Max-Age=' + YEAR + '; Path=/; SameSite=Lax' + domain + secure;
    gtag('consent', 'update', { analytics_storage: value, ad_storage: value, ad_user_data: value, ad_personalization: value });
    window.dataLayer.push({ event: 'nd_consent_update', nd_consent: value });
    if (value === 'denied') clearAnalyticsCookies();
    close();
    announce(value === 'granted' ? 'Thank you. Visits will be counted.' : 'Understood. Visits will not be counted.');
  }

  // ── the banner ──
  var box = null, live = null, lastFocus = null;
  var CSS = '' +
    '.ndc{position:fixed;z-index:2147483000;left:1rem;right:1rem;bottom:1rem;max-width:34rem;margin:0 auto;box-sizing:border-box;padding:1.1rem 1.2rem 1rem;border-radius:4px;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.45)}' +
    '.ndc[data-theme=dark]{background:#16141b;color:#cfccd8;border:1px solid rgba(207,204,216,.26)}' +
    '.ndc[data-theme=light]{background:#fff;color:#111;border:2px solid #111}' +
    '.ndc.ndc h2{margin:0 0 .35rem;padding:0;border:0;background:none;color:inherit;opacity:1;font:600 .78rem/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.12em;text-transform:uppercase}' +
    '.ndc.ndc p{margin:0 0 .9rem;padding:0;max-width:none;color:inherit;opacity:1;font:inherit}' +
    '.ndc-row{display:flex;flex-wrap:wrap;gap:.6rem}' +
    '.ndc button{flex:1 1 9rem;min-height:2.75rem;padding:.5rem 1rem;border-radius:2px;font:600 .8rem/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}' +
    '.ndc[data-theme=dark] button{background:transparent;color:#fff;border:1px solid #cfccd8}' +
    '.ndc[data-theme=dark] button:hover{background:#cfccd8;color:#09080c}' +
    '.ndc[data-theme=light] button{background:#fff;color:#111;border:2px solid #111}' +
    '.ndc[data-theme=light] button:hover{background:#111;color:#fff}' +
    '.ndc button:focus-visible{outline:2px solid #8fd3dc;outline-offset:2px}' +
    '.ndc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '@media print{.ndc{display:none}}';

  function build() {
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    box = document.createElement('section');
    box.className = 'ndc';
    box.setAttribute('data-theme', theme === 'auto' ? (pageIsDark() ? 'dark' : 'light') : theme);
    box.setAttribute('aria-labelledby', 'ndc-title');
    box.setAttribute('tabindex', '-1');
    box.hidden = true;
    box.innerHTML =
      '<h2 id="ndc-title">Privacy choices</h2>' +
      '<p>May Nola Drift count your visits with Google Analytics? It uses cookies to see which pages are read, nothing more, and only if you agree. You can change this any time from the privacy choices link at the bottom of the page.</p>' +
      '<div class="ndc-row"><button type="button" data-ndc="granted">Accept</button><button type="button" data-ndc="denied">Decline</button></div>';
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ndc]');
      if (b) choose(b.getAttribute('data-ndc'));
    });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && read()) close(); });
    live = document.createElement('p');
    live.className = 'ndc-sr';
    live.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
    document.body.appendChild(live);
  }
  function open(focus) {
    if (!box) build();
    lastFocus = document.activeElement;
    box.hidden = false;
    if (focus) box.focus();
  }
  function close() {
    if (!box) return;
    var hadFocus = box.contains(document.activeElement);
    box.hidden = true;
    if (hadFocus && lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function announce(msg) { if (live) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 50); } }

  function addFooterLink() {
    if (document.querySelector('[data-consent-open]')) return;
    var footers = document.querySelectorAll('footer');
    var f = footers[footers.length - 1];
    if (!f) return;
    var p = document.createElement('p');
    p.className = 'ndc-footer';
    p.style.cssText = 'margin:.6rem 0 0;font-size:.8em;opacity:.85';
    p.innerHTML = '<a href="#" data-consent-open>privacy choices</a>';
    f.appendChild(p);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-consent-open]');
    if (t) { e.preventDefault(); open(true); }
  });

  function start() {
    addFooterLink();
    if (!read() && europeanTimeZone()) open(false);
  }
  window.ndConsent = { open: function () { open(true); }, get: read };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
