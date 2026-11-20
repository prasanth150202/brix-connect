/*
 * Brix Connect website chat widget.
 *   <script src="https://YOUR-DOMAIN/webchat.js" data-key="wc_..." async></script>
 * Optional: data-color="#1e3a8a" for the launcher button.
 */
(function () {
  var script = document.currentScript;
  if (!script || window.__brixWebchat) return;
  window.__brixWebchat = true;

  var key = script.getAttribute("data-key");
  if (!key) return console.warn("[webchat] missing data-key");
  var origin = new URL(script.src).origin;
  var color = /^#[0-9a-f]{3,6}$/i.test(script.getAttribute("data-color") || "") ? script.getAttribute("data-color") : "#1e3a8a";

  var frame = document.createElement("iframe");
  frame.src = origin + "/webchat/" + encodeURIComponent(key);
  frame.title = "Chat";
  frame.allow = "clipboard-write";
  frame.style.cssText =
    "position:fixed;bottom:88px;right:20px;width:370px;height:560px;max-width:calc(100vw - 40px);max-height:calc(100vh - 110px);" +
    "border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.18);z-index:2147483000;display:none;background:#fff";

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Open chat");
  button.style.cssText =
    "position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;" +
    "box-shadow:0 6px 20px rgba(0,0,0,.2);z-index:2147483001;display:grid;place-items:center;background:" + color;
  var chatIcon =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var closeIcon =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  button.innerHTML = chatIcon;

  var open = false;
  button.addEventListener("click", function () {
    open = !open;
    frame.style.display = open ? "block" : "none";
    button.innerHTML = open ? closeIcon : chatIcon;
    button.setAttribute("aria-label", open ? "Close chat" : "Open chat");
  });

  function mount() {
    document.body.appendChild(frame);
    document.body.appendChild(button);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
