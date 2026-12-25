/* ===========================================================
   level.js — 关卡 / 视差背景 / 波次推进
   =========================================================== */
(function (RB) {
  'use strict';
  const U = RB.U, Fx = RB.Fx, C = RB.CFG, Snd = RB.Audio;

  /* ============ 章节定义 ============
     每章：背景层 + 波次序列 + 世界长度
     背景层字段：
       img   资源 key（见 assets/manifest.json，非文件名）
       par   视差系数（越大越靠前、跟相机跑得越快）
       x     静态横向偏移（决定初始露出图内哪一段，默认 0）
       y     纵向绘制起点（屏幕坐标）
       hs    绘制高度 = 画布高 × hs
       alpha 不透明度（默认 1）
       tint  染色色值；有值时会先压暗再以 multiply 叠加该色
  */
  const CHAPTERS = [
    {
      id: 'street',
      title: '第一章 · 雨落长街',
      sub: 'RAIN OVER THE LONG STREET',
      length: 3600,
      layers: [
        // { img: 'bb_mountainnight', par: .10, y: 0, hs: 1.0, alpha: 1 },
        { img: 'mountain3', par: .22, y: 40, hs: .78, alpha: 1 },
        { img: 'city_night', par: .48, y: 176, hs: .66, alpha: .95 },
      ],
      ground: { c1: '#101014', c2: '#050508', line: 'rgba(150,20,26,.5)' },
      waves: [
        // 招式测试波次：只放一个敌人；配合右上角面板切换敌人/招式
        { gateAt: 620, trigger: 60, list: [['moon', 1000]], _test: true },
        { gateAt: 620, trigger: 180, list: [['shanzei', 1180], ['shanzei', 1520]] },
        { gateAt: 1560, trigger: 1220, list: [['shanzei', 1980], ['yingmei', 2320], ['shanzei2', 2520], ['paiying', 2680]] },
        // 铁鬼放在最前：它速度只有 118（全场最慢），出生点离闸门近一点才来得及压上来当肉盾
        { gateAt: 2680, trigger: 2380, list: [['tiegui', 2940], ['blader', 3060], ['shanzei2', 3280], ['yingmei', 3400], ['biaoshi14', 3520]] },
      ],
    },
    {
      id: 'tunnel',
      title: '第二章 · 鬼差血径',
      sub: 'THE BLOOD TUNNEL',
      length: 4200,
      layers: [
        { img: 'bb_tombroad', par: .08, y: 100, hs: 1, alpha: 1 },
        { img: 'tombroad2', par: .7, y: 100, hs: 1, alpha: 1 },
      ],
      ground: { c1: '#120e18', c2: '#06040a', line: 'rgba(180,30,36,.55)' },
      waves: [
        { gateAt: 700, trigger: 200, list: [['muxiaokui', 1240], ['muxiaokui', 1560], ['yingmei', 1780], ['guichai', 1940]] },
        { gateAt: 1800, trigger: 1420, list: [['guichai', 2240], ['muxiaokui', 2440], ['shanzei2', 2640], ['lightguichai', 2980]] },
        { gateAt: 3000, trigger: 2760, list: [['slashguichai', 3420], ['muxiaokui', 3640], ['yancui', 3980]] },
      ],
    },
    {
      id: 'bridge',
      title: '第三章 · 断桥星芒',
      sub: 'STARLIGHT ON THE BROKEN BRIDGE',
      length: 3800,
      layers: [
        { img: 'bb_bridge', par: .07, y: 0, hs: 1.02, alpha: 1 },
        { img: 'lastbridge1', par: .6, x:-750, y: 140, hs: 1, alpha: 1, tint: '#656369ff'  },
      ],
      ground: { c1: '#0e1016', c2: '#04050a', line: 'rgba(160,26,32,.5)' },
      waves: [
        { gateAt: 640, trigger: 180, list: [['xingmang', 1180], ['baijianke', 1420], ['yuyao', 1580]] },
        { gateAt: 1620, trigger: 1300, list: [['xingmang', 2020], ['baijianke', 2220], ['changhong', 2320], ['moon', 2420], ['yingmei', 2500]] },
        { gateAt: 2760, trigger: 2520, list: [['zuoshang', 3180], ['xingmang', 3380], ['changhong', 3460], ['sun', 3520], ['baijianke', 3680]] },
      ],
    },
    {
      id: 'boss',
      title: '终章 · 葬 无 地',
      sub: 'THE FINAL REQUIEM',
      length: 1800,
      layers: [
        // 远：雾隐墓园 —— 石栏、巨冢、雾林，血月悬于其上
        { img: 'bb_forest', par: .06, y: -20, hs: 1.05, alpha: 1 },
        // 近：玄墓剑冢围垣 —— 矛戟旗幡，墙脚落在地面线上
        { img: 'qingsong', par: .72, y: 360, hs: .327, alpha: 1 },
      ],
      ground: { c1: '#0c0810', c2: '#030206', line: 'rgba(200,26,32,.62)' },
      waves: [
        { gateAt: 1400, trigger: 260, list: [['zangwudi', 1180]], boss: true },
      ],
    },
  ];

  /* 过滤掉不存在的敌人类型 */
  function validType(t) { return !!RB.ENEMY_TYPES[t]; }

  /* ---------- 图层染色缓存 ----------
     原来是在主画布上直接 multiply 一层色块：图片透明处会被色块填满，
     而且还会连带染到它下面的图层。改为在离屏画布里先染色，再用
     destination-in 裁回原图 alpha，透明区域保持完全透明。
     结果按图层缓存，避免每帧重建。
  */
  const TINT_ALPHA = .78;   // 染色叠加强度（沿用原逻辑）

  function tintedLayer(L, img, w, h) {
    const key = L.tint + '|' + Math.round(w) + 'x' + Math.round(h);
    if (L._tintCv && L._tintKey === key) return L._tintCv;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w));
    cv.height = Math.max(1, Math.ceil(h));
    const c = cv.getContext('2d');
    // 1) 压暗提对比后画原图
    c.filter = 'brightness(.7) contrast(1.06)';
    c.drawImage(img, 0, 0, cv.width, cv.height);
    c.filter = 'none';
    // 2) multiply 叠染色
    c.globalCompositeOperation = 'multiply';
    c.globalAlpha = TINT_ALPHA;
    c.fillStyle = L.tint;
    c.fillRect(0, 0, cv.width, cv.height);
    // 3) 用原图 alpha 反向裁剪：透明处重新变回透明
    c.globalCompositeOperation = 'destination-in';
    c.globalAlpha = 1;
    c.drawImage(img, 0, 0, cv.width, cv.height);
    L._tintCv = cv; L._tintKey = key;
    return cv;
  }

  class Level {
    constructor() {
      this.chapterIdx = 0;
      this.data = CHAPTERS[0];
      this.length = this.data.length;
      this.bounds = [80, this.length - 80];
      this.waveIdx = 0;
      this.battleOn = false;
      this.gateX = 0;
      this.spawned = [];
      this.finished = false;
      this.bossHpShown = 0;
      this.time = 0;
      this.loadChapter(0);
    }

    loadChapter(i) {
      this.chapterIdx = i;
      this.data = CHAPTERS[i];
      this.length = this.data.length;
      this.bounds = [80, this.length - 80];
      this.waveIdx = 0;
      this.battleOn = false;
      this.gateX = 0;
      this.spawned = [];
      this.finished = false;
      this.time = 0;
      RB.bus.emit('chapter', this.data);
    }

    get chapter() { return this.data; }

    /** 当前是否全部章节结束 */
    get isLastChapter() { return this.chapterIdx >= CHAPTERS.length - 1; }

    update(dt, world) {
      this.time += dt;
      const p = world.player;
      if (p.dead) return;

      // 触发波次
      if (!this.battleOn && this.waveIdx < this.data.waves.length) {
        const w = this.data.waves[this.waveIdx];
        if (p.x > w.trigger) this._startWave(w, world);
      }
      // 战斗中：限制行动范围
      if (this.battleOn) {
        this.bounds[1] = Math.min(this.length - 80, this.gateX + 640);
      } else {
        // 波次间隙必须放行，否则玩家被卡在上一波的门后，无法触发下一波
        this.bounds[1] = this.length - 80;
      }

      // 章节结束判定
      if (!this.finished && this.waveIdx >= this.data.waves.length && !this.battleOn) {
        const alive = this.spawned.filter(e => !e.remove && !e.dead);
        if (alive.length === 0 && p.x > this.length - 460) {
          this.finished = true;
          RB.bus.emit('chapterClear', this.data);
        }
      }
    }

    _startWave(w, world) {
      this.battleOn = true;
      this.gateX = Math.max(w.gateAt, world.player.x + 380);
      this.spawned = [];
      const hpMul = w.boss ? 1 : 1 + this.chapterIdx * .16;   // BOSS 自身血量已按终章设计，不再叠章节加成
      w.list.forEach(([type, x]) => {
        if (!validType(type)) return;
        if (x <= 0) x = world.player.x + U.rand(420, 760) * (Math.random() < .5 ? -1 : 1);
        const e = new RB.Enemy(type, U.clamp(x, this.bounds[0] + 60, this.length - 60), {
          hpMul: hpMul,
        });
        e.slotT = this.spawned.length * .55;
        if (w._test) e.testAtk = -2;   // 测试波次默认按顺序放招
        world.enemies.push(e);
        this.spawned.push(e);
      });
      const isBoss = !!w.boss;
      const bossLabel = isBoss && this.spawned[0] ? this.spawned[0].label : '';
      RB.bus.emit('wave', { index: this.waveIdx, boss: isBoss, count: this.spawned.length, label: bossLabel });
      if (isBoss) {
        Snd.play('tong', { vol: 1 });
        Fx.screenFlash(.3, '#8b1018');
        Fx.shake(12, 1.2);
      } else {
        Snd.play('tong', { vol: .6 });
      }
    }

    /** 敌人清空检测（由 world 每帧调用） */
    checkWaveClear(world) {
      if (!this.battleOn) return;
      // 测试波次不推进：敌人打死后仍停在本波，方便面板继续切换观察
      const cur = this.data.waves[this.waveIdx];
      if (cur && cur._test) return;
      
      const alive = this.spawned.filter(e => !e.remove && !e.dead);
      if (alive.length === 0) {
        this.battleOn = false;
        this.waveIdx++;
        RB.bus.emit('waveClear', this.waveIdx);
        Fx.text(world.player.x, C.GROUND_Y - 300, '肃 清', {
          color: '#e8e4da', size: 38, life: 1.2, scalePop: 1.6,
        });
        Snd.play('uiok', { vol: .8 });
      }
    }

    /** 招式测试：把测试波次的敌人换成 type 并立刻重刷（由切换面板调用） */
    swapTestEnemy(type, world) {
      const w = this.data.waves[this.waveIdx];
      if (!w || !w._test || !validType(type)) return null;
      // 移除旧测试敌人（原地 splice，保持 world.enemies / this.enemies 同一引用）
      this.spawned.forEach(e => { e.remove = true; e.dead = true; });
      for (let i = world.enemies.length - 1; i >= 0; i--) {
        if (world.enemies[i].remove) world.enemies.splice(i, 1);
      }
      this.spawned = [];
      // fx 跟随旧敌人，敌人移除后特效还活着，会把旧招的黄环/光球叠到新敌人身上 → 切换时清掉
      if (RB.Fx && RB.Fx.clear) RB.Fx.clear();
      // 在原位置生成新敌人
      const x = U.clamp(1000, this.bounds[0] + 60, this.length - 60);
      const e = new RB.Enemy(type, x, { hpMul: 1 + this.chapterIdx * .16 });
      e.slotT = 0;
      world.enemies.push(e);
      this.spawned.push(e);
      this.battleOn = true;
      return e;
    }

    /** 退出招式测试：清掉测试敌人与特效，推进到下一波剧情波次 */
    exitTestWave(world) {
      const w = this.data.waves[this.waveIdx];
      if (!w || !w._test) return false;
      this.spawned.forEach(e => { e.remove = true; e.dead = true; });
      for (let i = world.enemies.length - 1; i >= 0; i--) {
        if (world.enemies[i].remove) world.enemies.splice(i, 1);
      }
      this.spawned = [];
      this.battleOn = false;
      this.waveIdx++;
      if (RB.Fx && RB.Fx.clear) RB.Fx.clear();
      RB.bus.emit('waveClear', this.waveIdx);
      return true;
    }

    /* ================= 绘制 ================= */
    /** 背景（在相机变换下调用，传入相机 x） */
    drawBackground(ctx, camX) {
      const W = C.VIEW_W, H = C.VIEW_H;
      // 天幕渐变
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#0a0a10');
      sky.addColorStop(.52, '#15141c');
      sky.addColorStop(.8, '#1c1a22');
      sky.addColorStop(1, '#0a090e');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      for (const L of this.data.layers) {
        const img = RB.Assets.img(L.img);
        if (!img) continue;
        const s = (H * L.hs) / img.height;
        const w = img.width * s, h = img.height * s;
        const y = L.y;
        // 视差偏移；x 为该层的静态横向偏移（决定初始露出图内哪一段）
        let ox = ((L.x || 0) - camX * L.par) % w;
        if (ox > 0) ox -= w;
        const src = L.tint ? tintedLayer(L, img, w, h) : img;
        ctx.save();
        ctx.globalAlpha = L.alpha === undefined ? 1 : L.alpha;
        for (let x = ox; x < W; x += w) {
          ctx.drawImage(src, x, y, w, h);
        }
        ctx.restore();
      }
    }
    
    /** 地面（屏幕坐标绘制，因为地面基本水平） */
    drawGround(ctx, camX) {
      const W = C.VIEW_W, H = C.VIEW_H, gy = C.GROUND_Y, g = this.data.ground;
      const grd = ctx.createLinearGradient(0, gy - 10, 0, H);
      grd.addColorStop(0, g.c1);
      grd.addColorStop(.18, g.c2);
      grd.addColorStop(1, '#000');
      ctx.fillStyle = grd;
      ctx.fillRect(0, gy, W, H - gy);

      // 地面湿光反光
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = .1;
      const gl = ctx.createLinearGradient(0, gy, 0, gy + 90);
      gl.addColorStop(0, 'rgba(190,180,190,.8)');
      gl.addColorStop(1, 'rgba(190,180,190,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(0, gy, W, 90);
      ctx.restore();

      // 血线
      ctx.save();
      ctx.strokeStyle = g.line;
      ctx.lineWidth = 2;
      ctx.globalAlpha = .75;
      ctx.beginPath();
      ctx.moveTo(0, gy + 1);
      ctx.lineTo(W, gy + 1);
      ctx.stroke();
      ctx.restore();

      // 地面石板纹理（随相机滚动）
      ctx.save();
      ctx.globalAlpha = .1;
      ctx.strokeStyle = '#8a8290';
      ctx.lineWidth = 1;
      const tile = 168;
      const off = -(camX % tile);
      for (let i = 0; i < 9; i++) {
        const x = off + i * tile;
        ctx.beginPath();
        ctx.moveTo(x, gy + 16);
        ctx.lineTo(x - 26, H);
        ctx.stroke();
      }
      for (let r = 1; r < 5; r++) {
        const y = gy + r * r * 15;
        if (y > H) break;
        ctx.globalAlpha = .07 - r * .01;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.restore();
    }

    /** 关卡推进提示（世界坐标系下绘制） */
    drawProgress(ctx, camX, playerX) {
      // 战斗屏障
      if (this.battleOn) {
        const bx = this.gateX + 640;
        if (bx > camX - 160 && bx < camX + C.VIEW_W + 160) {
          ctx.save();
          const grd = ctx.createLinearGradient(bx - 46, 0, bx + 46, 0);
          grd.addColorStop(0, 'rgba(150,20,26,0)');
          grd.addColorStop(.5, 'rgba(200,26,32,.3)');
          grd.addColorStop(1, 'rgba(150,20,26,0)');
          ctx.fillStyle = grd;
          ctx.fillRect(bx - 46, 60, 92, C.GROUND_Y - 60);
          // 血帘
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 26; i++) {
            const y = 70 + ((i * 53 + this.time * 110) % (C.GROUND_Y - 80));
            const fade = 1 - (y - 70) / (C.GROUND_Y - 80);
            ctx.globalAlpha = .3 * fade;
            ctx.fillStyle = '#c31a22';
            ctx.fillRect(bx - 28 + Math.sin(i * 2.1 + this.time * 2.2) * 24, y, 2.6, 12 + (i % 5) * 6);
          }
          ctx.restore();
        }
      }
      // 前行指引
      if (!this.battleOn && this.waveIdx < this.data.waves.length) {
        const tx = this.data.waves[this.waveIdx].trigger;
        if (tx > playerX + 300 && tx < camX + C.VIEW_W - 60) {
          ctx.save();
          ctx.globalAlpha = .3 + Math.sin(this.time * 4) * .18;
          ctx.fillStyle = '#d8d3c8';
          const y0 = C.GROUND_Y - 210 + Math.sin(this.time * 3) * 8;
          ctx.beginPath();
          ctx.moveTo(tx - 15, y0);
          ctx.lineTo(tx + 15, y0);
          ctx.lineTo(tx, y0 + 34);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  RB.Level = Level;
  RB.CHAPTERS = CHAPTERS;

})(window.RB);
