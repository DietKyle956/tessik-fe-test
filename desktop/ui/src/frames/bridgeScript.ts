export const FRAME_BRIDGE_PROTOCOL_VERSION = "1.0.0";

export const FRAME_BRIDGE_SCRIPT = `(function () {
  "use strict";
  var PROTOCOL_VERSION = "1.0.0";
  var documentId = resolveDocumentId();
  var activated = false;

  function resolveDocumentId() {
    var meta = document.querySelector('meta[name="tessik-document-id"]');
    if (meta) {
      var content = meta.getAttribute("content");
      if (typeof content === "string" && content.length > 0) return content;
    }
    var root = document.documentElement;
    if (root) {
      var attr = root.getAttribute("data-tessik-document-id");
      if (typeof attr === "string" && attr.length > 0) return attr;
      if (root.dataset && typeof root.dataset.tessikDocumentId === "string" && root.dataset.tessikDocumentId.length > 0) {
        return root.dataset.tessikDocumentId;
      }
    }
    return null;
  }

  function postToParent(type, content) {
    if (!window.parent) return;
    window.parent.postMessage({ type: type, content: content }, "*");
  }

  function pauseSvgAnimations() {
    var svgs = document.querySelectorAll("svg");
    for (var i = 0; i < svgs.length; i += 1) {
      var svg = svgs[i];
      if (typeof svg.pauseAnimations === "function") svg.pauseAnimations();
    }
  }

  function activate() {
    if (activated) return;
    activated = true;
    var heldStyles = document.querySelectorAll('style[data-tessik-held-style="true"]');
    for (var s = 0; s < heldStyles.length; s += 1) {
      var style = heldStyles[s];
      if (style.parentNode) style.parentNode.removeChild(style);
    }
    var svgs = document.querySelectorAll("svg");
    for (var i = 0; i < svgs.length; i += 1) {
      var svg = svgs[i];
      if (typeof svg.unpauseAnimations === "function") svg.unpauseAnimations();
    }
    var scripts = document.querySelectorAll('script[data-tessik-held="true"]:not([data-tessik-bridge])');
    for (var j = 0; j < scripts.length; j += 1) {
      var oldScript = scripts[j];
      if (!oldScript.parentNode) continue;
      var newScript = document.createElement("script");
      var attrs = oldScript.attributes;
      for (var k = 0; k < attrs.length; k += 1) {
        var attr = attrs[k];
        var name = attr.name;
        if (name === "data-tessik-held" || name === "data-tessik-original-type" || name === "type") continue;
        newScript.setAttribute(name, attr.value);
      }
      var originalType = oldScript.getAttribute("data-tessik-original-type") || "";
      if (originalType !== "") newScript.setAttribute("type", originalType);
      newScript.textContent = oldScript.textContent;
      oldScript.parentNode.replaceChild(newScript, oldScript);
    }
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (typeof data.type !== "string") return;
    var content = data.content;
    if (!content || typeof content !== "object") return;
    if (documentId === null || content.documentId !== documentId) return;
    if (data.type === "init") {
      if (content.held === false) activate();
      return;
    }
    if (data.type === "activate") {
      activate();
      return;
    }
    if (data.type === "ping") {
      postToParent("pong", { documentId: documentId });
      return;
    }
  });

  if (!activated) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        if (!activated) pauseSvgAnimations();
      });
    } else {
      pauseSvgAnimations();
    }
  }

  if (documentId !== null) {
    postToParent("ready", { documentId: documentId, protocolVersion: PROTOCOL_VERSION });
  }
})();`;

export const FRAME_BRIDGE_SHA256 = "8d5835a00ab91efc0a358b367a0727c26450a7768c768fe64029a5b3f502eb22";
