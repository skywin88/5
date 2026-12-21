(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__RP_GUARD_LOADED__) return;
  window.__RP_GUARD_LOADED__ = true;

  var ADMIN_PREFIX = "/mralex/no1/superadmin";
  var BLOCKED_PATH = "/blocked";
  var VEIL_ID = "rp-sec-veil";
  var CLIENT_COOLDOWN_MS = 5000;
  var HEARTBEAT_MS = 18000;
  var DETECT_INTERVAL_MS = 2500;
  var VISIBILITY_GRACE_MS = 6000;
  var WATCH_PREFIXES = ["/xem", "/truyen-hinh"];
  var IMMUNE_PREFIXES = ["/login", "/ho-so", "/da-luu", "/dang-xem", "/tim-kiem", "/thong-bao"];
  var pendingDebuggerVerify = null;

  function noop() {}

  function readCfg() {
    var raw = window.__RP_GUARD_CFG__ || {};
    return {
      enabled: raw.enabled !== false,
      pingUrl: typeof raw.pingUrl === "string" && raw.pingUrl ? raw.pingUrl : "/api/telemetry/ping",
      blockedPath: typeof raw.blockedPath === "string" && raw.blockedPath ? raw.blockedPath : BLOCKED_PATH,
      alertGif: typeof raw.alertGif === "string" && raw.alertGif ? raw.alertGif : "/assets/alert.gif",
      muteConsole: raw.muteConsole !== false,
    };
  }

  function isImmunePath(pathname) {
    if (!pathname) return false;
    if (
      pathname === ADMIN_PREFIX ||
      pathname.indexOf(ADMIN_PREFIX + "/") === 0 ||
      pathname === BLOCKED_PATH ||
      pathname.indexOf(BLOCKED_PATH + "/") === 0
    ) {
      return true;
    }
    for (var i = 0; i < IMMUNE_PREFIXES.length; i++) {
      var prefix = IMMUNE_PREFIXES[i];
      if (pathname === prefix || pathname.indexOf(prefix + "/") === 0) {
        return true;
      }
    }
    return false;
  }

  function isWatchPage(pathname) {
    if (!pathname) return false;
    for (var i = 0; i < WATCH_PREFIXES.length; i++) {
      if (pathname.indexOf(WATCH_PREFIXES[i]) === 0) return true;
    }
    return false;
  }

  var cfg = readCfg();
  var active = Boolean(cfg.enabled) && !isImmunePath(window.location.pathname);

  var origMethods = {};
  var consoleMuted = false;

  function applyConsoleMute(shouldMute) {
    if (typeof console === "undefined") return;
    var keys = ["log", "info", "warn", "error", "debug", "table", "trace", "dir"];
    if (shouldMute && !consoleMuted) {
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        origMethods[k] = console[k];
        try {
          console[k] = noop;
        } catch (e) {}
      }
      consoleMuted = true;
    } else if (!shouldMute && consoleMuted) {
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        if (origMethods[key]) {
          try {
            console[key] = origMethods[key];
          } catch (e) {}
        }
      }
      consoleMuted = false;
    }
  }

  function isActive() {
    cfg = readCfg();
    return active && cfg.enabled !== false && !isImmunePath(window.location.pathname);
  }

  function getElementTarget(node) {
    if (!node) return null;
    if (node.nodeType === 1) return node;
    return node.parentElement || null;
  }

  function isEditable(node) {
    var el = getElementTarget(node);
    if (!el) return false;
    if (el.isContentEditable) return true;
    var tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.closest) {
      return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
    }
    return false;
  }

  function isSliderOrEditable(node) {
    if (isEditable(node)) return true;
    var el = getElementTarget(node);
    if (!el || !el.closest) return false;
    return Boolean(el.closest('[role="slider"]'));
  }

  // ------------------------- Chan su kien chuot phai, sao chep va phim tat DevTools
  function onContextMenu(e) {
    if (!isActive() || isEditable(e.target)) return;
    e.preventDefault();
  }

  function onSelectDragCopy(e) {
    if (!isActive() || isSliderOrEditable(e.target)) return;
    e.preventDefault();
  }

  function isBlockedShortcut(e) {
    var key = typeof e.key === "string" ? e.key.toUpperCase() : "";
    var code = typeof e.code === "string" ? e.code : "";
    if (key === "F12" || e.keyCode === 123) return true;

    // Khong bao gio chan phim dieu huong TV / player / modal.
    if (
      key === "ARROWUP" ||
      key === "ARROWDOWN" ||
      key === "ARROWLEFT" ||
      key === "ARROWRIGHT" ||
      key === "ENTER" ||
      key === "ESCAPE" ||
      key === " " ||
      key === "SPACEBAR"
    ) {
      return false;
    }

    if (e.ctrlKey && e.shiftKey && !e.altKey) {
      return key === "I" || key === "J" || key === "C" || key === "K" ||
        code === "KeyI" || code === "KeyJ" || code === "KeyC" || code === "KeyK";
    }
    if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      return key === "U" || key === "S" || key === "P" ||
        code === "KeyU" || code === "KeyS" || code === "KeyP";
    }
    if (e.metaKey && e.altKey) {
      return key === "I" || key === "J" || key === "C" || key === "U" ||
        code === "KeyI" || code === "KeyJ" || code === "KeyC" || code === "KeyU";
    }
    if (e.metaKey && !e.shiftKey && !e.altKey) {
      return key === "S" || key === "U" || key === "P" ||
        code === "KeyS" || code === "KeyU" || code === "KeyP";
    }
    return false;
  }

  function onKeyDown(e) {
    if (!isActive()) return;
    if (isBlockedShortcut(e)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }
  }

  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("selectstart", onSelectDragCopy, true);
  document.addEventListener("dragstart", onSelectDragCopy, true);
  document.addEventListener("copy", onSelectDragCopy, true);

  // ------------------------- Trang thai man chan & chong xoa DOM
  var veilEl = null;
  var badgeEl = null;
  var line1El = null;
  var line2El = null;
  var veilActive = false;
  var isNavigating = false;
  var observer = null;
  var lastStrikePingAt = 0;
  var lastKnown = { strikes: 0, maxStrikes: 5, remaining: 5, banned: false, expiresAt: null };
  var lastVisibilityAt = Date.now();
  var visibilityEpoch = 0;
  var blockedHbCount = 0;

  document.addEventListener("visibilitychange", function () {
    lastVisibilityAt = Date.now();
    visibilityEpoch++;
    if (pendingDebuggerVerify !== null) {
      window.clearTimeout(pendingDebuggerVerify);
      pendingDebuggerVerify = null;
    }
    if (document.visibilityState === "visible") {
      blockedHbCount = 0;
    }
  });

  function killMediaStreams() {
    try {
      var list = document.querySelectorAll("video, audio");
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        try {
          el.pause();
          if ("srcObject" in el) el.srcObject = null;
          el.removeAttribute("src");
          el.load();
        } catch (err) {}
      }
    } catch (e) {}
  }

  function wipeOnTamper() {
    if (isNavigating || !veilActive || !isActive()) return;
    isNavigating = true;
    try {
      document.documentElement.innerHTML = "";
    } catch (e) {}
    try {
      window.location.replace("about:blank");
    } catch (e2) {
      window.location.href = "about:blank";
    }
  }

  function checkVeilIntegrity() {
    if (!veilActive || isNavigating || !isActive()) return;
    var node = document.getElementById(VEIL_ID);
    var host = document.body || document.documentElement;
    if (!node || !host || !host.contains(node)) {
      wipeOnTamper();
      return;
    }
    try {
      var cs = window.getComputedStyle(node);
      var opacity = parseFloat(cs.opacity || "1");
      var zIdx = parseInt(cs.zIndex || "0", 10);
      if (
        node.hidden ||
        node.style.display === "none" ||
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        (isFinite(opacity) && opacity < 0.9) ||
        !isFinite(zIdx) ||
        zIdx < 2147483647
      ) {
        wipeOnTamper();
      }
    } catch (e) {}
  }

  function ensureTamperObserver() {
    if (observer || typeof MutationObserver === "undefined") return;
    observer = new MutationObserver(function () {
      checkVeilIntegrity();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden"],
    });
  }

  function updateVeilContent(customMessage) {
    if (!badgeEl || !line1El || !line2El) return;
    var s = Math.max(0, Number(lastKnown.strikes) || 0);
    var m = Math.max(1, Number(lastKnown.maxStrikes) || 5);
    if (s > m) m = s;
    var rem = typeof lastKnown.remaining === "number" ? Math.max(0, lastKnown.remaining) : Math.max(0, m - s);
    badgeEl.textContent = "(L\u1ea7n " + s + "/" + m + ")";
    line1El.textContent = "D\u1eebng l\u1ea1i \u0111i b\u1ea1n y\u00eau";
    if (lastKnown.banned || rem <= 0) {
      line2El.textContent = "IP c\u1ee7a b\u1ea1n \u0111\u00e3 b\u1ecb t\u1ea1m kh\u00f3a 3 ng\u00e0y. \u0110ang chuy\u1ec3n h\u01b0\u1edbng...";
    } else if (customMessage) {
      line2El.textContent = customMessage;
    } else if (s === 0) {
      line2El.textContent = "IP vi ph\u1ea1m qu\u00e1 " + m + " l\u1ea7n s\u1ebd b\u1ecb t\u1ea1m kh\u00f3a t\u1ef1 \u0111\u1ed9ng";
    } else {
      line2El.textContent = rem + " l\u1ea7n n\u1eefa l\u00e0 b\u1ecb ban ip \u0111\u1ea5y";
    }
  }

  function showVeil(customMessage) {
    if (!isActive()) return;
    var host = document.body || document.documentElement;
    if (!host) return;

    if (!veilEl || !host.contains(veilEl)) {
      var wrap = document.createElement("div");
      wrap.id = VEIL_ID;
      wrap.setAttribute("role", "alertdialog");
      wrap.setAttribute("aria-modal", "true");
      wrap.style.cssText =
        "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;background:rgba(9,9,11,0.96);backdrop-filter:blur(16px);color:#fafafa;text-align:center;font-family:system-ui,-apple-system,sans-serif;user-select:none;";

      var card = document.createElement("div");
      card.style.cssText =
        "max-width:440px;width:100%;border-radius:20px;border:1px solid rgba(239,68,68,0.4);background:rgba(24,24,27,0.96);padding:28px 24px;box-shadow:0 24px 60px rgba(0,0,0,0.65);";

      var img = document.createElement("img");
      img.src = cfg.alertGif;
      img.alt = "C\u1ea3nh b\u00e1o b\u1ea3o m\u1eadt";
      img.style.cssText =
        "width:168px;height:168px;object-fit:contain;margin:0 auto 14px;border-radius:14px;display:block;";

      var b = document.createElement("span");
      b.style.cssText =
        "display:inline-block;padding:4px 12px;border-radius:9999px;background:rgba(239,68,68,0.16);border:1px solid rgba(239,68,68,0.45);color:#fca5a5;font-size:12px;font-weight:700;margin-bottom:12px;";

      var l1 = document.createElement("p");
      l1.style.cssText = "font-size:22px;font-weight:800;line-height:1.3;margin:0 0 8px;color:#ffffff;";

      var l2 = document.createElement("p");
      l2.style.cssText = "font-size:15px;font-weight:600;line-height:1.5;margin:0 0 18px;color:#fca5a5;";

      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "T\u1ea3i l\u1ea1i trang";
      btn.style.cssText =
        "padding:10px 18px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.1);color:#fff;font-size:13px;font-weight:700;cursor:pointer;";
      btn.addEventListener("click", function () {
        isNavigating = true;
        window.location.reload();
      });

      card.appendChild(img);
      card.appendChild(b);
      card.appendChild(l1);
      card.appendChild(l2);
      card.appendChild(btn);
      wrap.appendChild(card);

      veilEl = wrap;
      badgeEl = b;
      line1El = l1;
      line2El = l2;
      host.appendChild(wrap);
    }

    updateVeilContent(customMessage);
    veilActive = true;
    ensureTamperObserver();
  }

  function hideVeil() {
    veilActive = false;
    if (observer) {
      try {
        observer.disconnect();
      } catch (e) {}
      observer = null;
    }
    if (veilEl && veilEl.parentNode) {
      try {
        veilEl.parentNode.removeChild(veilEl);
      } catch (e) {}
    }
    veilEl = null;
    badgeEl = null;
    line1El = null;
    line2El = null;
  }

  // ------------------------- Giao tiep telemetry & strike
  function unwrapPingData(raw) {
    if (!raw || typeof raw !== "object") return null;
    var d = raw.data && typeof raw.data === "object" ? raw.data : raw;
    if (typeof d.strikes !== "number" && typeof d.banned !== "boolean") return null;
    return d;
  }

  function applyPingResponse(raw) {
    var d = unwrapPingData(raw);
    if (!d) return;
    if (typeof d.strikes === "number") lastKnown.strikes = d.strikes;
    if (typeof d.maxStrikes === "number") lastKnown.maxStrikes = d.maxStrikes;
    if (typeof d.remaining === "number") lastKnown.remaining = d.remaining;
    if (typeof d.banned === "boolean") lastKnown.banned = d.banned;
    if (d.expiresAt !== undefined) lastKnown.expiresAt = d.expiresAt;
    if (veilActive) updateVeilContent();
    if (lastKnown.banned) {
      isNavigating = true;
      window.location.replace(cfg.blockedPath);
    }
  }

  function hashSig(input) {
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b9;
    for (var i = 0; i < input.length; i++) {
      var ch = input.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
  }

  function sendStrikePing(reason) {
    var now = Date.now();
    if (now - lastStrikePingAt < CLIENT_COOLDOWN_MS) return;
    lastStrikePingAt = now;

    var payload = JSON.stringify({
      kind: "strike",
      reason: reason,
      path: window.location.pathname,
      ts: now,
    });

    function fallbackBeacon() {
      try {
        if (navigator.sendBeacon) {
          var blob = new Blob([payload], { type: "application/json" });
          navigator.sendBeacon(cfg.pingUrl, blob);
        }
      } catch (e) {}
    }

    try {
      fetch(cfg.pingUrl, {
        method: "POST",
        keepalive: true,
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: payload,
      })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (json) {
          if (json) applyPingResponse(json);
        })
        .catch(function () {
          fallbackBeacon();
        });
    } catch (e) {
      fallbackBeacon();
    }
  }

  function onDetected(reason) {
    if (!isActive() || isNavigating) return;
    killMediaStreams();
    showVeil();
    sendStrikePing(reason);
  }

  // ------------------------- Phat hien DevTools an toan (khong nhan nham)
  function measureDebuggerPause() {
    var t0 = performance.now();
    Function("debugger")();
    return performance.now() - t0;
  }

  function checkDebuggerTiming() {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastVisibilityAt < VISIBILITY_GRACE_MS) return;
    if (pendingDebuggerVerify !== null) return;
    var startEpoch = visibilityEpoch;
    try {
      var dt = measureDebuggerPause();
      if (
        visibilityEpoch === startEpoch &&
        document.visibilityState === "visible" &&
        dt > 160
      ) {
        // Xac minh lai sau 300ms de loc giat GC/tai trang tam thoi ma khong phat nham khi DevTools dong.
        pendingDebuggerVerify = window.setTimeout(function () {
          pendingDebuggerVerify = null;
          if (
            !isActive() ||
            isNavigating ||
            visibilityEpoch !== startEpoch ||
            document.visibilityState !== "visible" ||
            Date.now() - lastVisibilityAt < VISIBILITY_GRACE_MS
          ) {
            return;
          }
          try {
            var dt2 = measureDebuggerPause();
            if (
              visibilityEpoch === startEpoch &&
              document.visibilityState === "visible" &&
              Date.now() - lastVisibilityAt >= VISIBILITY_GRACE_MS &&
              dt2 > 100
            ) {
              onDetected("debugger-timing");
            }
          } catch (e) {}
        }, 300);
      }
    } catch (e) {}
  }

  function runDetectionCycle() {
    if (!isActive() || isNavigating) return;
    if (veilActive) {
      checkVeilIntegrity();
      return;
    }
    checkDebuggerTiming();
  }

  function sendHeartbeat(allowAnyPath) {
    if (!isActive() || isNavigating) return;
    if (!allowAnyPath && document.visibilityState !== "visible") return;
    if (!allowAnyPath && Date.now() - lastVisibilityAt < VISIBILITY_GRACE_MS) return;
    var pathname = window.location.pathname;
    if (!allowAnyPath && !isWatchPage(pathname)) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    var ts = Date.now();
    var nonce = Math.random().toString(36).slice(2, 10);
    var sig = hashSig("hb:" + pathname + ":" + ts + ":" + nonce);
    var payload = JSON.stringify({ kind: "hb", path: pathname, ts: ts, nonce: nonce, sig: sig });

    try {
      fetch(cfg.pingUrl, {
        method: "POST",
        keepalive: true,
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: payload,
      })
        .then(function (r) {
          if (r.status === 0) {
            if (
              document.visibilityState === "visible" &&
              Date.now() - lastVisibilityAt >= VISIBILITY_GRACE_MS
            ) {
              blockedHbCount++;
            }
          } else {
            blockedHbCount = 0;
            return r.json();
          }
          return null;
        })
        .then(function (json) {
          if (json) applyPingResponse(json);
        })
        .catch(function () {
          if (
            document.visibilityState === "visible" &&
            Date.now() - lastVisibilityAt >= VISIBILITY_GRACE_MS &&
            navigator.onLine !== false
          ) {
            blockedHbCount++;
            if (blockedHbCount >= 3) {
              killMediaStreams();
              showVeil("K\u1ebft n\u1ed1i b\u1ea3o m\u1eadt b\u1ecb ch\u1eb7n. Vui l\u00f2ng t\u1eaft tr\u00ecnh ch\u1eb7n v\u00e0 t\u1ea3i l\u1ea1i trang.");
            }
          }
        });
    } catch (e) {}
  }

  var detectTimer = null;
  var hbTimer = null;

  function startLoops() {
    if (!detectTimer) detectTimer = window.setInterval(runDetectionCycle, DETECT_INTERVAL_MS);
    if (!hbTimer) {
      hbTimer = window.setInterval(function () {
        sendHeartbeat(false);
      }, HEARTBEAT_MS);
    }
  }

  function stopLoops() {
    if (pendingDebuggerVerify !== null) {
      window.clearTimeout(pendingDebuggerVerify);
      pendingDebuggerVerify = null;
    }
    if (detectTimer) {
      window.clearInterval(detectTimer);
      detectTimer = null;
    }
    if (hbTimer) {
      window.clearInterval(hbTimer);
      hbTimer = null;
    }
  }

  window.__RP_GUARD_SYNC__ = function (nextEnabled) {
    if (!window.__RP_GUARD_CFG__) window.__RP_GUARD_CFG__ = {};
    window.__RP_GUARD_CFG__.enabled = Boolean(nextEnabled);
    cfg = readCfg();
    active = Boolean(nextEnabled) && !isImmunePath(window.location.pathname);
    if (active) {
      applyConsoleMute(cfg.muteConsole);
      startLoops();
      sendHeartbeat(true);
      window.setTimeout(runDetectionCycle, VISIBILITY_GRACE_MS);
    } else {
      stopLoops();
      applyConsoleMute(false);
      hideVeil();
    }
  };

  if (active) {
    applyConsoleMute(cfg.muteConsole);
    startLoops();
    sendHeartbeat(true);
    window.setTimeout(runDetectionCycle, VISIBILITY_GRACE_MS);
  }
})();
