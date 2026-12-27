/* Google Analytics 4 (gtag.js is loaded by the <script async> tag in each page's <head>).
   Primary ID = the measurementId of the Firebase project. The previous property is kept so no history is lost
   (delete it from IDS if you no longer want it). Nothing is sent from localhost. */
(function () {
  var IDS = ['G-HB80RDNDKQ', 'G-ZNNDTM33RB'];
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  window.track = function (name, params) { try { gtag('event', name, params || {}); } catch (e) {} };   // track('download_pdf', {...})
  // Owner opt-out, remembered per browser: open the site once with ?analytics=off (undo with ?analytics=on).
  try {
    var choice = /[?&]analytics=(off|on)(&|$)/.exec(location.search);
    if (choice) {
      if (choice[1] === 'off') localStorage.setItem('sl_no_analytics', '1'); else localStorage.removeItem('sl_no_analytics');
      alert('Analytics is now ' + choice[1].toUpperCase() + ' on this browser.');
    }
    if (localStorage.getItem('sl_no_analytics') === '1') {
      IDS.forEach(function (id) { window['ga-disable-' + id] = true; });   // Google's official off switch
      return;
    }
  } catch (e) {}
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  gtag('js', new Date());
  IDS.forEach(function (id) { gtag('config', id); });
})();
