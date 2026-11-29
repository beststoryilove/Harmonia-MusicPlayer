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

  /* 混合内容判定：HTTPS 页面上的 http:// 媒体会被浏览器直接拦截（不是 CORS 失败，
     而是根本不发起请求 → <audio> 触发 MEDIA_ERR_SRC_NOT_SUPPORTED / code 4）。
     酷狗 /song/url 返回的播放地址恒为 http://（实测 fs.youthandroid2.kugou.com），
     故 HTTPS 部署下必须改走 HTTPS 代理。 */
  function isMixedContentBlocked(url, pageProtocol) {
    if (!url || typeof url !== 'string') return false;
    if (pageProtocol !== 'https:') return false;
    return /^http:\/\//i.test(url);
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

    /* 探测顺序固定为：本地/桌面 → 已知酷狗代理 → CORS → 代理。
       混合内容（https 页面 + http 媒体）优先于一切探测：这种地址无论 CORS 与否都会被
       浏览器拦截，必须直接走代理，且**不能**因为「没开 3D 丽音」就放行原地址——
       混合内容的直接后果是「歌曲完全播不出来」，与是否挂图无关。 */
    if (options.desktop || local) {
      return chooseSpatial3dRoute(options);
    }

    var mixedContent = isMixedContentBlocked(options.url, options.pageProtocol);
    if (mixedContent) {
      /* 混合内容走**专用**代理：它必须能取 http:// 的酷狗音频。
         3D 丽音那条 Cloudflare Worker 只允许 HTTPS 目标（parseTarget 硬拦 http），
         且实测取不到酷狗 CDN；故这里用自建 CORS 代理（实测可取 fs.youthandroid2.kugou.com，
         206 + ACAO:* + Accept-Ranges，完整 10MB 音频流式取回正常）。
         未显式提供时回落到通用 proxyBase / probeProxy。 */
      var mcProxyBase = options.mixedContentProxyBase || options.proxyBase;
      var mcProbe = typeof options.probeMixedContentProxy === 'function'
        ? options.probeMixedContentProxy
        : (typeof options.probeProxy === 'function' ? options.probeProxy : null);
      var mcProxyAvailable = mcProbe
        ? await mcProbe()
        : (options.mixedContentProxyAvailable !== undefined
          ? !!options.mixedContentProxyAvailable
          : !!options.proxyAvailable);
      if (!mcProxyAvailable || !mcProxyBase) {
        /* 代理不可用：原地址必然被拦截。仍然返回原地址（而不是造一个假代理地址），
           由调用方按「代理不可用」处理——但必须标记原因，便于上层提示用户。 */
        return route(options.url, options.url, false, false, false, 'mixed-content-no-proxy');
      }
      return route(
        options.url,
        mcProxyBase + encodeURIComponent(options.url),
        true,
        true,
        true,
        'mixed-content-proxy'
      );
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
    isMixedContentBlocked: isMixedContentBlocked,
    snapshotMediaPlayback: snapshotMediaPlayback,
    restoreMediaPlayback: restoreMediaPlayback
  };
});
