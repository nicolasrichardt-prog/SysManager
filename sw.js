self.addEventListener('install', function (event) {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  var data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      try {
        data = { body: event.data.text() };
      } catch (e2) {
        data = {};
      }
    }
  }

  var title = data.title || 'SysManager — Lembrete Diário';
  var options = {
    body: data.body || 'Você tem atualizações na sua esteira do SysManager.',
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/badge-96.png',
    tag: data.tag || 'sysmanager-daily',
    renotify: data.renotify !== false,
    requireInteraction: data.requireInteraction !== false,
    vibrate: [150, 80, 150],
    data: {
      url: data.url || '/?briefing=1',
      tipo: data.tipo || 'briefing'
    }
  };

  var isBriefing = options.data.tipo === 'briefing' || (options.tag || '').indexOf('sysmanager-daily-') === 0;
  var tarefas = [self.registration.showNotification(title, options)];
  if (isBriefing && typeof caches !== 'undefined') {
    tarefas.push(
      caches.open('sysmanager-push-state').then(function (cache) {
        return cache.put('/__last_briefing_tag', new Response(String(options.tag || '')));
      }).catch(function () {})
    );
  }

  event.waitUntil(Promise.all(tarefas));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  var rawUrl = (event.notification && event.notification.data && event.notification.data.url) || '/?briefing=1';
  var targetUrl;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch (e) {
    targetUrl = self.location.origin + '/?briefing=1';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ((client.url || '').indexOf(self.location.origin) === 0 && 'focus' in client) {
          return client.focus().then(function (focusedClient) {
            try {
              (focusedClient || client).postMessage({
                type: 'OPEN_DAILY_BRIEFING',
                url: targetUrl
              });
            } catch (errMsg) {}
            return focusedClient;
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return null;
    })
  );
});

var SYSMANAGER_VAPID_PUBLIC_KEY = 'BJqDopb3x4JAaKo4evVkZ6Ksq2l37E6uc83GjqXC1g7v-u0WnNhItnKJF331nVOMEis9SC0AZipnlgnne2d4rzk';

function urlBase64ToUint8ArraySw(base64String) {
  var padding = '='.repeat((4 - base64String.length % 4) % 4);
  var base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
  var rawData = atob(base64);
  var outputArray = new Uint8Array(rawData.length);
  for (var i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

self.addEventListener('pushsubscriptionchange', function (event) {
  var appKey = (event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey)
    || urlBase64ToUint8ArraySw(SYSMANAGER_VAPID_PUBLIC_KEY);

  event.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appKey
    }).then(function (newSub) {
      if (!newSub || typeof newSub.toJSON !== 'function') return null;
      var subJson = newSub.toJSON();
      if (!subJson || !subJson.endpoint || !subJson.keys || !subJson.keys.p256dh || !subJson.keys.auth) {
        return null;
      }
      if (typeof caches === 'undefined') return null;

      return caches.open('sysmanager-push-state').then(function (cache) {
        return cache.match('/__push_user_meta').then(function (resp) {
          if (!resp) return null;
          return resp.json().then(function (meta) {
            if (!meta || !meta.appsScriptUrl || !meta.usuarioEmail) return null;
            return fetch(meta.appsScriptUrl, {
              method: 'POST',
              mode: 'cors',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'salvarPushSubscription',
                data: {
                  subscription: subJson,
                  usuarioId: meta.usuarioId || 'USR-1',
                  usuarioEmail: meta.usuarioEmail,
                  usuarioNome: meta.usuarioNome || '',
                  dispositivo: meta.dispositivo || 'Navegador Desktop/Mobile'
                }
              })
            }).then(function () {
              return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
                for (var i = 0; i < clientList.length; i++) {
                  try {
                    clientList[i].postMessage({ type: 'PUSH_SUBSCRIPTION_ROTATED' });
                  } catch (eMsg) {}
                }
              });
            });
          });
        });
      });
    }).catch(function () {})
  );
});
