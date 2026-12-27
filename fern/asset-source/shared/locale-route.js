// Fern accepts explicit English and encoded, case-insensitive language codes.
// Only decode a candidate segment. Unrecognized values are part of the page URL.
function createLocaleMatcher(locales, fallbackLabels) {
  var routes = new Map();
  function register(code) {
    var key = (code || "en").toLowerCase();
    if (!routes.has(key)) routes.set(key, key === "en" ? "" : code);
  }
  if (locales && locales.length) {
    locales.forEach(function (locale) { register(locale.code); });
  } else {
    Object.keys(fallbackLabels || {}).forEach(register);
  }

  return function matchLocale(segment) {
    if (segment.includes("%")) {
      try { segment = decodeURIComponent(segment); }
      catch (error) { return; }
    }
    return routes.get(segment.toLowerCase());
  };
}
