"use strict";
/* cheng 數據獵手 Service Worker：Web Push 接收 + 本機合格訊號通知。
   不快取行情/頁面（訊號必須即時，舊頁面會給舊價位），只處理通知。 */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

function show(payload) {
  var title = payload.title || "cheng 數據獵手";
  return self.registration.showNotification(title, {
    body: payload.body || "",
    tag: payload.tag || "data-hunter-signal",
    renotify: true,
    icon: "icon.svg",
    badge: "icon.svg",
    data: { url: payload.url || "./" }
  });
}

self.addEventListener("push", function (e) {
  var payload = {};
  try { payload = e.data ? e.data.json() : {}; }
  catch (err) { payload = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(show(payload));
});

self.addEventListener("message", function (e) {
  if (e.data && e.data.type === "dh-local-notify") e.waitUntil(show(e.data.payload || {}));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if ("focus" in list[i]) { list[i].navigate(url); return list[i].focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
