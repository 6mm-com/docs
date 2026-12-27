// Fern places the toolbar beside the pre. Use its native :focus-within state
// after a touch click, never before hit testing or during text selection.
function enableCodeTaps() {
  var tap;
  function dismiss() {
    var active = document.activeElement;
    if (active && active.matches(".fern-code-block button.fern-copy-button")) active.blur();
  }
  function release() {
    document.removeEventListener("scroll", dismiss, true);
  }
  document.addEventListener("pointerdown", function (event) {
    tap = null;
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    var pre = event.target.closest(".fern-code-block pre");
    if (!pre || event.target.closest("a, button, input, [contenteditable]")) return;
    if (!window.getSelection().isCollapsed || pre.parentElement.querySelector("button:focus")) return;
    tap = { time: event.timeStamp, x: event.clientX, y: event.clientY };
  }, true);
  document.addEventListener("pointercancel", function () { tap = null; }, true);
  document.addEventListener("click", function (event) {
    var start = tap;
    tap = null;
    if (!start || !event.detail || event.defaultPrevented || event.timeStamp - start.time > 500 ||
        Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10 ||
        !window.getSelection().isCollapsed) return;
    var pre = event.target.closest(".fern-code-block pre");
    var button = pre && pre.closest(".fern-code-block").querySelector("button.fern-copy-button");
    if (!button) return;
    button.focus({ preventScroll: true });
    if (document.activeElement === button) {
      button.addEventListener("blur", release, { once: true });
      document.addEventListener("scroll", dismiss, { capture: true, once: true });
    }
  });
}
enableCodeTaps();
