function firstPathSegment(pathname) {
  var start = 0;
  while (pathname[start] === "/") start++;
  var end = pathname.indexOf("/", start);
  return end < 0 ? pathname.slice(start) : pathname.slice(start, end);
}

function readTheme(root) {
  if (root.classList.contains("dark")) return "dark";
  if (root.classList.contains("light")) return "light";
  return root.dataset.theme === "dark" ? "dark" : "light";
}

function setAttributeIfChanged(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function setTextIfChanged(element, text) {
  if (element && element.textContent !== text) element.textContent = text;
}

function containsMatchingElement(nodes, selector) {
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index];
    if (node.nodeType !== 1) continue;
    if (node.matches(selector) || (node.firstElementChild && node.querySelector(selector))) return true;
  }
  return false;
}

// Other assets keep their own locale policy (for example, widget aliases).
window.__sixmmDocsHost = { firstPathSegment, readTheme, setAttributeIfChanged, setTextIfChanged, containsMatchingElement };
