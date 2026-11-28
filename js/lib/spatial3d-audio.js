/* 3D 丽音共享音频路由与播放状态原语。
 * 浏览器：window.HarmoniaSpatial3d；Node/CommonJS：module.exports。
 * 路由只描述决策；调用方仅在 corsSafe=true 时为媒体设置 crossOrigin="anonymous"。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaSpatial3d = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function route(originalUrl, url, viaProxy, corsSafe, shouldAttach, reason) {
    return {
      url: url,
      originalUrl: originalUrl,
      viaProxy: viaProxy,
      corsSafe: corsSafe,
      shouldAttach: shouldAttach,
      reason: reason
    };
  }

  function proxyRoute(options) {
    if (!options.proxyAvailable || !options.proxyBase) {
      return route(options.url, options.url, false, false, false, 'proxy-unavailable');
    }
    return route(
      options.url,
      options.proxyBase + encodeURIComponent(options.url),
      true,
      true,
      true,
      'proxy-cors'
    );
  }

  function chooseSpatial3dRoute(options) {
    options = options || {};
    var originalUrl = options.url;
    var local = !options.crossOrigin || /^blob:/i.test(originalUrl || '');
    var safeDirect = options.desktop || local || options.corsOk;
    var directReason = options.desktop ? 'desktop-direct' : (local ? 'local-direct' : 'direct-cors');

    if (safeDirect) {
      return route(originalUrl, originalUrl, false, true, !!(options.enabled || options.attached), directReason);
    }
    if (!options.enabled && !options.attached) {
      return route(originalUrl, originalUrl, false, false, false, 'disabled-unattached');
    }
    return proxyRoute(options);
  }

  async function resolveSpatial3dRoute(options) {
    options = options || {};
    var local = !options.crossOrigin || /^blob:/i.test(options.url || '');

    // 探测顺序固定为：本地/桌面 → 已知酷狗代理 → CORS → 代理。
    if (options.desktop || local) {
      return chooseSpatial3dRoute(options);
    }

    if (options.source === 'kugou') {
      var kugouProxyAvailable = typeof options.probeProxy === 'function'
        ? await options.probeProxy()
        : !!options.proxyAvailable;
      return chooseSpatial3dRoute(Object.assign({}, options, {
        corsOk: false,
        proxyAvailable: kugouProxyAvailable
      }));
    }

    var corsOk = options.corsOk;
    if (typeof options.probeCors === 'function') {
      corsOk = await options.probeCors(options.url);
    }
    if (corsOk) {
      return chooseSpatial3dRoute(Object.assign({}, options, { corsOk: true }));
    }

    var proxyAvailable = options.proxyAvailable;
    if (typeof options.probeProxy === 'function') {
      proxyAvailable = await options.probeProxy();
    }
    return chooseSpatial3dRoute(Object.assign({}, options, {
      corsOk: false,
      proxyAvailable: proxyAvailable
    }));
  }

  function snapshotMediaPlayback(media) {
    return {
      time: media.currentTime,
      rate: media.playbackRate,
      paused: media.paused
    };
  }

  function restoreMediaPlayback(media, snapshot, play) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = null;

      function cleanup() {
        media.removeEventListener('loadedmetadata', onMetadata);
        media.removeEventListener('error', onError);
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      }

      function finish(value) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      }

      function onMetadata() {
        if (settled) return;
        try {
          media.currentTime = snapshot.time;
          media.playbackRate = snapshot.rate;
          if (snapshot.paused) {
            if (typeof media.pause === 'function') media.pause();
            finish(true);
            return;
          }
          Promise.resolve().then(function () {
            return play(media);
          }).then(function () {
            finish(true);
          }, function () {
            finish(false);
          });
        } catch (_) {
          finish(false);
        }
      }

      function onError() {
        finish(false);
      }

      media.addEventListener('loadedmetadata', onMetadata, { once: true });
      media.addEventListener('error', onError, { once: true });
      timer = setTimeout(function () { finish(false); }, 8000);

      // 调用方已设置 src；不能 load()，否则会制造新的事件时序竞态。
      if (media.readyState >= 1) onMetadata();
    });
  }

  return {
    chooseSpatial3dRoute: chooseSpatial3dRoute,
    resolveSpatial3dRoute: resolveSpatial3dRoute,
    snapshotMediaPlayback: snapshotMediaPlayback,
    restoreMediaPlayback: restoreMediaPlayback
  };
});
