/* ===========================================================
   entity.js — 实体基类 / 物理 / 判定框
   坐标约定：x = 脚底中心水平位置, y = 脚底垂直位置（向下为正）
   锚点：精灵单元格底部中心
   =========================================================== */
(function (RB) {
  'use strict';
  const U = RB.U, Fx = RB.Fx, Snd = RB.Audio;

  /** 世界常量 */
  const CFG = RB.CFG = {
    FRAME: 192,
    SCALE: 1.9,               // 精灵缩放：角色显示高约 213px
    GRAVITY: 2650,
    GROUND_Y: 596,            // 地面线
    VIEW_W: 1280,
    VIEW_H: 720,
    MAX_FALL: 1800,
  };

  class Entity {
    constructor(o) {
      o = o || {};
      this.x = o.x || 0;
      this.y = o.y === undefined ? CFG.GROUND_Y : o.y;
      this.vx = 0; this.vy = 0;
      this.face = o.face || 1;            // 1 右, -1 左
      this.scale = o.scale || CFG.SCALE;
      this.onGround = true;
      this.hp = o.hp || 100; this.maxHp = this.hp;
      this.dead = false;
      this.remove = false;
      this.state = 'idle';
      this.stateT = 0;
      this.anim = new RB.Anim();
      this.clips = {};
      this.hurtW = o.hurtW || 66;
      this.hurtH = o.hurtH || 148;
      this.team = o.team || 0;            // 0 player, 1 enemy
      this.invuln = 0;
      this.hitstopT = 0;
      this.flashT = 0;
      this.stunT = 0;
      this.applyGravity = true;
      this.z = 0;                          // 绘制排序用
      this.squash = 1;                     // 竖向挤压（落地/受击反馈）
      this.squashT = 0;
      this.shadowScale = 1;
      this.tintColor = null;
      this.tintT = 0;
      this.hpBarT = 0;
      this.lastHitBy = null;
      // 攻击判定登记：当前活跃的 hitbox
      this.activeHits = [];
    }

    /* ---------- 精灵 ---------- */
    clip(name, sheetKey, frames, fps, opts) {
      this.clips[name] = new RB.Clip(sheetKey, frames, fps, opts);
      return this.clips[name];
    }
    play(name, restart) {
      const c = this.clips[name];
      if (!c) return;
      if (this._curClip !== c || restart) {
        this.anim.play(c, restart);
        this._curClip = c;
        this._clipName = name;
      }
    }
    get curClipName() { return this._clipName; }
    get animDone() { return this.anim.done; }
    /** 当前动画播放到第几帧（基于自身计时，用于精确判定） */
    frameAt(fps, frames, t) {
      const i = Math.floor(t * fps);
      return frames[Math.min(i, frames.length - 1)];
    }

    /* ---------- 状态机 ---------- */
    setState(s, dur) {
      this.state = s;
      this.stateT = 0;
      this.stateDur = dur || 0;
      this.onStateEnter(s);
    }
    onStateEnter() {}

    /* ---------- 判定框 ---------- */
    hurtbox() {
      const h = this.hurtH * this.squash;
      return { x: this.x - this.hurtW / 2, y: this.y - h, w: this.hurtW, h: h };
    }

    /** 生成一个攻击判定 */
    makeHit(o) {
      const facing = o.face === undefined ? this.face : o.face;
      const w = o.w, h = o.h;
      const cx = this.x + facing * o.ox;
      const cy = this.y - o.oy;
      const hb = { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
      const atk = {
        owner: this, team: this.team,
        box: hb, dmg: o.dmg, kb: o.kb || 0, kbY: o.kbY || 0,
        hitstop: o.hitstop === undefined ? 5 : o.hitstop,
        shake: o.shake || 3,
        stun: o.stun || .3, life: o.life || .1, t: 0,
        hitSet: new Set(),          // 已命中目标
        pierce: !!o.pierce,         // 是否穿透（不消失）
        onHit: o.onHit || null,
        type: o.type || 'slash',
        crit: !!o.crit,
        fromBehind: null,
        fx: o.fx || null,
      };
      this.activeHits.push(atk);
      return atk;
    }

    updateHits(dt, targets, onHitCb) {
      for (let i = this.activeHits.length - 1; i >= 0; i--) {
        const a = this.activeHits[i];
        a.t += dt;
        if (a.t > a.life) { this.activeHits.splice(i, 1); continue; }
        // 跟随施法者朝向的判定框
        if (a.follow !== false) {
          // 让判定框随实体移动（更符合动作游戏手感）
          const dx = this.x - a._lastX || 0;
          a.box.x += dx;
          a._lastX = this.x;
        }
        for (const t of targets) {
          if (!t || t.dead || t.remove) continue;
          if (t.invuln > 0) continue;
          if (a.hitSet.has(t)) continue;
          if (U.hit(a.box, t.hurtbox())) {
            a.hitSet.add(t);
            onHitCb(a, t);
            if (!a.pierce) { this.activeHits.splice(i, 1); break; }
          }
        }
      }
    }

    /* ---------- 物理 ---------- */
    physics(dt) {
      if (this.applyGravity) {
        this.vy += CFG.GRAVITY * dt;
        if (this.vy > CFG.MAX_FALL) this.vy = CFG.MAX_FALL;
      }
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.y >= CFG.GROUND_Y) {
        if (!this.onGround) this.onLand();
        this.y = CFG.GROUND_Y;
        this.vy = 0;
        this.onGround = true;
      } else this.onGround = false;
    }
    onLand() {}

    /* ---------- 通用更新 ---------- */
    baseUpdate(dt) {
      this.stateT += dt;
      this.anim.update(dt);
      if (this.invuln > 0) this.invuln -= dt;
      if (this.stunT > 0) this.stunT -= dt;
      if (this.hitstopT > 0) this.hitstopT -= dt;
      if (this.flashT > 0) this.flashT -= dt;
      if (this.tintT > 0) this.tintT -= dt;
      if (this.hpBarT > 0) this.hpBarT -= dt;
      if (this.squashT > 0) {
        this.squashT -= dt;
        if (this.squashT <= 0) this.squash = 1;
      }
    }

    squashTo(v, dur) { this.squash = v; this.squashT = dur || .12; }

    /* ---------- 绘制 ---------- */
    draw(ctx) {
      const s = RB.Assets.sheet(this.anim.clip ? this.anim.clip.key : null);
      if (!s) return;
      const fi = this.anim.frameIndex;
      this.drawSprite(ctx, s, fi);
    }

    /**
     * 朝向机制只有两个参数：
     *   face     — 逻辑朝向（+1 右 / -1 左），驱动物理、判定、特效位置等一切方向逻辑
     *   baseFace — 素材基线朝向（+1 素材画的是朝右 / -1 朝左），定义于各实体 _buildClips 的 BASE_FACE 表
     * 本 getter 是唯一合成点：flip = face × baseFace；所有绘制处只做"flip < 0 则镜像"这一种判定。
     */
    get spriteFlip() {
      const base = (this.anim.clip && this.anim.clip.baseFace) || 1;
      return this.face * base;
    }

    drawSprite(ctx, s, fi, extraAlpha) {
      const S = this.scale;
      const w = 192 * S, h = 192 * S;
      const dyOffset = (this.anim.clip && this.anim.clip.offsetY || 0) * S;
      const dx = this.x - w / 2;
      const dy = this.y - h + dyOffset;
      ctx.save();
      if (extraAlpha !== undefined) ctx.globalAlpha *= extraAlpha;
      // 受击白闪
      if (this.flashT > 0) {
        const k = this.flashT / .1;
        if (k > .5) ctx.filter = 'brightness(3.4) saturate(0)';
        else ctx.filter = 'brightness(1.9)';
      } else if (this.tintT > 0 && this.tintColor) {
        ctx.filter = this.tintColor;
      }
      // 唯一镜像判定：flip = 逻辑朝向 × 素材基线朝向，<0 即水平镜像
      if (this.spriteFlip < 0) {
        ctx.translate(this.x, this.y + dyOffset);
        ctx.scale(-1, 1);
        const col = fi % s.cols, r = Math.floor(fi / s.cols);
        const sh = 192 * S * this.squash;
        ctx.drawImage(s.img, col * 192, r * 192, 192, 192,
          -w / 2, -h + (h - sh), w, sh);
      } else {
        const col = fi % s.cols, r = Math.floor(fi / s.cols);
        const sh = 192 * S * this.squash;
        ctx.drawImage(s.img, col * 192, r * 192, 192, 192,
          dx, dy + (h - sh), w, sh);
      }
      ctx.restore();
    }

    /** 地面阴影 */
    drawShadow(ctx) {
      const a = U.clamp(1 - (CFG.GROUND_Y - this.y) / 460, 0, 1);
      if (a <= .02) return;
      const w = 62 * this.scale * this.shadowScale * (.55 + a * .45);
      const h = w * .26;
      ctx.save();
      ctx.globalAlpha = .5 * a;
      const g = ctx.createRadialGradient(this.x, CFG.GROUND_Y, 1, this.x, CFG.GROUND_Y, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,.72)');
      g.addColorStop(.7, 'rgba(0,0,0,.34)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(this.x, CFG.GROUND_Y, w / 2, h / 2, 0, 0, 6.2832);
      ctx.fill();
      ctx.restore();
    }

    /** 头顶血条（敌人用） */
    drawHpBar(ctx) {
      if (this.hpBarT <= 0 || this.dead) return;
      const w = 76, h = 5;
      const x = this.x - w / 2;
      const y = this.y - 178 * (this.scale / CFG.SCALE) - 16;
      const a = U.clamp(this.hpBarT, 0, 1);
      ctx.save();
      ctx.globalAlpha = a * .92;
      ctx.fillStyle = 'rgba(0,0,0,.72)';
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#c0202a';
      ctx.fillRect(x, y, w * U.clamp(this.hp / this.maxHp, 0, 1), h);
      ctx.fillStyle = 'rgba(255,140,140,.7)';
      ctx.fillRect(x, y, w * U.clamp(this.hp / this.maxHp, 0, 1), 1.5);
      ctx.restore();
    }

    /* ---------- 受击 ---------- */
    takeHit(atk, o) {
      o = o || {};
      // 背刺判定：攻击者必须位于目标的"背面"一侧。
      // 1) 符号是 -face：face 是正面朝向，背面在反方向。
      // 2) 另外要求真正越过目标身体半个身宽：只比中心点的话，两者重叠时（冲刺穿身、贴身）几像素的位移就会让 sign 乱跳。
      const dx = atk.owner.x - this.x;
      const fromBehind = U.sign(dx) === -this.face && Math.abs(dx) > this.hurtW * .5 + 6;

      let dmg = atk.dmg;
      if (fromBehind) dmg *= 1.5;
      if (atk.type === 'dash') dmg *= 1.5;   // 冲刺穿身（贯穿）加成，与背刺叠乘
      if (atk.crit) dmg *= 1.35; // 技能伤害加成
      dmg = Math.round(dmg);
      this.hp -= dmg;
      this.hpBarT = 3;
      this.flashT = .1;
      this.invuln = Math.max(this.invuln, o.invuln || .06);
      this.lastHitBy = atk.owner;

      const dir = U.sign(this.x - atk.owner.x) || -atk.owner.face;
      const kb = atk.kb * (fromBehind ? 1.25 : 1);
      if (!o.noKnockback) {
        this.vx = dir * kb;
        if (atk.kbY) { this.vy = -atk.kbY; this.onGround = false; }
      }
      this.onHurt(atk, dmg, fromBehind, dir);
      if (this.hp <= 0 && !this.dead) this.die(atk);
      return { dmg, fromBehind };
    }

    onHurt(atk, dmg, fromBehind, dir) {
      // 受击特效
      const hy = this.y - this.hurtH * .58 * this.squash;
      // 溅血带上冲击速度：攻击方位移 + 击退方向，冲得越猛血甩得越远
      const srcVx = atk.owner ? atk.owner.vx : 0;
      const srcVy = atk.owner ? atk.owner.vy : 0;
      // kbBoost：把本招的击退力度(atk.kb)换算成溅血加成
      //  - Math.min(atk.kb, 900)：封顶，避免 Boss 重击时血点甩的过远
      //  - fromBehind ? .5 : .35：背刺更猛(配合 1.5 倍伤害)，普通受击克制一点
      const kbBoost = Math.min(atk.kb || 0, 900) * (fromBehind ? .5 : .35);
      RB.Fx.blood(this.x, hy, dir, dmg > 26 ? 34 : 19, dmg > 26 ? 1.3 : 1, {
        vx: srcVx + dir * kbBoost,
        vy: srcVy * .6 - (atk.kbY || 0) * .3,
      });
      RB.Fx.sparks(this.x + dir * 10, hy, dmg > 26 ? 14 : 7, -dir * 0);
      RB.Fx.text(this.x + U.rand(-8, 8), hy - 30, String(dmg), {
        color: fromBehind ? '#ff5a4a' : (dmg > 26 ? '#ffd24a' : '#ffffff'),
        size: dmg > 26 ? 42 : 30,
        life: .9,
      });
      if (fromBehind) {
        RB.Fx.text(this.x, hy - 66, '背刺', { color: '#ff4a3a', size: 24, life: .8, vy: -70 });
      }
      RB.Fx.stop(atk.hitstop);
      RB.Fx.shake(atk.shake, .3);
      RB.Fx.screenFlash(dmg > 26 ? .22 : .1, '#ffffff');
      Snd.play(dmg > 26 ? 'hitbig' : 'hit', { vol: .8 });
      if (fromBehind) Snd.play('crit', { vol: .5 });
      RB.bus.emit('hit', { target: this, dmg, fromBehind });
    }

    die(atk) {
      this.dead = true;
      // dir: 死亡溅血方向——死者相对击杀者的位置符号(>0 右 / <0 左)
      const dir = U.sign(this.x - (atk ? atk.owner.x : 0)) || 1;
      RB.Fx.blood(this.x, this.y - 80, dir, 54, 1.6, {
        // 横向：击杀者自身位移 + 沿"远离击杀者"方向甩出的 160
        vx: (atk && atk.owner ? atk.owner.vx : 0) + dir * 160,
        // 纵向：固定向上扬 90，和vx合成斜向喷射
        vy: -90,
      });
      RB.Fx.shake(9, .5);
      Snd.play('die', { vol: .8 });
      RB.bus.emit('kill', { ent: this, by: atk ? atk.owner : null });
    }
  }

  /**
   * 投射物：会飞、会打、会回来的独立实体。继承 Entity 复用 clip/anim/drawSprite/makeHit/updateHits。
   * 不放进 world.enemies，只由 world.projectiles 驱动；team=1，每帧只对玩家判定。
   * 生命周期：out 去程判定 → back 折返纯归位 → catch 归位衔接 → remove。
   */
  class Projectile extends Entity {
    constructor(o) {
      o = o || {};
      super({ x: o.x, y: o.y, face: o.face || 1, scale: o.scale || CFG.SCALE, team: 1 });
      this.applyGravity = false;
      this.owner = o.owner;                 // 发射它的敌人：背刺/击退/击杀归属沿用
      this.dir = o.dir || 1;                // 锁定飞行方向，不追踪
      this.speed = o.speed || 600;
      this.maxDist = o.maxDist || 480;
      this.returnSpeed = o.returnSpeed || this.speed * 1.6;
      this.life = o.life || 2;
      this.returnOffX = o.returnOffX || 0;  // 归位点相对 owner 的水平偏移
      this.returnOffY = o.returnOffY || 0;
      this.catchTime = o.catchTime || .12;  // 归位衔接停顿
      this.pierce = !!o.pierce;
      this.returnHit = !!o.returnHit;       // 返程是否判定，默认关
      this.mirrorBack = !!o.mirrorBack;     // 返程水平镜像（剑尖转朝本体）
      this.returnSpent = false;
      this.sheet = o.sheet;
      this.baseFace = o.baseFace || 1;
      this.catchFrames = o.catchFrames || null;  // 归位衔接切竖剑帧立定（对齐 walk 自带剑）
      this.catchFps = o.catchFps || 10;
      this.hitFx = o.hitFx || null;        // 命中 soul 处爆发的剑光特效组
      this.trailFx = o.trailFx || null;    // 跟随飞剑飞行的剑气特效组
      this.trailStartDist = o.trailStartDist || 0;  // 飞出该距离后才铺拖尾，避免剑刚出生剑光糊在星芒身边
      this._trailList = [];
      this._trailStarted = false;
      // 本体动画协同：飞行期循环播御剑手势（手持续动），归位后播收势（剑竖回身前）再交还 idle
      this._flyAnim = o.ownerFly || null;    // {sheet, frames, fps}
      this._catchAnim = o.ownerCatch || null;
      this._flyStarted = false;
      this.hitCfg = o.hit || null;
      this.hitParams = o.hitParams || {};
      this.hasHit = false;
      this.phase = 'out';
      this.t = 0;
      this.startX = this.x;
      this.catchT = 0;
      this.blend = o.blend || 'source-over';
      this.z = o.z === undefined ? 54 : o.z;
      // 飞剑本体动画：不带剑的角色帧由 owner 播，剑由这枚投射物单独表现
      this.clip('fly', o.sheet, o.frames || [0], o.fps || 12, { loop: true, baseFace: o.baseFace });
      this.play('fly');
      // 本体动画接管：起手帧由 owner 的攻击 clip 播完，飞剑出手后由本投射物驱动手势循环
      if (this.owner && this._flyAnim) this._startOwnerFly();
    }

    /** 飞剑出手后，本体切到循环御剑手势（手持续动，不再定格残影手） */
    _startOwnerFly() {
      if (this._flyStarted || !this.owner || !this._flyAnim) return;
      this._flyStarted = true;
      const a = this._flyAnim;
      const base = (this.owner.anim.clip && this.owner.anim.clip.baseFace) || 1;
      this.owner.clip('projFly', a.sheet, a.frames, a.fps || 14, { loop: true, baseFace: base });
      this.owner.play('projFly', true);
    }

    /** 归位衔接：本体切到收势帧（剑竖回身前），播完再交还 idle，避免残影手瞬间切正常 */
    _startOwnerCatch() {
      if (!this.owner || !this._catchAnim) return;
      const a = this._catchAnim;
      const base = (this.owner.anim.clip && this.owner.anim.clip.baseFace) || 1;
      this.owner.clip('projCatch', a.sheet, a.frames, a.fps || 12, { loop: false, hold: 1, baseFace: base });
      this.owner.play('projCatch', true);
    }

    /** 飞出指定距离后才创建拖尾：剑刚出生时星芒身边干净，飞出去才铺剑气 */
    _ensureTrail() {
      if (this._trailStarted || !this.trailFx) return;
      const traveled = Math.abs(this.x - this.startX);
      if (traveled < this.trailStartDist) return;
      this._trailStarted = true;
      const Fx = RB.Fx;
      this.trailFx.forEach((f) => {
        const fx = new RB.SpriteFx(f.sheet, this.x, this.y, {
          frames: f.frames, fps: f.fps, scale: f.scale,
          blend: f.blend || 'lighter', z: f.z === undefined ? 53 : f.z,
          loop: true, flip: this.dir,
          follow: this, offX: f.offX || 0, offY: f.offY === undefined ? -96 : f.offY,
        });
        Fx.add(fx);
        this._trailList.push(fx);
      });
    }

    /** 命中 soul 时在玩家位置爆发剑光（不跟随，钉在命中点） */
    fireHitFx(target) {
      if (!this.hitFx || !target) return;
      const Fx = RB.Fx;
      // 去程朝 soul、返程朝本体，剑光方向跟着这一程的飞行方向
      const flip = this.phase === 'back' ? -this.dir : this.dir;
      this.hitFx.forEach((f) => {
        Fx.add(new RB.SpriteFx(f.sheet,
          target.x + (f.offX || 0) * flip,
          target.y + (f.offY === undefined ? -96 : f.offY), {
            frames: f.frames, fps: f.fps, scale: f.scale,
            blend: f.blend || 'lighter', z: f.z === undefined ? 56 : f.z,
            flip: flip * (f.baseFace === -1 ? -1 : 1), alpha: f.alpha, fadeOut: f.fadeOut,
          }));
      });
    }

    /** 返程时可选水平镜像：让剑尖掉头朝向本体，配合回旋/归位观感 */
    get spriteFlip() {
      const base = (this.anim.clip && this.anim.clip.baseFace) || 1;
      const f = this.face * base;
      return (this.mirrorBack && this.phase === 'back') ? -f : f;
    }

    /** 去程判定框：贴合飞剑，owner 指向发射者 */
    spawnHit() {
      const h = this.hitCfg;
      if (!h) return;
      const atk = this.makeHit({
        w: h.w, h: h.h, ox: h.ox || 0, oy: h.oy || 0,
        dmg: this.hitParams.dmg, kb: this.hitParams.kb || 0, kbY: this.hitParams.kbY || 0,
        hitstop: this.hitParams.hitstop, shake: this.hitParams.shake,
        stun: this.hitParams.stun, life: this.life,
        pierce: this.pierce, type: this.hitParams.type || 'enemy',
      });
      atk.owner = this.owner;   // 背刺/击退/击杀归属回到发射者
    }

    /** 命中玩家：非穿透则立刻折返 */
    onLanded() {
      this.hasHit = true;
      if (!this.pierce) this.turnBack();
    }

    turnBack() {
      if (this.phase !== 'out') return;
      this.phase = 'back';
      this.activeHits.length = 0;   // 去程判定清掉
      if (this.returnHit && !this.returnSpent) {   // 返程判定开关：飞回时重新出一次判定框
        this.returnSpent = true;
        this.spawnHit();
      }
    }

    update(dt, world) {
      if (this.remove) return;
      this.baseUpdate(dt);
      this.t += dt;
      if (this.phase === 'out') {
        this.x += this.dir * this.speed * dt;
        this._ensureTrail();   // 飞出 trailStartDist 后才铺剑气，刚出手时星芒身边干净
        const traveled = Math.abs(this.x - this.startX);
        if (traveled >= this.maxDist || this.t >= this.life) this.turnBack();
      } else if (this.phase === 'back') {
        // 飞回 owner 的归位点：锁定方向朝目标，返程更快
        const tx = this.owner ? this.owner.x + this.returnOffX * this.dir : this.startX;
        const ty = this.owner ? this.owner.y + this.returnOffY : this.startY || this.y;
        const dx = tx - this.x;
        const dy = ty - this.y;
        const dist = Math.hypot(dx, dy) || 1;
        const step = this.returnSpeed * dt;
        if (step >= dist) {
          this.x = tx; this.y = ty;
          this.phase = 'catch'; this.catchT = 0;
          // 归位衔接：飞剑切到竖直立剑帧立定（对齐 walk 自带剑）
          if (this.catchFrames && this.catchFrames.length) {
            this.clip('catch', this.sheet, this.catchFrames, this.catchFps, { loop: true, baseFace: this.baseFace });
            this.play('catch', true);
          }
        } else {
          this.x += dx / dist * step;
          this.y += dy / dist * step;
        }
      } else if (this.phase === 'catch') {
        this.catchT += dt;
        if (this.catchT >= this.catchTime) {
          // 飞剑立定结束：本体切到「剑竖回身前」收势帧接手，随后飞剑销毁；
          // 收势锁保证这段动画播完才回 idle，避免残影手瞬间切正常。
          this._startOwnerCatch();
          if (this.owner) this.owner._projRecoverT = this._catchAnim ? (this._catchAnim.frames.length / (this._catchAnim.fps || 12)) : 0;
          this.remove = true;
        }
      }
      // 出界清理
      if (world && world.bounds && (this.x < world.bounds[0] - 200 || this.x > world.bounds[1] + 200)) {
        this.remove = true;
      }
      // 飞剑销毁时，跟随它的拖尾特效一并结束，避免残留
      if (this.remove) this.kill();
    }

    /** 强制销毁：清掉跟随飞剑的拖尾特效 */
    kill() {
      this.remove = true;
      if (this._trailList.length) this._trailList.forEach((fx) => { fx.dead = true; });
    }

    /** 只对玩家判定：去程判定；返程判定只在 returnHit 开启时生效 */
    updatePlayerHits(dt, player, onHitCb) {
      if (this.phase !== 'out' && !(this.phase === 'back' && this.returnHit)) return;
      this.updateHits(dt, [player], onHitCb);
    }

    draw(ctx) {
      // drawSprite 不应用 blend；这里开一层混合绘制飞剑
      const s = RB.Assets.sheet(this.anim.clip ? this.anim.clip.key : null);
      if (!s) return;
      ctx.save();
      if (this.blend !== 'source-over') ctx.globalCompositeOperation = this.blend;
      this.drawSprite(ctx, s, this.anim.frameIndex);
      ctx.restore();
    }
  }

  RB.Entity = Entity;
  RB.Projectile = Projectile;
  RB.CFG = CFG;

})(window.RB);
