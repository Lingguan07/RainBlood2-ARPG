/* ===========================================================
   assets.js — 资源清单与加载
   所有精灵表统一 192x192 单元格，锚点 = 单元格底部中心
   =========================================================== */
(function (RB) {
  'use strict';

  const Assets = RB.Assets = {
    manifest: null,
    images: {},          // internalImageKey -> HTMLImageElement
    TOTAL: 0,
    loaded: 0,
    ready: false,

    /** 读取 manifest */
    async init() {
      const res = await fetch('assets/manifest.json');
      this.manifest = await res.json();
      this.frame = this.manifest.frame || 192;
    },

    /** 收集所有资源路径。manifestRefs 是共用同一 src 的 manifest 条目（同一张图只解码一次） */
    _collect() {
      const manifest = this.manifest;
      const assetMap = new Map(); // key 是 src，value 是该图片对应的 assetEntry
      for (const groupName of ['chara', 'fx', 'bg', 'ui']) {
        for (const manifestKey in manifest[groupName]) {
          const assetInfo = manifest[groupName][manifestKey];
          const src = assetInfo.src; // 图片文件路径，例如 assets/chara/soulbattler.png
          let assetEntry = assetMap.get(src);
          if (!assetEntry) {
            assetEntry = { src, manifestRefs: [] };
            assetMap.set(src, assetEntry);
          }
          // manifestRefs 存所有共用该图片的 manifest 条目：manifestKey 是资源别名，groupName 是分组名
          assetEntry.manifestRefs.push({ manifestKey, groupName });
        }
      }
      return Array.from(assetMap.values());
    },

    /** 加载全部，onProgress(done,total,manifestKey) */
    load(onProgress) {
      const assetEntries = this._collect();
      this.TOTAL = assetEntries.length;
      this.loaded = 0;
      return Promise.all(assetEntries.map(assetEntry => new Promise(resolve => {
        const img = new Image();
        img.onload = () => { this._done(assetEntry, img, onProgress, resolve); };
        img.onerror = () => {
          console.warn('[asset fail]', assetEntry.manifestRefs[0].manifestKey, assetEntry.src);
          this._done(assetEntry, null, onProgress, resolve);
        };
        img.src = assetEntry.src;
      })));
    },

    _done(assetEntry, img, onProgress, resolve) {
      if (img) {
        for (const manifestRef of assetEntry.manifestRefs) {
          const internalImageKey = manifestRef.groupName === 'chara' ? 'c_' + manifestRef.manifestKey
                    : manifestRef.groupName === 'fx' ? 'f_' + manifestRef.manifestKey
                    : manifestRef.groupName === 'ui' ? 'u_' + manifestRef.manifestKey
                    : 'b_' + manifestRef.manifestKey;
          this.images[internalImageKey] = img;
        }
      }
      this.loaded++;
      if (onProgress) onProgress(this.loaded, this.TOTAL, assetEntry.manifestRefs[0].manifestKey);
      resolve();
    },

    /** 取图：优先精确 key，也支持原名兜底 */
    img(key) {
      let im = this.images[key];
      if (im) return im;
      // 容错：允许传 'hero_idle' 这类裸名
      for (const p of ['c_', 'f_', 'b_', 'u_']) {
        im = this.images[p + key];
        if (im) return im;
      }
      return null;
    },

    /** 取精灵表元信息（chara 或 fx） */
    meta(assetKey) {
      const manifest = this.manifest;
      if (!manifest) return null;
      return (manifest.chara && manifest.chara[assetKey]) || (manifest.fx && manifest.fx[assetKey]) || null;
    },

    /** 快捷：拿 chara/fx 的图 + 元信息 */
    sheet(assetKey) {
      const meta = this.meta(assetKey);
      if (!meta) return null;
      const img = this.images['c_' + assetKey] || this.images['f_' + assetKey];
      if (!img) return null;
      return { img, cols: meta.cols, rows: meta.rows, w: meta.w, h: meta.h };
    },

    bg(assetKey) {
      return this.images['b_' + assetKey] || null;
    },
    ui(assetKey) {
      return this.images['u_' + assetKey] || null;
    },
  };

})(window.RB);
