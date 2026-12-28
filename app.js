(() => {
  const DB = window.WIKI_DATA;
  const itemById = Object.fromEntries(DB.items.map(it => [it.id, it]));

  // Build reverse crafting lookup ("Used In")
  const usedInMap = {};
  for (const item of DB.items) {
    for (const rec of (item.recipes || [])) {
      for (const ing of rec.ingredients) {
        if (ing.type === 'mod') {
          if (!usedInMap[ing.id]) usedInMap[ing.id] = new Set();
          usedInMap[ing.id].add(item.id);
        }
      }
    }
  }

  // Automatic Winter / Christmas Season (December, January, February)
  // Reverts automatically on March 1st. Optional preview override: ?theme=winter or ?theme=default
  function detectWinterSeason() {
    try {
      const params = new URLSearchParams(window.location.search);
      const override = params.get('theme');
      if (override === 'winter') return true;
      if (override === 'default') return false;
    } catch (_) {}
    const month = new Date().getMonth(); // 11 = Dec, 0 = Jan, 1 = Feb
    return month === 11 || month === 0 || month === 1;
  }

  const isWinterTheme = detectWinterSeason();
  document.documentElement.classList.toggle('winter-theme', isWinterTheme);

  function buildBannerImgHtml(defaultSrc, winterSrc, alt, className, lazy = false) {
    const cls = className ? ` class="${className}"` : '';
    const lz = lazy ? ' loading="lazy"' : '';
    if (!isWinterTheme || !winterSrc) {
      return `<img src="${defaultSrc}" alt="${esc(alt)}"${cls}${lz} />`;
    }
    const jpgFallback = winterSrc.replace(/\.png$/i, '.jpg');
    return `<img src="${winterSrc}" alt="${esc(alt)}"${cls}${lz} onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${jpgFallback}';}else if(this.dataset.fb==='1'){this.dataset.fb='2';this.src='${defaultSrc}';}" />`;
  }

  // State
  let lang = localStorage.getItem('gwyndolin_wiki_lang') || 'en';
  if (!['en', 'ru', 'es', 'zh'].includes(lang)) lang = 'en';
  let activeTab = 'home';
  let activeItemCat = 'all';
  let activeWeaponSub = 'All';
  let activeLoreKey = 'LastKnightLetter';
  let activeAnorNpc = 'gwyndolin'; // 'gwyndolin' | 'merchant'
  let activeMerchantTab = 'weapons'; // 'weapons' | 'magic' | 'consumables'
  let searchQuery = '';
  let allSpoilersOpen = false;
  const openSpoilers = new Set();

  // Gallery state (auto-synced from assets/gallery/ via GitHub API + local cache)
  let galleryState = 'idle'; // 'idle' | 'loading' | 'ready' | 'error'
  let galleryItems = [];
  let activeGalleryFolder = 'all';
  let lightboxIndex = -1;
  let lightboxList = [];

  // DOM refs
  const appRoot = document.getElementById('appRoot');
  const searchInput = document.getElementById('globalSearch');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const modal = document.getElementById('itemModal');
  const modalBody = document.getElementById('modalBody');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const lightbox = document.getElementById('galleryLightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxMeta = document.getElementById('lightboxMeta');
  const lightboxDownloadBtn = document.getElementById('lightboxDownloadBtn');
  const lightboxOpenRaw = document.getElementById('lightboxOpenRaw');
  const lightboxCloseBtn = document.getElementById('lightboxCloseBtn');
  const lightboxPrevBtn = document.getElementById('lightboxPrevBtn');
  const lightboxNextBtn = document.getElementById('lightboxNextBtn');

  const T = () => DB.ui[lang] || DB.ui.en;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

  // Convert Terraria [c/HEX:text] tags to styled spans
  function formatTerrariaText(str) {
    if (!str) return '';
    return esc(str).replace(/\[c\/([0-9A-Fa-f]{6}):([^\]]+)\]/g, (_, hex, text) =>
      `<span style="color:#${hex}">${text}</span>`
    );
  }

  function stripTerrariaTags(str) {
    return String(str || '').replace(/\[c\/[0-9A-Fa-f]{6}:([^\]]+)\]/g, '$1');
  }

  function formatCoins(priceArr) {
    if (!priceArr) return '';
    const [p, g, s, c] = priceArr;
    const labels = {
      en: ['p', 'g', 's', 'c'],
      ru: ['пл.', 'зол.', 'сер.', 'мед.'],
      es: ['p', 'o', 'p', 'c'],
      zh: ['铂', '金', '银', '铜']
    }[lang] || ['p', 'g', 's', 'c'];
    const parts = [];
    if (p) parts.push(`<span class="coin-p">${p} ${labels[0]}</span>`);
    if (g) parts.push(`<span class="coin-g">${g} ${labels[1]}</span>`);
    if (s) parts.push(`<span class="coin-s">${s} ${labels[2]}</span>`);
    if (c) parts.push(`<span class="coin-c">${c} ${labels[3]}</span>`);
    return parts.join(' ');
  }

  function getVanillaName(id, isGroup = false) {
    const key = isGroup ? `group:${id}` : id;
    const entry = DB.vanillaNames[key];
    return entry ? (entry[lang] || entry.en) : id;
  }

  function getTileName(tileId) {
    const entry = DB.tileNames[tileId || 'None'];
    return entry ? (entry[lang] || entry.en) : tileId;
  }

  function renderItemSpriteHtml(item, large = false) {
    if (item.stats && item.stats.animatedFrames === 3) {
      return `<div class="sprite-anim-3 pixel" style="background-image:url('${item.sprite}')" title="${esc(item.names[lang])}"></div>`;
    }
    return `<img src="${item.sprite}" alt="${esc(item.names[lang])}" class="pixel" loading="lazy" />`;
  }

  function renderMiniSpriteHtml(item, size = 24) {
    if (item.stats && item.stats.animatedFrames === 3) {
      return `<span class="sprite-anim-3 pixel" style="width:${size}px;height:${size}px;background-image:url('${item.sprite}')" aria-hidden="true"></span>`;
    }
    return `<img src="${item.sprite}" class="pixel" alt="" />`;
  }

  function renderNpcCropHtml(src, crop, maxW = 175, maxH = 165) {
    const attrs = crop.frames
      ? `data-frames="${crop.frames}" data-frame="${crop.frame || 0}"`
      : `data-fw="${crop.fw}" data-fh="${crop.fh}" data-y="${crop.y || 0}"`;
    return `<div class="npc-crop" ${attrs} data-maxw="${maxW}" data-maxh="${maxH}"><img src="${src}" class="pixel" alt="" /></div>`;
  }

  // ==========================================================================
  // ANIMATED NPC, BOSS & KNIGHT WEAPON SHOWCASE ENGINE (v4.2)
  // Mirrors KnightWeaponVisuals.cs, PontiffSulyvahn.cs, AldrichBoss.cs & Gwyndolin.cs
  // Auto-scans exact non-transparent pixel bounds so every character stands
  // squarely on their pedestal with zero floating or off-center drift.
  // ==========================================================================
  const spriteImgCache = new Map();
  const sheetBoundsCache = new Map();
  let activeNpcAnimRaf = null;
  let activeNpcStages = [];

  function getCachedSprite(src, fallbackSrc = null) {
    if (!src) return null;
    const key = fallbackSrc ? `${src}||${fallbackSrc}` : src;
    let entry = spriteImgCache.get(key);
    if (entry) return entry;

    const img = new Image();
    entry = { img, loaded: false, failed: false };
    img.onload = () => {
      entry.loaded = true;
      entry.failed = false;
    };
    img.onerror = () => {
      if (fallbackSrc && img.dataset.usedFallback !== '1') {
        img.dataset.usedFallback = '1';
        img.src = fallbackSrc;
      } else {
        entry.failed = true;
      }
    };
    img.src = src;
    spriteImgCache.set(key, entry);
    return entry;
  }

  function getWalkBounds(img, cacheKey, frames, getRectFn, fallback) {
    if (sheetBoundsCache.has(cacheKey)) return sheetBoundsCache.get(cacheKey);

    try {
      const c = document.createElement('canvas');
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) throw new Error('no 2d ctx');

      let uMinX = Infinity;
      let uMaxX = -Infinity;
      let uMinY = Infinity;
      let uMaxY = -Infinity;
      const perFrameBottom = {};

      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const r = getRectFn(f);
        if (r.sw <= 0 || r.sh <= 0) continue;
        if (c.width !== r.sw || c.height !== r.sh) {
          c.width = r.sw;
          c.height = r.sh;
        } else {
          g.clearRect(0, 0, r.sw, r.sh);
        }
        g.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
        const data = g.getImageData(0, 0, r.sw, r.sh).data;

        let minX = r.sw;
        let maxX = -1;
        let minY = r.sh;
        let maxY = -1;

        for (let y = 0; y < r.sh; y++) {
          const rowOff = y * r.sw * 4;
          for (let x = 0; x < r.sw; x++) {
            if (data[rowOff + x * 4 + 3] > 20) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (maxX >= minX && maxY >= minY) {
          if (minX < uMinX) uMinX = minX;
          if (maxX > uMaxX) uMaxX = maxX;
          if (minY < uMinY) uMinY = minY;
          if (maxY > uMaxY) uMaxY = maxY;
          perFrameBottom[f] = maxY + 1;
        }
      }

      if (uMaxX >= uMinX && uMaxY >= uMinY) {
        const res = {
          minX: uMinX,
          maxX: uMaxX,
          minY: uMinY,
          maxY: uMaxY,
          contentW: uMaxX - uMinX + 1,
          contentH: uMaxY - uMinY + 1,
          centerX: (uMinX + uMaxX + 1) * 0.5,
          bottomY: uMaxY + 1,
          perFrameBottom
        };
        sheetBoundsCache.set(cacheKey, res);
        return res;
      }
    } catch (_) {
      // Safe fallback when opened locally via file:// (canvas taint restriction)
    }

    sheetBoundsCache.set(cacheKey, fallback);
    return fallback;
  }

  function drawPedestal(ctx, cx, floorY, rx, ry, theme) {
    const palettes = {
      dark: {
        glow: 'rgba(235, 55, 42, 0.34)',
        rim: 'rgba(235, 92, 68, 0.62)',
        inner: 'rgba(255, 175, 130, 0.20)',
        top: 'rgba(42, 22, 30, 0.92)',
        bot: 'rgba(14, 7, 14, 0.96)'
      },
      abyss: {
        glow: 'rgba(155, 58, 255, 0.38)',
        rim: 'rgba(175, 110, 255, 0.65)',
        inner: 'rgba(115, 225, 255, 0.22)',
        top: 'rgba(34, 18, 56, 0.92)',
        bot: 'rgba(10, 6, 22, 0.96)'
      },
      gold: {
        glow: 'rgba(238, 198, 102, 0.32)',
        rim: 'rgba(242, 210, 126, 0.68)',
        inner: 'rgba(255, 240, 190, 0.24)',
        top: 'rgba(40, 34, 52, 0.90)',
        bot: 'rgba(14, 12, 26, 0.96)'
      },
      silver: {
        glow: 'rgba(135, 198, 255, 0.30)',
        rim: 'rgba(182, 220, 255, 0.62)',
        inner: 'rgba(230, 244, 255, 0.22)',
        top: 'rgba(28, 36, 58, 0.90)',
        bot: 'rgba(10, 14, 28, 0.96)'
      },
      pontiff: {
        glow: 'rgba(150, 110, 235, 0.34)',
        rim: 'rgba(225, 185, 110, 0.62)',
        inner: 'rgba(145, 205, 255, 0.22)',
        top: 'rgba(34, 26, 52, 0.92)',
        bot: 'rgba(11, 9, 22, 0.96)'
      }
    };
    const pal = palettes[theme] || palettes.silver;

    ctx.save();

    // 1. Soft atmospheric under-glow
    const glowGrad = ctx.createRadialGradient(cx, floorY + 2, 2, cx, floorY + 2, rx * 1.25);
    glowGrad.addColorStop(0, pal.glow);
    glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 2, rx * 1.25, ry * 1.65, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Sculpted stone pedestal disc
    const discGrad = ctx.createLinearGradient(cx, floorY - ry, cx, floorY + ry + 3);
    discGrad.addColorStop(0, pal.top);
    discGrad.addColorStop(1, pal.bot);
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer metallic/runic rim
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle inner highlight ring
    ctx.strokeStyle = pal.inner;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 1.5, rx * 0.78, ry * 0.68, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 3. Grounded contact shadow directly beneath the feet
    const shGrad = ctx.createRadialGradient(cx, floorY + 1, 1, cx, floorY + 1, rx * 0.68);
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
    shGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 1, rx * 0.68, ry * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function stopNpcStageAnimators() {
    if (activeNpcAnimRaf) {
      cancelAnimationFrame(activeNpcAnimRaf);
      activeNpcAnimRaf = null;
    }
    activeNpcStages = [];
  }

  function getKnightWeaponList(entityId) {
    const p = DB.meta.knightProjectiles || {};
    const labels = T().knightWeapons || {};
    if (entityId === 'DarkKnight') {
      return [
        {
          kind: 'diagonal',
          src: p.darkSword || 'assets/sprites/projectiles/DarkKnightSwordProj.png',
          hiltInset: 12,
          targetSide: 48,
          idleAngle: (dir) => -Math.PI / 2 + 0.16 * dir,
          label: labels.darkSword || 'Black Knight Sword'
        },
        {
          kind: 'diagonal',
          src: p.darkGlaive || 'assets/sprites/projectiles/DarkKnightGlaiveProj.png',
          hiltInset: 16,
          targetSide: 62,
          idleAngle: (dir) => -Math.PI / 2 - 0.56 * dir,
          label: labels.darkGlaive || 'Black Knight Glaive'
        },
        {
          kind: 'diagonal',
          src: p.darkGreatsword || 'assets/sprites/projectiles/DarkKnightGreatswordProj.png',
          hiltInset: 16,
          targetSide: 68,
          idleAngle: (dir) => -Math.PI / 2 - 0.68 * dir,
          label: labels.darkGreatsword || 'Ultra Greatsword'
        },
        {
          kind: 'diagonal',
          src: p.darkAxe || 'assets/sprites/projectiles/DarkKnightAxeProj.png',
          hiltInset: 16,
          targetSide: 60,
          idleAngle: (dir) => -Math.PI / 2 - 0.64 * dir,
          label: labels.darkAxe || 'Black Knight Axe'
        }
      ];
    }
    return [
      {
        kind: 'diagonal',
        src: p.silverSword || 'assets/sprites/projectiles/SilverKnightSwordProj.png',
        hiltInset: 10,
        targetSide: 44,
        idleAngle: (dir) => -Math.PI / 2 + 0.16 * dir,
        label: labels.silverSword || 'Straight Sword'
      },
      {
        kind: 'diagonal',
        src: p.silverAxe || 'assets/sprites/projectiles/SilverKnightAxeProj.png',
        hiltInset: 14,
        targetSide: 58,
        idleAngle: (dir) => -Math.PI / 2 - 0.64 * dir,
        label: labels.silverAxe || 'Silver Greataxe'
      },
      {
        kind: 'greatbow',
        src: p.greatbow || 'assets/sprites/projectiles/DragonslayerBowHoldProj.png',
        bowScale: 0.62,
        idleAngle: (dir) => (dir === 1 ? 0.22 : Math.PI - 0.22),
        label: labels.greatbow || 'Dragonslayer Greatbow'
      }
    ];
  }

  function drawKnightWeaponOnCanvas(ctx, weapon, handX, handY, dir, npcScale) {
    const entry = getCachedSprite(weapon.src);
    if (!entry || !entry.loaded) return;
    const tex = entry.img;
    const texW = tex.naturalWidth;
    const texH = tex.naturalHeight;
    if (!texW || !texH) return;

    if (weapon.kind === 'greatbow') {
      const bowScale = (weapon.bowScale || 0.62) * npcScale;
      const bowAngle = weapon.idleAngle(dir);
      const flipVert = dir === -1;
      const originX = 14;
      const originY = 60;
      const fwdX = Math.cos(bowAngle);
      const fwdY = Math.sin(bowAngle);
      const perpX = -fwdY;
      const perpY = fwdX;

      const gripForwardOffset = Math.max(8, (texW - 4) - originX);
      const drawPosX = handX - fwdX * (gripForwardOffset * bowScale);
      const drawPosY = handY - fwdY * (gripForwardOffset * bowScale);

      // 1. Dark iron bowstring (exact geometry from KnightWeaponVisuals.DrawDragonslayerGreatbow)
      const topX = drawPosX - fwdX * (10 * bowScale) - perpX * (54 * bowScale);
      const topY = drawPosY - fwdY * (10 * bowScale) - perpY * (54 * bowScale);
      const botX = drawPosX - fwdX * (10 * bowScale) + perpX * (54 * bowScale);
      const botY = drawPosY - fwdY * (10 * bowScale) + perpY * (54 * bowScale);

      ctx.save();
      ctx.strokeStyle = 'rgba(130, 138, 156, 0.9)';
      ctx.lineWidth = Math.max(1.5, 2 * bowScale);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(botX, botY);
      ctx.stroke();
      ctx.restore();

      // 2. Greatbow sprite
      ctx.save();
      ctx.translate(drawPosX, drawPosY);
      ctx.rotate(bowAngle);
      ctx.scale(bowScale, bowScale);
      if (flipVert) {
        ctx.translate(-originX, -originY);
        ctx.translate(0, texH);
        ctx.scale(1, -1);
        ctx.drawImage(tex, 0, 0);
      } else {
        ctx.drawImage(tex, -originX, -originY);
      }
      ctx.restore();
      return;
    }

    // Diagonal melee weapon (exact math from KnightWeaponVisuals.DrawDiagonalWeapon)
    const longest = Math.max(1, Math.max(texW, texH));
    const baseScale = Math.max(0.35, Math.min(1.15, weapon.targetSide / longest)) * npcScale;
    const flipSprite = dir === -1;
    const clampedInsetX = Math.min(weapon.hiltInset, texW * 0.4);
    const clampedInsetY = Math.min(weapon.hiltInset, texH * 0.4);
    const originX = flipSprite ? (texW - clampedInsetX) : clampedInsetX;
    const originY = texH - clampedInsetY;
    const bladeAngle = weapon.idleAngle(dir);
    const drawRotation = bladeAngle + (flipSprite ? (Math.PI - Math.PI / 4) : (Math.PI / 4));

    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(drawRotation);
    ctx.scale(baseScale, baseScale);
    if (flipSprite) {
      ctx.translate(-originX, -originY);
      ctx.translate(texW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(tex, 0, 0);
    } else {
      ctx.drawImage(tex, -originX, -originY);
    }
    ctx.restore();
  }

  function drawStageFrame(ctx, img, sx, sy, sw, sh, cx, cy, scale, flipH) {
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.save();
    ctx.translate(cx, cy);
    if (flipH) ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, sw, sh, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  }

  function renderAnimatedStage(stage, nowMs) {
    const { ctx, type, width, height } = stage;
    const entry = stage.spriteEntry;
    if (!entry || !entry.loaded) return;

    const img = entry.img;
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (!nw || !nh) return;

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;

    const dir = stage.dir || 1;
    const flipH = dir === 1; // All base NPC/Boss sprite sheets face LEFT; flipH faces RIGHT

    if (type === 'PontiffSulyvahn') {
      const fw = 380;
      const fh = 266;
      const stepY = 267;
      const walkFrames = [0, 1, 2];
      const frame = stage.reducedMotion ? 1 : walkFrames[Math.floor(nowMs / 190) % walkFrames.length];
      const sy = 1 + frame * stepY;

      const bounds = getWalkBounds(
        img,
        `Pontiff:${img.src}`,
        walkFrames,
        (f) => ({ sx: 0, sy: 1 + f * stepY, sw: fw, sh: fh }),
        { contentW: 215, contentH: 230, centerX: 190, bottomY: 252, perFrameBottom: { 0: 252, 1: 252, 2: 252 } }
      );

      const floorY = height - 22;
      drawPedestal(ctx, width * 0.5, floorY, 68, 10, 'pontiff');

      const scale = Math.min((width - 26) / bounds.contentW, (floorY - 14) / bounds.contentH);
      const frameBot = bounds.perFrameBottom[frame] || bounds.bottomY;
      const cx = width * 0.5 + (flipH ? 1 : -1) * (bounds.centerX - fw * 0.5) * scale;
      const cy = (floorY + 1) - (frameBot - fh * 0.5) * scale;

      drawStageFrame(ctx, img, 0, sy, fw, fh, cx, cy, scale, flipH);
      return;
    }

    if (type === 'AldrichBoss') {
      const fw = 600;
      const fh = 272;
      const stepY = 273;
      const walkFrames = [1, 2, 3, 4];
      const frame = stage.reducedMotion ? 1 : walkFrames[Math.floor(nowMs / 155) % walkFrames.length];
      const sy = 1 + frame * stepY;

      const bounds = getWalkBounds(
        img,
        `Aldrich:${img.src}`,
        walkFrames,
        (f) => ({ sx: 0, sy: 1 + f * stepY, sw: fw, sh: fh }),
        { contentW: 410, contentH: 205, centerX: 255, bottomY: 244, perFrameBottom: { 1: 244, 2: 244, 3: 244, 4: 244 } }
      );

      const floorY = height - 22;
      drawPedestal(ctx, width * 0.5, floorY, 82, 11, 'abyss');

      const scale = Math.min((width - 20) / bounds.contentW, (floorY - 24) / bounds.contentH);
      const frameBot = bounds.perFrameBottom[frame] || bounds.bottomY;
      const cx = width * 0.5 + (flipH ? 1 : -1) * (bounds.centerX - fw * 0.5) * scale;
      const cy = (floorY + 3) - (frameBot - fh * 0.5) * scale;

      drawStageFrame(ctx, img, 0, sy, fw, fh, cx, cy, scale, flipH);
      return;
    }

    if (type === 'Gwyndolin') {
      const frameCount = 25;
      const fw = nw;
      const fh = Math.floor(nh / frameCount);
      const walkFrames = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
      const frame = stage.reducedMotion ? 0 : walkFrames[Math.floor(nowMs / 95) % walkFrames.length];
      const sy = frame * fh;

      const bounds = getWalkBounds(
        img,
        `Gwyndolin:${img.src}`,
        walkFrames,
        (f) => ({ sx: 0, sy: f * fh, sw: fw, sh: fh }),
        { contentW: fw * 0.9, contentH: fh * 0.92, centerX: fw * 0.5, bottomY: fh - 1, perFrameBottom: {} }
      );

      const floorY = height - 26;
      drawPedestal(ctx, width * 0.5, floorY, 34, 6, 'gold');

      const scale = Math.min((width - 18) / bounds.contentW, (floorY - 7) / bounds.contentH);
      const cx = width * 0.5 + (flipH ? 1 : -1) * (bounds.centerX - fw * 0.5) * scale;
      const cy = (floorY + 1) - (bounds.bottomY - fh * 0.5) * scale;

      drawStageFrame(ctx, img, 0, sy, fw, fh, cx, cy, scale, flipH);
      return;
    }

    if (type === 'UndeadMerchant') {
      const frameCount = 20;
      const fw = nw;
      const fh = Math.floor(nh / frameCount);
      const walkCycle = [4, 2, 5, 8, 10, 11, 9, 7];
      // Toggle pose automatically every 4.5s (unless user pinned pose by clicking)
      const sitting = stage.merchantPose === 'sit'
        ? true
        : (stage.merchantPose === 'walk' ? false : (Math.floor(nowMs / 4500) % 2 === 1));

      let frame;
      if (stage.reducedMotion || sitting) {
        // Cross-legged sitting pose (frames 16-17 with blink!)
        frame = (Math.floor(nowMs / 120) % 24 === 23) ? 17 : 16;
      } else {
        frame = walkCycle[Math.floor(nowMs / 115) % walkCycle.length];
      }
      const sy = frame * fh;

      const bounds = getWalkBounds(
        img,
        `UndeadMerchant:${img.src}`,
        [0, 2, 5, 8, 10, 16],
        (f) => ({ sx: 0, sy: f * fh, sw: fw, sh: fh }),
        { contentW: 36, contentH: 42, centerX: 25, bottomY: 53, perFrameBottom: {} }
      );

      const floorY = height - 24;
      drawPedestal(ctx, width * 0.5, floorY, 34, 6, 'dark');

      const scale = Math.min((width - 18) / bounds.contentW, (floorY - 10) / bounds.contentH);
      const frameBot = bounds.perFrameBottom[frame] || bounds.bottomY;
      const cx = width * 0.5 + (flipH ? 1 : -1) * (bounds.centerX - fw * 0.5) * scale;
      const cy = (floorY + 1) - (frameBot - fh * 0.5) * scale;

      drawStageFrame(ctx, img, 0, sy, fw, fh, cx, cy, scale, flipH);
      return;
    }

    if (stage.isKnight) {
      const frameCount = 14;
      const fw = nw;
      const fh = Math.floor(nh / frameCount);
      const walkFrames = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      const frame = stage.reducedMotion ? 0 : walkFrames[Math.floor(nowMs / (type === 'DarkKnight' ? 120 : 105)) % walkFrames.length];
      const sy = frame * fh;

      // Cycle weapon every 3000ms (unless reduced motion; click always swaps!)
      if (!stage.reducedMotion && nowMs - stage.lastSwapMs >= 3000) {
        stage.lastSwapMs = nowMs;
        stage.weaponIdx = (stage.weaponIdx + 1) % stage.weapons.length;
        stage.swapFlashUntil = nowMs + 280;
        stage.updateLabel();
      }

      const bounds = getWalkBounds(
        img,
        `Knight:${type}:${img.src}`,
        walkFrames,
        (f) => ({ sx: 0, sy: f * fh, sw: fw, sh: fh }),
        { contentW: fw * 0.85, contentH: fh * 0.92, centerX: fw * 0.5, bottomY: fh - 1, perFrameBottom: {} }
      );

      const floorY = height - 46;
      const pedestalTheme = type === 'DarkKnight' ? 'dark' : (type === 'SilverKnightGuard' ? 'gold' : 'silver');
      drawPedestal(ctx, width * 0.5, floorY, 54, 9, pedestalTheme);

      // Fit knight + tall shoulder weapons cleanly above floorY without clipping at top
      const npcScale = Math.min((width - 26) / 106, (floorY - 12) / 80);
      const cx = width * 0.5 + (flipH ? 1 : -1) * (bounds.centerX - fw * 0.5) * npcScale;
      const cy = (floorY + 1) - (bounds.bottomY - fh * 0.5) * npcScale;

      // Exact KnightWeaponVisuals.GetHandScreenPosition math anchored to (cx, cy)
      const halfW = fw * 0.5;
      const halfH = fh * 0.5;
      const rawOffsetX = 9 - halfW;
      let offsetX = (dir === 1) ? -rawOffsetX : rawOffsetX;
      let offsetY = 37 - halfH;

      if (frame >= 1 && frame <= 12) {
        const walkPhase = ((frame - 1) / 12) * Math.PI * 2;
        offsetY += Math.sin(walkPhase * 2) * 1.35;
        offsetX += Math.sin(walkPhase) * 1.15 * dir;
      }

      const handX = cx + offsetX * npcScale;
      const handY = cy + offsetY * npcScale;

      const activeWeapon = stage.weapons[stage.weaponIdx];

      // 1. Weapon behind body (exact game Z-order during walking!)
      if (activeWeapon) {
        drawKnightWeaponOnCanvas(ctx, activeWeapon, handX, handY, dir, npcScale);
      }

      // 2. Knight body planted squarely on the pedestal
      drawStageFrame(ctx, img, 0, sy, fw, fh, cx, cy, npcScale, flipH);

      // 3. Dark Knight subtle glowing crimson visor eye (EyeOffsetX = 4, EyeOffsetY = -5)
      if (type === 'DarkKnight') {
        const eyeX = cx + dir * 4 * npcScale;
        const eyeY = cy - 5 * npcScale;
        const pulse = 0.85 + Math.sin(nowMs * 0.006) * 0.15;
        const eyeRad = 4.4 * npcScale * pulse;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const eyeGrad = ctx.createRadialGradient(eyeX, eyeY, 0.4, eyeX, eyeY, eyeRad);
        eyeGrad.addColorStop(0, 'rgba(255, 205, 170, 0.92)');
        eyeGrad.addColorStop(0.38, 'rgba(255, 32, 28, 0.72)');
        eyeGrad.addColorStop(1, 'rgba(255, 20, 20, 0)');
        ctx.fillStyle = eyeGrad;
        ctx.beginPath();
        ctx.arc(eyeX, eyeY, eyeRad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Subtle sparkle glint when weapon swaps
      if (nowMs < stage.swapFlashUntil) {
        const t = 1 - (stage.swapFlashUntil - nowMs) / 280;
        const alpha = Math.sin(t * Math.PI);
        const rad = (10 + t * 18) * npcScale;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(handX, handY, 1, handX, handY, rad);
        if (type === 'DarkKnight') {
          g.addColorStop(0, `rgba(255, 220, 160, ${(0.85 * alpha).toFixed(3)})`);
          g.addColorStop(0.45, `rgba(255, 65, 35, ${(0.55 * alpha).toFixed(3)})`);
          g.addColorStop(1, 'rgba(255, 40, 20, 0)');
        } else {
          g.addColorStop(0, `rgba(255, 248, 220, ${(0.85 * alpha).toFixed(3)})`);
          g.addColorStop(0.45, `rgba(145, 215, 255, ${(0.55 * alpha).toFixed(3)})`);
          g.addColorStop(1, 'rgba(120, 195, 255, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(handX, handY, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function initNpcStageAnimators() {
    stopNpcStageAnimators();
    const canvases = document.querySelectorAll('canvas.npc-anim-canvas');
    if (!canvases.length) return;

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = performance.now();

    canvases.forEach((canvas) => {
      const type = canvas.dataset.npcAnim;
      const src = canvas.dataset.src;
      const fallbackSrc = canvas.dataset.fallback || null;
      const width = Number(canvas.dataset.w) || canvas.clientWidth || 200;
      const height = Number(canvas.dataset.h) || canvas.clientHeight || 195;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isKnight = type === 'SilverKnight' || type === 'SilverKnightGuard' || type === 'DarkKnight';
      const weapons = isKnight ? getKnightWeaponList(type) : [];
      weapons.forEach(w => getCachedSprite(w.src));

      const startWeaponIdx = Number(canvas.dataset.startWeapon) || 0;
      const labelEl = canvas.parentElement?.querySelector('.stage-weapon-tag') || null;

      const stage = {
        canvas,
        ctx,
        type,
        width,
        height,
        dir: 1,
        isKnight,
        weapons,
        weaponIdx: isKnight ? (startWeaponIdx % weapons.length) : 0,
        lastSwapMs: now,
        swapFlashUntil: 0,
        reducedMotion,
        spriteEntry: getCachedSprite(src, fallbackSrc),
        updateLabel() {
          if (!labelEl || !weapons.length) return;
          labelEl.textContent = weapons[this.weaponIdx].label;
          labelEl.classList.add('tag-swap-flash');
          setTimeout(() => labelEl.classList.remove('tag-swap-flash'), 260);
        }
      };

      if (labelEl && weapons.length) {
        labelEl.textContent = weapons[stage.weaponIdx].label;
      }

      // Click interaction: knights switch weapon immediately; bosses & Gwyndolin flip facing direction!
      const container = canvas.parentElement;
      if (container) {
        container.onclick = () => {
          if (stage.isKnight && stage.weapons.length) {
            stage.weaponIdx = (stage.weaponIdx + 1) % stage.weapons.length;
            stage.lastSwapMs = performance.now();
            stage.swapFlashUntil = stage.lastSwapMs + 280;
            stage.updateLabel();
          } else if (stage.type === 'UndeadMerchant') {
            stage.merchantPose = stage.merchantPose === 'sit' ? 'walk' : 'sit';
          } else {
            stage.dir = -stage.dir;
          }
        };
      }

      activeNpcStages.push(stage);
    });

    function frameLoop(ts) {
      if (!activeNpcStages.length) {
        activeNpcAnimRaf = null;
        return;
      }
      if (!document.hidden) {
        for (let i = 0; i < activeNpcStages.length; i++) {
          renderAnimatedStage(activeNpcStages[i], ts);
        }
      }
      activeNpcAnimRaf = requestAnimationFrame(frameLoop);
    }

    activeNpcAnimRaf = requestAnimationFrame(frameLoop);
  }


  // ==========================================================================
  // RENDERERS PER TAB
  // ==========================================================================
  function renderHome() {
    const t = T();
    const weaponCount = DB.items.filter(i => i.category === 'weapon').length;
    return `
      <section class="darkmoon-panel hero-box">
        <div>
          <blockquote class="hero-quote">${esc(t.heroQuote)}</blockquote>
          <h1 class="hero-title">${esc(t.heroTitle)}</h1>
          <p class="hero-desc">${esc(t.heroDesc)}</p>
          <div class="hero-actions">
            <button class="btn btn-gold" id="heroStoryBtn">📖 ${esc(t.btnStartStory)}</button>
            <button class="btn btn-outline" data-goto-tab="gallery">🖼️ ${esc(t.btnGallery || t.navGallery || 'Gallery')}</button>
            <a class="btn btn-outline" href="${DB.meta.steamUrl}" target="_blank" rel="noopener">🎮 ${esc(t.btnSteam)}</a>
            <a class="btn btn-outline" href="${DB.meta.donateUrl}" target="_blank" rel="noopener">☕ ${esc(t.btnDonate)}</a>
          </div>
        </div>
        <div class="hero-banner-wrap">
          ${buildBannerImgHtml(DB.meta.banners.hero, DB.meta.banners.heroWinter || "assets/banners/image_crs.png", "Gwyndolin Story Remake Banner", "hero-banner", false)}
        </div>
      </section>

      ${(isWinterTheme && t.winterEventBadge) ? `
        <div class="boss-summon" style="margin-bottom:22px;">
          <strong>${esc(t.winterEventBadge)}:</strong> ${esc(t.winterEventText || '')}
        </div>
      ` : ''}

      <section class="stats-grid">
        <div class="stat-card"><div class="stat-val">${DB.items.length}</div><div class="stat-lbl">${esc(t.statItems)}</div></div>
        <div class="stat-card"><div class="stat-val">${weaponCount}</div><div class="stat-lbl">${esc(t.statWeapons)}</div></div>
        <div class="stat-card"><div class="stat-val">${DB.armorSets.length}</div><div class="stat-lbl">${esc(t.statArmor)}</div></div>
        <div class="stat-card"><div class="stat-val">${DB.bosses.length}</div><div class="stat-lbl">${esc(t.statBosses)}</div></div>
        <div class="stat-card"><div class="stat-val">${DB.shop.length + ((DB.undeadMerchant?.shops?.weapons?.length || 0) + (DB.undeadMerchant?.shops?.magic?.length || 0) + (DB.undeadMerchant?.shops?.consumables?.length || 0))}</div><div class="stat-lbl">${esc(t.statShop)}</div></div>
        <div class="stat-card"><div class="stat-val">4</div><div class="stat-lbl">${esc(t.statLangs)}</div></div>
      </section>

      <div class="section-header">
        <h1>${esc(t.quickStartTitle)}</h1>
      </div>
      <section class="qs-grid">
        ${t.qsCards.map(c => `
          <div class="qs-card">
            <h3><span>${c.icon}</span> ${esc(c.title)}</h3>
            <p>${esc(c.text)}</p>
          </div>
        `).join('')}
      </section>

      <div class="finale-showcase">
        ${buildBannerImgHtml(DB.meta.banners.finale, DB.meta.banners.finaleWinter || "assets/banners/image2_crs.png", "Anor Londo Age of Fire", "", true)}
      </div>
    `;
  }

  function renderStory() {
    const t = T();
    const q = DB.quests[lang] || DB.quests.en;
    const questList = [
      { title: q.GodsCryTitle, task: q.GodsCryTask },
      { title: q.DivineTreasureTitle, task: q.DivineTreasureTask },
      { title: q.TruthSearchTitle, task: q.TruthSearchTask },
      { title: q.DungeonMysteryTitle, task: q.DungeonMysteryTask },
      { title: q.DeathHuntTitle, task: q.DeathHuntTask },
    ];

    const loreEntry = DB.lore[activeLoreKey] || DB.lore.LastKnightLetter;
    const lorePages = loreEntry.pages[lang] || loreEntry.pages.en;

    return `
      <div class="section-header">
        <h1>${esc(t.storyTitle)}</h1>
        <p>${esc(t.storySub)}</p>
      </div>

      <div class="story-toolbar">
        <button class="btn btn-outline" id="toggleAllSpoilersBtn">🔓 ${esc(t.toggleAllSpoilers)}</button>
      </div>

      <div class="story-timeline">
        ${DB.story.map(step => {
          const isOpen = !step.spoiler || allSpoilersOpen || openSpoilers.has(step.num);
          return `
            <article class="darkmoon-panel story-step">
              <div class="story-step-head">
                <span class="step-num">${step.num}</span>
                <h3>${esc(step.title[lang] || step.title.en)}</h3>
              </div>
              ${step.spoiler ? `
                <button class="spoiler-toggle" data-step="${step.num}">
                  ${isOpen ? '👁 ' + esc(t.spoilerHide) : '🔒 ' + esc(t.spoilerLabel)}
                </button>
              ` : ''}
              <div class="${isOpen ? '' : 'hidden'}">
                <p class="story-body">${esc(step.body[lang] || step.body.en)}</p>
                <div class="drop-chips">
                  ${(step.items || []).map(id => {
                    const it = itemById[id];
                    if (!it) return '';
                    return `<button class="drop-chip" data-open-item="${it.id}">
                      ${renderMiniSpriteHtml(it, 24)}
                      <span class="rare-${it.stats.rare || 'White'}">${esc(it.names[lang] || it.names.en)}</span>
                    </button>`;
                  }).join('')}
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <div class="section-header">
        <h1>${esc(t.questsHeader)}</h1>
      </div>
      <div class="quest-grid">
        ${questList.map((qs, idx) => `
          <div class="quest-card">
            <h4>${idx + 1}. ${esc(qs.title)}</h4>
            <p>${esc(qs.task)}</p>
          </div>
        `).join('')}
      </div>

      <div class="section-header">
        <h1>${esc(t.loreHeader)}</h1>
        <p>${esc(t.loreSub)}</p>
      </div>
      <div class="lore-tabs">
        ${Object.entries(DB.lore).map(([k, entry]) => `
          <button class="filter-pill ${activeLoreKey === k ? 'active' : ''}" data-lore="${k}">
            📜 ${esc(entry.titles[lang] || entry.titles.en)}
          </button>
        `).join('')}
      </div>
      <div class="darkmoon-panel lore-reader">
        ${lorePages.map((pg, idx) => `
          <div class="lore-page">
            ${lorePages.length > 1 ? `<span class="lore-page-tag">Chapter / Page ${idx + 1}</span>` : ''}
            ${esc(pg)}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderBosses() {
    const t = T();
    return `
      <div class="section-header">
        <h1>${esc(t.bossesTitle)}</h1>
        <p>${esc(t.bossesSub)}</p>
      </div>

      <div class="boss-list">
        ${DB.bosses.map(b => `
          <article class="darkmoon-panel boss-card">
            <div class="boss-top">
              <div class="boss-stage stage-interactive" title="${esc((b.id === 'SilverKnight' || b.id === 'SilverKnightGuard' || b.id === 'DarkKnight') ? (t.stageClickWeaponHint || '') : '')}">
                ${b.headSprite ? `<img src="${b.headSprite}" class="boss-head-badge pixel" alt="" />` : ''}
                <canvas class="npc-anim-canvas" data-npc-anim="${esc(b.id)}" data-src="${esc(b.sprite)}" data-w="214" data-h="206" data-start-weapon="${b.id === 'SilverKnightGuard' ? '1' : '0'}"></canvas>
                ${(b.id === 'SilverKnight' || b.id === 'SilverKnightGuard' || b.id === 'DarkKnight') ? `<div class="stage-weapon-tag"></div>` : ''}
              </div>
              <div>
                <div class="boss-title-row">
                  <h2>${esc(b.names[lang] || b.names.en)}</h2>
                </div>
                <div class="boss-subtitle">${esc(b.titles[lang] || b.titles.en)}</div>

                <div class="boss-stats-row">
                  <div class="boss-stat-chip">${esc(t.hp)}: <strong>${esc(b.stats.hp)}</strong></div>
                  <div class="boss-stat-chip">${esc(t.def)}: <strong>${esc(b.stats.defense)}</strong></div>
                  <div class="boss-stat-chip">${esc(t.dmg)}: <strong>${esc(b.stats.damage)}</strong></div>
                </div>

                ${b.summon ? `<div class="boss-summon"><strong>${esc(t.summonLabel)}:</strong> ${esc(b.summon[lang] || b.summon.en)}</div>` : ''}

                <div class="boss-mechanics">
                  <h4>${esc(t.mechanicsLabel)}</h4>
                  <ul>
                    ${(b.mechanics[lang] || b.mechanics.en).map(m => `<li>${esc(m)}</li>`).join('')}
                  </ul>
                </div>

                ${b.drops && b.drops.length ? `
                  <div class="boss-drops">
                    <h4>${esc(t.dropsLabel)}</h4>
                    <div class="drop-chips">
                      ${b.drops.map(d => {
                        const isVan = d.id.startsWith('vanilla:');
                        if (isVan) {
                          const vid = d.id.replace('vanilla:', '');
                          return `<span class="drop-chip no-click">
                            <span>${esc(getVanillaName(vid))} ×${esc(d.qty)}</span>
                            <span class="drop-rate">${esc(d.rate)}</span>
                          </span>`;
                        }
                        const it = itemById[d.id];
                        if (!it) return '';
                        return `<button class="drop-chip" data-open-item="${it.id}">
                          ${renderMiniSpriteHtml(it, 24)}
                          <span class="rare-${it.stats.rare || 'White'}">${esc(it.names[lang] || it.names.en)}</span>
                          <span>×${esc(d.qty)}</span>
                          <span class="drop-rate">${esc(d.rate)}</span>
                        </button>`;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            </div>
          </article>
        `).join('')}
      </div>
    `;
  }

  function renderItemCard(item) {
    const t = T();
    const st = item.stats || {};
    const badges = [];
    if (st.damage) badges.push(`<span class="badge badge-dmg">${st.damage} ${esc(st.damageType || '')}</span>`);
    if (st.armorPen) badges.push(`<span class="badge badge-ap">${st.armorPen} AP</span>`);
    if (st.defense) badges.push(`<span class="badge badge-def">${st.defense} ${esc(t.def)}</span>`);
    if (st.mana) badges.push(`<span class="badge badge-mana">${st.mana} ${esc(t.mana)}</span>`);
    if (st.healLife) badges.push(`<span class="badge badge-craft">+${st.healLife} ${esc(t.hp)}</span>`);
    if (st.healMana) badges.push(`<span class="badge badge-mana">+${st.healMana} ${esc(t.mana)}</span>`);
    if (st.foodMinutes) badges.push(`<span class="badge badge-gold">WellFed3 • ${st.foodMinutes}${esc(t.mins)}</span>`);
    if (item.recipes && item.recipes.length) badges.push(`<span class="badge badge-craft">⚒ Craft</span>`);
    if (item.shopPrice || item.merchantShop) badges.push(`<span class="badge badge-gold">🛒 Shop</span>`);

    const snippet = stripTerrariaTags(item.tooltips[lang] || item.tooltips.en || '').split('\n')[0];

    return `
      <div class="item-card" data-open-item="${item.id}">
        <div class="sprite-box">${renderItemSpriteHtml(item)}</div>
        <div class="item-card-body">
          <div class="item-name rare-${st.rare || 'White'}">${esc(item.names[lang] || item.names.en)}</div>
          <div class="item-badges">${badges.join('')}</div>
          <div class="item-snippet">${esc(snippet)}</div>
        </div>
      </div>
    `;
  }

  function renderArmorSetsView() {
    const t = T();
    return `
      <div class="armor-sets-list">
        ${DB.armorSets.map(set => {
          const pieces = set.pieces.map(id => itemById[id]).filter(Boolean);
          const sumDef = pieces.reduce((acc, p) => acc + (p.stats.defense || 0), 0) + (set.bonusDef || 0);
          const bonusTxt = DB.setBonuses[lang]?.[set.id] || DB.setBonuses.en?.[set.id] || '';
          const setTitle = DB.armorSetTitles[set.id]?.[lang] || set.id;
          return `
            <article class="darkmoon-panel armor-set-card">
              <div class="armor-set-head">
                <h3>${esc(setTitle)}</h3>
                <div class="item-badges">
                  <span class="badge badge-gold">${set.type === 'combat' ? esc(t.combatSet) : esc(t.vanitySet)}</span>
                  ${sumDef > 0 ? `<span class="badge badge-def">${esc(t.totalDef)}: ${sumDef}</span>` : ''}
                </div>
              </div>
              <div class="armor-pieces-grid">
                ${pieces.map(p => renderItemCard(p)).join('')}
              </div>
              ${bonusTxt ? `
                <div class="set-bonus-box">
                  <span class="set-bonus-title">✦ ${esc(t.setBonusLabel)}</span>
                  ${formatTerrariaText(bonusTxt)}
                </div>
              ` : ''}
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderItems() {
    const t = T();
    const cats = [
      ['all', t.catAll],
      ['weapon', t.catWeapons],
      ['armor', t.catArmor],
      ['accessory', t.catAccessories],
      ['consumable', t.catConsumables],
      ['material', t.catMaterials],
      ['decor', t.catDecor],
    ];

    let bodyHtml = '';
    if (activeItemCat === 'armor') {
      bodyHtml = renderArmorSetsView();
    } else {
      let filtered = DB.items.filter(it => {
        if (activeItemCat === 'all') return it.category !== 'misc';
        if (it.category !== activeItemCat) return false;
        if (activeItemCat === 'weapon' && activeWeaponSub !== 'All') {
          return it.subCategory === activeWeaponSub;
        }
        return true;
      });
      bodyHtml = `<div class="item-grid">${filtered.map(renderItemCard).join('')}</div>`;
    }

    const weaponSubs = [
      ['All', t.subAll],
      ['Melee', t.subMelee],
      ['Ranged', t.subRanged],
      ['Magic', t.subMagic],
      ['Summon', t.subSummon],
      ['Ammo', t.subAmmo],
    ];

    return `
      <div class="section-header">
        <h1>${esc(t.itemsTitle)}</h1>
        <p>${esc(t.itemsSub)}</p>
      </div>

      <div class="filter-bar">
        ${cats.map(([k, lbl]) => `
          <button class="filter-pill ${activeItemCat === k ? 'active' : ''}" data-cat="${k}">${esc(lbl)}</button>
        `).join('')}
      </div>

      ${activeItemCat === 'weapon' ? `
        <div class="sub-filter-bar">
          ${weaponSubs.map(([k, lbl]) => `
            <button class="sub-pill ${activeWeaponSub === k ? 'active' : ''}" data-wsub="${k}">${esc(lbl)}</button>
          `).join('')}
        </div>
      ` : ''}

      ${bodyHtml}
    `;
  }

  function renderAnorLondo() {
    const t = T();
    const um = DB.undeadMerchant || { sprite: 'assets/sprites/npcs/UndeadMerchant.png', headSprite: 'assets/sprites/npcs/UndeadMerchant_Head.png', shops: { weapons: [], magic: [], consumables: [] } };
    const mTabs = [
      ['weapons', `🗡️ ${t.merchantTabWeapons || 'Weapons'} (${um.shops.weapons.length})`],
      ['magic', `🔮 ${t.merchantTabMagic || 'Magic & Miracles'} (${um.shops.magic.length})`],
      ['consumables', `💣 ${t.merchantTabConsumables || 'Consumables'} (${um.shops.consumables.length})`],
    ];
    const mList = um.shops[activeMerchantTab] || um.shops.weapons;
    const stageLabels = t.stageLabels || { 1: 'Stage 1', 2: 'Stage 2', 3: 'Stage 3', 4: 'Stage 4' };

    const gwyndolinSectionHtml = `
      <section class="darkmoon-panel npc-spotlight">
        <div class="npc-visual-duo">
          <div class="parlor-portrait-frame" style="width:108px;height:108px;margin:0;">
            <img src="${DB.meta.gwyndolinPortrait || DB.meta.gwyndolinHead}" alt="Gwyndolin" class="pixel"
                 onerror="if(!this.dataset.fb){this.dataset.fb='1';this.classList.add('portrait-fallback');this.src='${DB.meta.gwyndolinHead}';}" />
          </div>
          <div class="npc-walk-stage" title="${esc(isWinterTheme ? (t.gwynSpriteWinterTag || 'Winter Sprite') : (t.gwynSpriteTag || 'In-Game Sprite'))}">
            <canvas class="npc-anim-canvas" data-npc-anim="Gwyndolin"
                    data-src="${esc(isWinterTheme ? (DB.meta.gwyndolinSpriteWinter || DB.meta.gwyndolinSprite) : DB.meta.gwyndolinSprite)}"
                    data-fallback="${esc(DB.meta.gwyndolinSprite)}"
                    data-w="108" data-h="108"></canvas>
            <span class="npc-walk-caption">${esc(isWinterTheme ? (t.gwynSpriteWinterTag || 'Winter Sprite') : (t.gwynSpriteTag || 'In-Game Sprite'))}</span>
          </div>
        </div>
        <div>
          <h2 style="margin:0 0 6px;color:var(--gold-bright);">${esc(t.gwynNpcTitle)}</h2>
          <p style="margin:0;color:var(--text-muted);">${esc(t.gwynNpcDesc)}</p>
          <div class="mood-pills">
            <span class="mood-pill mood-love">💚 ${esc(t.moodLoves)}: ${esc(t.moodSnow)}</span>
            <span class="mood-pill mood-like">💙 ${esc(t.moodLikes)}: ${esc(t.moodHallow)}</span>
            <span class="mood-pill mood-hate">❤️ ${esc(t.moodHates)}: ${esc(t.moodDesert)}</span>
          </div>
          ${t.calamityNoteTitle ? `
            <div class="boss-summon" style="margin-top:12px;margin-bottom:0;">
              <strong>${esc(t.calamityNoteTitle)}:</strong> ${esc(t.calamityNoteText)}
            </div>
          ` : ''}
        </div>
      </section>

      <div class="section-header">
        <h1>${esc(t.shopTitle)}</h1>
      </div>

      <div class="shop-table-wrap">
        <table class="shop-table">
          <thead>
            <tr>
              <th>${esc(t.shopItemCol)}</th>
              <th>${esc(t.shopPriceCol)}</th>
              <th>${esc(t.shopUnlockCol || 'Unlock')}</th>
            </tr>
          </thead>
          <tbody>
            ${DB.shop.map(s => {
              const condLabel = s.condition
                ? (DB.conditions[lang]?.[s.condition] || DB.conditions.en?.[s.condition] || s.condition)
                : '—';
              const condCell = s.condition
                ? `<span class="badge badge-gold">🔒 ${esc(condLabel)}</span>`
                : `<span style="color:var(--text-muted);font-size:0.84rem;">—</span>`;
              if (s.vanilla) {
                return `<tr>
                  <td class="shop-item-cell"><span>🧪 ${esc(getVanillaName(s.id))}</span></td>
                  <td>${formatCoins(s.price)}</td>
                  <td>${condCell}</td>
                </tr>`;
              }
              const it = itemById[s.id];
              if (!it) return '';
              return `<tr class="shop-row" data-open-item="${it.id}">
                <td class="shop-item-cell">
                  ${renderMiniSpriteHtml(it, 32)}
                  <span class="rare-${it.stats.rare || 'White'}">${esc(it.names[lang] || it.names.en)}</span>
                </td>
                <td>${formatCoins(s.price)}</td>
                <td>${condCell}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    const merchantSectionHtml = `
      <section class="darkmoon-panel npc-spotlight">
        <div class="npc-visual-duo">
          <div class="parlor-portrait-frame" style="width:108px;height:108px;margin:0;">
            <img src="${esc(um.portrait || 'assets/ui/UndeadMerchantPortrait.png')}" alt="Undead Merchant" class="pixel"
                 onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='assets/ui/UndeadMerchantPortrait.jpg';}else if(this.dataset.fb==='1'){this.dataset.fb='2';this.classList.add('portrait-fallback');this.src='${esc(um.headSprite)}';}" />
          </div>
          <div class="npc-walk-stage" title="${esc(t.merchantSpriteHint || 'Click: Walk / Sit')}">
            <canvas class="npc-anim-canvas" data-npc-anim="UndeadMerchant"
                    data-src="${esc(um.sprite)}"
                    data-w="108" data-h="108"></canvas>
            <span class="npc-walk-caption">${esc(t.merchantSpriteTag || 'Undead Merchant')}</span>
          </div>
        </div>
        <div>
          <h2 style="margin:0 0 6px;color:var(--gold-bright);">${esc(t.merchantNpcTitle || 'Undead Merchant')}</h2>
          <p style="margin:0;color:var(--text-muted);">${esc(t.merchantNpcDesc || '')}</p>
          <div class="mood-pills">
            <span class="mood-pill mood-love">💚 ${esc(t.moodLoves)}: ${esc(t.merchantMoodLoves || '')}</span>
            <span class="mood-pill mood-like">💙 ${esc(t.moodLikes)}: ${esc(t.merchantMoodLikes || '')}</span>
            <span class="mood-pill mood-hate">❤️ ${esc(t.moodHates)}: ${esc(t.merchantMoodDislikes || '')}</span>
          </div>
          <div class="boss-summon" style="margin-top:12px;margin-bottom:0;">
            <strong>🛒</strong> ${esc(t.merchantSpawnNote || '')}
          </div>
        </div>
      </section>

      <div class="section-header">
        <h1>${esc(t.merchantShopTitle || "Undead Merchant's Shop")}</h1>
      </div>

      <div class="merchant-shop-tabs">
        ${mTabs.map(([k, lbl]) => `
          <button class="filter-pill ${activeMerchantTab === k ? 'active' : ''}" data-merchant-tab="${k}">${esc(lbl)}</button>
        `).join('')}
      </div>

      <div class="shop-table-wrap">
        <table class="shop-table">
          <thead>
            <tr>
              <th>${esc(t.shopItemCol)}</th>
              <th>${esc(t.shopPriceCol)}</th>
              <th>${esc(t.merchantStageCol || 'Stage')}</th>
            </tr>
          </thead>
          <tbody>
            ${mList.map(s => {
              const it = itemById[s.id];
              if (!it) return '';
              const stLabel = stageLabels[s.stage] || `Stage ${s.stage}`;
              return `<tr class="shop-row" data-open-item="${it.id}">
                <td class="shop-item-cell">
                  ${renderMiniSpriteHtml(it, 32)}
                  <span class="rare-${it.stats.rare || 'White'}">${esc(it.names[lang] || it.names.en)}</span>
                </td>
                <td>${formatCoins(s.price)}</td>
                <td><span class="stage-badge stage-${s.stage}">${esc(stLabel)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    return `
      <div class="section-header">
        <h1>${esc(t.anorTitle)}</h1>
        <p>${esc(t.anorSub)}</p>
      </div>

      <section class="qs-grid">
        ${t.anorFeatures.map(f => `
          <div class="qs-card">
            <h3>${esc(f.title)}</h3>
            <p>${esc(f.text)}</p>
          </div>
        `).join('')}
      </section>

      <div class="anor-npc-switcher">
        <button class="anor-npc-btn ${activeAnorNpc === 'gwyndolin' ? 'active' : ''}" data-anor-npc="gwyndolin">
          <img src="${esc(isWinterTheme ? (DB.meta.gwyndolinHeadWinter || DB.meta.gwyndolinHead) : DB.meta.gwyndolinHead)}" class="pixel" alt="" />
          <span>${esc(t.anorNpcGwyndolin || 'Dark Sun Gwyndolin')} (${DB.shop.length})</span>
        </button>
        <button class="anor-npc-btn ${activeAnorNpc === 'merchant' ? 'active' : ''}" data-anor-npc="merchant">
          <img src="${esc(um.headSprite)}" class="pixel" alt="" />
          <span>${esc(t.anorNpcMerchant || 'Undead Merchant (DS3)')} (${um.shops.weapons.length + um.shops.magic.length + um.shops.consumables.length})</span>
        </button>
      </div>

      ${activeAnorNpc === 'merchant' ? merchantSectionHtml : gwyndolinSectionHtml}
    `;
  }

  function renderMinigames() {
    const t = T();
    const mg = DB.minigames;
    if (!mg) return '';

    return `
      <div class="section-header">
        <h1>♟️ ${esc(t.minigamesTitle)}</h1>
        <p>${esc(t.minigamesSub)}</p>
      </div>

      <section class="darkmoon-panel parlor-spotlight">
        <div class="parlor-portrait-frame">
          <img src="${DB.meta.gwyndolinPortrait || DB.meta.gwyndolinHead}" alt="Dark Sun Gwyndolin" class="pixel"
               onerror="if(!this.dataset.fb){this.dataset.fb='1';this.classList.add('portrait-fallback');this.src='${DB.meta.gwyndolinHead}';}" />
        </div>
        <div>
          <h2 style="margin:0 0 8px;color:var(--gold-bright);">${esc(t.mgHowToTitle)}</h2>
          <p style="margin:0;color:var(--text-main);font-size:0.94rem;">${esc(t.mgHowToDesc)}</p>
        </div>
      </section>

      <section class="minigames-grid">
        ${mg.games.map(g => `
          <article class="darkmoon-panel minigame-card">
            <div class="minigame-head">
              <div class="minigame-icon accent-${esc(g.accent || 'gold')}">${g.icon}</div>
              <div>
                <h2>${esc(g.titles[lang] || g.titles.en)}</h2>
                <div class="item-badges" style="margin-top:6px;margin-bottom:0;">
                  ${(g.tags[lang] || g.tags.en).map(tag => `<span class="badge badge-gold">${esc(tag)}</span>`).join('')}
                </div>
              </div>
            </div>
            <p class="minigame-desc">${esc(g.desc[lang] || g.desc.en)}</p>
            <div class="minigame-rules">
              <h4>✦ ${esc(t.mgRulesLabel)}</h4>
              <ul>
                ${(g.rules[lang] || g.rules.en).map(r => `<li>${esc(r)}</li>`).join('')}
              </ul>
            </div>
          </article>
        `).join('')}
      </section>

      <div class="section-header">
        <h1>🃏 ${esc(t.mgDeckTitle)}</h1>
        <p>${esc(t.mgDeckSub)}</p>
      </div>

      <section class="anor-deck-grid">
        ${mg.cards.map(c => {
          const total = c.top + c.right + c.bottom + c.left;
          const cardName = c.names[lang] || c.names.en;
          return `
            <div class="anor-card-tile">
              <div class="anor-card-visual">
                <img src="${c.sprite}" alt="${esc(cardName)}" class="pixel" loading="lazy"
                     onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');" />
                <div class="anor-card-fallback hidden">${esc(cardName)}</div>
                <span class="card-stat card-stat-top ${c.top >= 9 ? 'stat-nine' : ''}">${c.top}</span>
                <span class="card-stat card-stat-right ${c.right >= 9 ? 'stat-nine' : ''}">${c.right}</span>
                <span class="card-stat card-stat-bottom ${c.bottom >= 9 ? 'stat-nine' : ''}">${c.bottom}</span>
                <span class="card-stat card-stat-left ${c.left >= 9 ? 'stat-nine' : ''}">${c.left}</span>
              </div>
              <div class="anor-card-meta">
                <div class="anor-card-name">${esc(cardName)}</div>
                <div class="anor-card-stats-line">
                  ${esc(t.mgEdgeTop)} ${c.top} • ${esc(t.mgEdgeRight)} ${c.right} • ${esc(t.mgEdgeBottom)} ${c.bottom} • ${esc(t.mgEdgeLeft)} ${c.left}
                  <br/>${esc(t.mgPowerLabel)}: <strong>${total}</strong>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </section>
    `;
  }

  function renderBuffs() {
    const t = T();
    return `
      <div class="section-header">
        <h1>${esc(t.buffsTitle)}</h1>
        <p>${esc(t.buffsSub)}</p>
      </div>
      <div class="buff-grid">
        ${DB.buffs.map(b => `
          <div class="buff-card ${b.debuff ? 'is-debuff' : ''}">
            <div class="buff-icon-box">
              ${b.icon
                ? `<img src="${esc(b.icon)}" alt="" class="pixel" loading="lazy" />`
                : `<span class="buff-icon-fallback">${b.debuff ? '☠' : '✦'}</span>`}
            </div>
            <div class="buff-card-body">
              <h4>${esc(b.names[lang] || b.names.en)}</h4>
              <p>${esc(b.desc[lang] || b.desc.en)}</p>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  // ==========================================================================
  // AUTO-SYNC ART & WALLPAPER GALLERY (GitHub API + Subfolders + Direct Download)
  // ==========================================================================
  const GALLERY_CACHE_KEY = 'gwyndolin_wiki_gallery_cache_v1';
  const GALLERY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
  const GALLERY_IMG_RE = /\.(png|jpe?g|webp|gif|avif)$/i;

  function formatFileSize(bytes) {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function prettifyFileTitle(filename) {
    return String(filename || '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || filename;
  }

  function encodeRelativePath(relPath) {
    return String(relPath || '')
      .split('/')
      .map(seg => encodeURIComponent(seg))
      .join('/');
  }

  function normalizeGalleryEntry(fileObj, folderName = '') {
    const ext = (fileObj.name.split('.').pop() || '').toUpperCase();
    const relPath = encodeRelativePath(fileObj.path);
    const rawUrl = fileObj.download_url || relPath;
    return {
      name: fileObj.name,
      title: prettifyFileTitle(fileObj.name),
      path: fileObj.path,
      src: relPath,
      rawUrl,
      size: fileObj.size || 0,
      ext,
      folder: folderName || '',
      width: 0,
      height: 0
    };
  }

  async function fetchGitHubDir(owner, repo, branch, dirPath) {
    const encodedPath = encodeRelativePath(dirPath);
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(apiUrl, { headers: { Accept: 'application/vnd.github.v3+json' } });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async function loadGallery(forceRefresh = false) {
    if (galleryState === 'loading') return;

    const cfg = DB.meta.gallery || {
      owner: 'vovchiktmd',
      repo: 'gwyndolin-story-wiki',
      branch: 'main',
      folder: 'assets/gallery'
    };

    // 1. Check fresh local cache first (prevents hitting GitHub's 60/hr rate limit)
    let staleCache = null;
    try {
      const cachedRaw = localStorage.getItem(GALLERY_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && Array.isArray(parsed.items)) {
          staleCache = parsed.items;
          if (!forceRefresh && (Date.now() - (parsed.ts || 0) < GALLERY_CACHE_TTL_MS)) {
            galleryItems = parsed.items;
            galleryState = 'ready';
            if (activeTab === 'gallery') render();
            return;
          }
        }
      }
    } catch (_) {}

    galleryState = 'loading';
    if (activeTab === 'gallery') render();

    try {
      const rootEntries = await fetchGitHubDir(cfg.owner, cfg.repo, cfg.branch, cfg.folder);
      const found = [];
      const subdirs = [];

      for (const entry of rootEntries) {
        if (entry.type === 'file' && GALLERY_IMG_RE.test(entry.name)) {
          found.push(normalizeGalleryEntry(entry, ''));
        } else if (entry.type === 'dir' && subdirs.length < 8) {
          subdirs.push(entry);
        }
      }

      // Optional: automatically pull 1-level subfolders inside assets/gallery/ as categories!
      if (subdirs.length) {
        const subResults = await Promise.all(
          subdirs.map(d =>
            fetchGitHubDir(cfg.owner, cfg.repo, cfg.branch, d.path)
              .then(list => ({ dirName: d.name, list }))
              .catch(() => ({ dirName: d.name, list: [] }))
          )
        );
        for (const { dirName, list } of subResults) {
          for (const entry of list) {
            if (entry.type === 'file' && GALLERY_IMG_RE.test(entry.name)) {
              found.push(normalizeGalleryEntry(entry, dirName));
            }
          }
        }
      }

      found.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      galleryItems = found;
      galleryState = 'ready';

      try {
        localStorage.setItem(GALLERY_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: found }));
      } catch (_) {}
    } catch (_) {
      // Fallback: try optional local manifest assets/gallery/manifest.json, or stale cache
      let recovered = false;
      try {
        const mRes = await fetch(`${cfg.folder}/manifest.json`);
        if (mRes.ok) {
          const mList = await mRes.json();
          if (Array.isArray(mList)) {
            galleryItems = mList
              .filter(n => typeof n === 'string' && GALLERY_IMG_RE.test(n))
              .map(n => normalizeGalleryEntry({ name: n.split('/').pop(), path: `${cfg.folder}/${n}`, size: 0 }, n.includes('/') ? n.split('/')[0] : ''));
            galleryState = 'ready';
            recovered = true;
          }
        }
      } catch (_) {}

      if (!recovered && staleCache) {
        galleryItems = staleCache;
        galleryState = 'ready';
      } else if (!recovered) {
        galleryState = 'error';
      }
    }

    if (activeTab === 'gallery') render();
  }

  function getFilteredGalleryItems() {
    if (activeGalleryFolder === 'all') return galleryItems;
    if (activeGalleryFolder === '__general__') return galleryItems.filter(it => !it.folder);
    return galleryItems.filter(it => it.folder === activeGalleryFolder);
  }

  async function triggerImageDownload(item, btnEl = null) {
    if (!item) return;
    const t = T();
    const origText = btnEl ? btnEl.textContent : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = `⏳ ${t.galleryDownloading || 'Saving...'}`;
    }

    try {
      const fetchUrl = window.location.protocol.startsWith('http') ? item.src : item.rawUrl;
      const res = await fetch(fetchUrl);
      if (!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
    } catch (_) {
      // Direct fallback link
      const a = document.createElement('a');
      a.href = item.src;
      a.download = item.name;
      a.target = '_blank';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = origText;
      }
    }
  }

  function updateLightboxView() {
    if (!lightbox || lightboxIndex < 0 || lightboxIndex >= lightboxList.length) return;
    const item = lightboxList[lightboxIndex];
    const t = T();

    lightboxImg.dataset.fb = '';
    lightboxImg.src = item.src;
    lightboxImg.alt = item.title;
    lightboxImg.onerror = () => {
      if (!lightboxImg.dataset.fb && item.rawUrl && item.rawUrl !== item.src) {
        lightboxImg.dataset.fb = '1';
        lightboxImg.src = item.rawUrl;
      }
    };
    lightboxImg.onload = () => {
      if (lightboxImg.naturalWidth && lightboxImg.naturalHeight) {
        item.width = lightboxImg.naturalWidth;
        item.height = lightboxImg.naturalHeight;
        refreshLightboxMeta(item);
      }
    };

    lightboxTitle.textContent = item.title;
    refreshLightboxMeta(item);
    lightboxDownloadBtn.textContent = `⬇ ${t.galleryDownload || 'Download'}`;
    lightboxOpenRaw.href = item.src;
    lightboxOpenRaw.textContent = `↗ ${t.galleryOpenTab || 'Original'}`;

    const showNav = lightboxList.length > 1;
    lightboxPrevBtn.classList.toggle('hidden', !showNav);
    lightboxNextBtn.classList.toggle('hidden', !showNav);
  }

  function refreshLightboxMeta(item) {
    const parts = [`${lightboxIndex + 1} / ${lightboxList.length}`];
    if (item.folder) parts.push(item.folder);
    if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
    if (item.ext) parts.push(item.ext);
    if (item.size) parts.push(formatFileSize(item.size));
    lightboxMeta.textContent = parts.join(' • ');
  }

  function openGalleryLightbox(index) {
    lightboxList = getFilteredGalleryItems();
    if (!lightboxList.length) return;
    lightboxIndex = Math.max(0, Math.min(index, lightboxList.length - 1));
    updateLightboxView();
    lightbox.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeGalleryLightbox() {
    if (!lightbox) return;
    lightbox.classList.add('hidden');
    lightboxIndex = -1;
    if (modal.classList.contains('hidden')) {
      document.body.style.overflow = '';
    }
  }

  function stepGalleryLightbox(delta) {
    if (!lightboxList.length || lightboxIndex < 0) return;
    lightboxIndex = (lightboxIndex + delta + lightboxList.length) % lightboxList.length;
    updateLightboxView();
  }

  function hydrateGalleryResolutions() {
    document.querySelectorAll('.gallery-thumb-img').forEach(img => {
      const idx = Number(img.dataset.galIdx);
      const list = getFilteredGalleryItems();
      const item = list[idx];
      if (!item) return;

      const writeRes = () => {
        if (!img.naturalWidth || !img.naturalHeight) return;
        item.width = img.naturalWidth;
        item.height = img.naturalHeight;
        const chip = img.closest('.gallery-card')?.querySelector('.res-chip');
        if (chip) {
          chip.textContent = `${item.width}×${item.height}`;
          chip.classList.remove('hidden');
        }
      };

      if (img.complete && img.naturalWidth) writeRes();
      else img.addEventListener('load', writeRes, { once: true });
    });
  }

  function renderGallery() {
    const t = T();
    if (galleryState === 'idle') {
      loadGallery(false);
    }

    const folders = Array.from(new Set(galleryItems.map(it => it.folder).filter(Boolean)));
    const hasRootItems = galleryItems.some(it => !it.folder);
    const filtered = getFilteredGalleryItems();

    let bodyHtml = '';
    if (galleryState === 'loading' || galleryState === 'idle') {
      bodyHtml = `<div class="darkmoon-panel gallery-status-box"><h3>🖼️ ${esc(t.galleryLoading || 'Loading...')}</h3></div>`;
    } else if (galleryState === 'error') {
      bodyHtml = `<div class="darkmoon-panel gallery-status-box">
        <h3>⚠️ ${esc(t.galleryError || 'Could not load gallery.')}</h3>
        <div style="margin-top:14px;"><button class="btn btn-outline" id="galleryRetryBtn">↻ ${esc(t.galleryRefresh || 'Refresh')}</button></div>
      </div>`;
    } else if (galleryItems.length === 0) {
      bodyHtml = `<div class="darkmoon-panel gallery-status-box">
        <h3>🖼️ ${esc(t.galleryEmpty || 'Gallery is empty.')}</h3>
      </div>`;
    } else {
      bodyHtml = `
        <div class="gallery-grid">
          ${filtered.map((item, idx) => `
            <article class="gallery-card">
              <div class="gallery-thumb-wrap" data-open-gallery="${idx}">
                <img src="${esc(item.src)}" alt="${esc(item.title)}" class="gallery-thumb-img" data-gal-idx="${idx}" loading="lazy"
                     onerror="if(!this.dataset.fb && '${esc(item.rawUrl)}' !== '${esc(item.src)}'){this.dataset.fb='1';this.src='${esc(item.rawUrl)}';}" />
                ${item.folder ? `<span class="gallery-folder-tag">${esc(item.folder)}</span>` : ''}
                <div class="gallery-thumb-overlay">
                  <span class="gallery-zoom-chip">🔍 ${esc(t.galleryViewFull || 'Full View')}</span>
                </div>
              </div>
              <div class="gallery-card-foot">
                <div class="gallery-card-info">
                  <div class="gallery-card-title" title="${esc(item.title)}">${esc(item.title)}</div>
                  <div class="gallery-card-meta">
                    <span class="gallery-meta-chip res-chip ${item.width ? '' : 'hidden'}">${item.width ? `${item.width}×${item.height}` : ''}</span>
                    ${item.ext ? `<span class="gallery-meta-chip">${esc(item.ext)}</span>` : ''}
                    ${item.size ? `<span class="gallery-meta-chip">${esc(formatFileSize(item.size))}</span>` : ''}
                  </div>
                </div>
                <button class="btn btn-outline gallery-dl-btn" type="button" data-download-gallery="${idx}">⬇ ${esc(t.galleryDownload || 'Download')}</button>
              </div>
            </article>
          `).join('')}
        </div>
      `;
    }

    return `
      <div class="section-header">
        <h1>🖼️ ${esc(t.galleryTitle || 'Art & Wallpaper Gallery')}</h1>
        <p>${esc(t.gallerySub || '')}</p>
      </div>

      <div class="gallery-toolbar">
        <div class="gallery-toolbar-left">
          ${folders.length ? `
            <button class="filter-pill ${activeGalleryFolder === 'all' ? 'active' : ''}" data-gallery-folder="all">${esc(t.galleryAll || 'All')}</button>
            ${hasRootItems ? `<button class="filter-pill ${activeGalleryFolder === '__general__' ? 'active' : ''}" data-gallery-folder="__general__">${esc(t.galleryGeneral || 'General')}</button>` : ''}
            ${folders.map(f => `<button class="filter-pill ${activeGalleryFolder === f ? 'active' : ''}" data-gallery-folder="${esc(f)}">${esc(f)}</button>`).join('')}
          ` : ''}
        </div>
        <div class="gallery-toolbar-right">
          ${galleryState === 'ready' ? `<span class="gallery-count-pill">${filtered.length} ${esc(t.galleryCount || 'artworks')}</span>` : ''}
          <button class="btn btn-outline gallery-refresh-btn" id="galleryRefreshBtn" type="button">↻ ${esc(t.galleryRefresh || 'Refresh')}</button>
        </div>
      </div>

      ${bodyHtml}
    `;
  }

  function renderSearchResults() {
    const t = T();
    const q = searchQuery.trim().toLowerCase();

    const matchedItems = DB.items.filter(it => {
      const hay = [
        it.id,
        it.names[lang], it.names.en,
        it.tooltips[lang], it.tooltips.en,
        it.obtain?.[lang] || ''
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    const matchedBosses = DB.bosses.filter(b => {
      const hay = [
        b.id, b.names[lang], b.names.en,
        b.titles[lang], ...(b.mechanics[lang] || [])
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    const matchedBuffs = DB.buffs.filter(b =>
      [b.id, b.names[lang], b.names.en, b.desc[lang]].join(' ').toLowerCase().includes(q)
    );

    const matchedGames = (DB.minigames?.games || []).filter(g =>
      [g.id, g.titles[lang], g.titles.en, g.desc[lang], ...(g.rules[lang] || [])].join(' ').toLowerCase().includes(q)
    );
    const matchedCards = (DB.minigames?.cards || []).filter(c =>
      [c.id, c.names[lang], c.names.en].join(' ').toLowerCase().includes(q)
    );

    const total = matchedItems.length + matchedBosses.length + matchedBuffs.length + matchedGames.length + matchedCards.length;

    return `
      <div class="section-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h1>${esc(t.searchResults)}: "${esc(searchQuery)}" (${total})</h1>
        </div>
        <button class="btn btn-outline" id="inlineClearSearch">✕ ${esc(t.clearSearch)}</button>
      </div>

      ${total === 0 ? `<div class="darkmoon-panel" style="padding:28px;text-align:center;color:var(--text-muted);">${esc(t.noResults)}</div>` : ''}

      ${(matchedGames.length || matchedCards.length) ? `
        <h2 style="color:var(--gold-bright);margin-top:8px;">♟️ ${esc(t.navMinigames)} (${matchedGames.length + matchedCards.length})</h2>
        <div class="qs-grid">
          ${matchedGames.map(g => `
            <div class="qs-card" style="cursor:pointer;" data-goto-tab="minigames">
              <h3><span>${g.icon}</span> ${esc(g.titles[lang] || g.titles.en)}</h3>
              <p>${esc(g.desc[lang] || g.desc.en)}</p>
            </div>
          `).join('')}
          ${matchedCards.map(c => `
            <div class="qs-card" style="cursor:pointer;" data-goto-tab="minigames">
              <h3>🃏 ${esc(c.names[lang] || c.names.en)}</h3>
              <p>${esc(t.mgDeckTitle)} — ${c.top} / ${c.right} / ${c.bottom} / ${c.left} (${esc(t.mgPowerLabel)}: ${c.top + c.right + c.bottom + c.left})</p>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${matchedBosses.length ? `
        <h2 style="color:var(--gold-bright);margin-top:8px;">⚔️ ${esc(t.navBosses)} (${matchedBosses.length})</h2>
        <div class="qs-grid">
          ${matchedBosses.map(b => `
            <div class="qs-card" style="cursor:pointer;" data-goto-tab="bosses">
              <h3>${esc(b.names[lang] || b.names.en)}</h3>
              <p>${esc(b.titles[lang] || b.titles.en)} — ${esc(t.hp)}: ${esc(b.stats.hp)} | ${esc(t.def)}: ${esc(b.stats.defense)}</p>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${matchedItems.length ? `
        <h2 style="color:var(--gold-bright);margin-top:8px;">🛡️ ${esc(t.navItems)} (${matchedItems.length})</h2>
        <div class="item-grid" style="margin-bottom:24px;">${matchedItems.map(renderItemCard).join('')}</div>
      ` : ''}

      ${matchedBuffs.length ? `
        <h2 style="color:var(--gold-bright);margin-top:8px;">✨ ${esc(t.navBuffs)} (${matchedBuffs.length})</h2>
        <div class="buff-grid">
          ${matchedBuffs.map(b => `
            <div class="buff-card">
              <h4>✦ ${esc(b.names[lang] || b.names.en)}</h4>
              <p>${esc(b.desc[lang] || b.desc.en)}</p>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  // ==========================================================================
  // MODAL INSPECTOR
  // ==========================================================================
  function openItemModal(itemId) {
    const item = itemById[itemId];
    if (!item) return;
    const t = T();
    const st = item.stats || {};

    const statPills = [];
    if (st.damage) statPills.push(`<div class="boss-stat-chip">${esc(t.dmg)}: <strong>${st.damage} (${esc(st.damageType || '')})</strong></div>`);
    if (st.armorPen) statPills.push(`<div class="boss-stat-chip">${esc(t.ap || 'Armor Pen')}: <strong>${st.armorPen}</strong></div>`);
    if (st.defense) statPills.push(`<div class="boss-stat-chip">${esc(t.def)}: <strong>${st.defense}</strong></div>`);
    if (st.crit) statPills.push(`<div class="boss-stat-chip">${esc(t.crit)}: <strong>+${st.crit}%</strong></div>`);
    if (st.knockBack) statPills.push(`<div class="boss-stat-chip">${esc(t.kb)}: <strong>${st.knockBack}</strong></div>`);
    if (st.useTime) statPills.push(`<div class="boss-stat-chip">${esc(t.speed)}: <strong>${st.useTime}</strong></div>`);
    if (st.mana) statPills.push(`<div class="boss-stat-chip">${esc(t.mana)}: <strong>${st.mana}</strong></div>`);
    if (st.healLife) statPills.push(`<div class="boss-stat-chip">${esc(t.heal)}: <strong>+${st.healLife} ${esc(t.hp)}</strong></div>`);
    if (st.healMana) statPills.push(`<div class="boss-stat-chip">${esc(t.heal)}: <strong>+${st.healMana} ${esc(t.mana)}</strong></div>`);
    if (st.foodMinutes) statPills.push(`<div class="boss-stat-chip">${esc(t.duration)}: <strong>${st.foodMinutes} ${esc(t.mins)}</strong></div>`);
    if (st.buffMinutes) statPills.push(`<div class="boss-stat-chip">${esc(t.duration)}: <strong>${st.buffMinutes} ${esc(t.mins)}</strong></div>`);

    const tooltipHtml = formatTerrariaText(item.tooltips[lang] || item.tooltips.en || '');
    const extraHtml = formatTerrariaText(item.extraLore?.[lang] || item.extraLore?.en || '');
    const usedInList = Array.from(usedInMap[item.id] || []).map(id => itemById[id]).filter(Boolean);

    modalBody.innerHTML = `
      <div class="modal-head">
        <div class="modal-sprite">${renderItemSpriteHtml(item, true)}</div>
        <div>
          <h2 class="modal-title rare-${st.rare || 'White'}">${esc(item.names[lang] || item.names.en)}</h2>
          <div class="modal-id">${esc(item.id)} • ${esc(st.rare || 'Standard')}</div>
        </div>
      </div>

      ${statPills.length ? `<div class="boss-stats-row">${statPills.join('')}</div>` : ''}

      ${tooltipHtml ? `<div class="modal-tooltip">${tooltipHtml}</div>` : ''}

      ${extraHtml ? `
        <div class="modal-section">
          <h4>${esc(t.modalLore)}</h4>
          <div class="modal-tooltip" style="border-left:3px solid var(--gold);">${extraHtml}</div>
        </div>
      ` : ''}

      ${item.obtain ? `
        <div class="modal-section">
          <h4>${esc(t.modalObtain)}</h4>
          <p style="margin:0;color:var(--text-main);font-size:0.92rem;">${esc(item.obtain[lang] || item.obtain.en)}</p>
        </div>
      ` : ''}

      ${item.shopPrice ? `
        <div class="modal-section">
          <h4>${esc(t.modalShop)}</h4>
          <p style="margin:0;font-size:0.95rem;">${formatCoins(item.shopPrice)}</p>
        </div>
      ` : ''}

      ${item.merchantShop ? `
        <div class="modal-section">
          <h4>${esc(t.modalMerchantShop || 'Undead Merchant Price')}</h4>
          <p style="margin:0;font-size:0.95rem;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span>${formatCoins(item.merchantShop.price)}</span>
            <span class="stage-badge stage-${item.merchantShop.stage}">${esc((t.stageLabels && t.stageLabels[item.merchantShop.stage]) || ('Stage ' + item.merchantShop.stage))}</span>
          </p>
        </div>
      ` : ''}

      ${item.recipes && item.recipes.length ? `
        <div class="modal-section">
          <h4>${esc(t.modalRecipe)}</h4>
          ${item.recipes.map(rec => {
            const condTxt = rec.condition ? (DB.conditions[lang]?.[rec.condition] || DB.conditions.en?.[rec.condition] || rec.condition) : '';
            return `
              <div class="recipe-box">
                <div class="recipe-meta">
                  ⚒ <strong>${esc(t.modalStation)}:</strong> ${esc(getTileName(rec.tile))}
                  ${rec.amount > 1 ? ` • <strong>×${rec.amount}</strong>` : ''}
                  ${condTxt ? `<br/>🔒 <strong>${esc(t.modalCondition)}:</strong> ${esc(condTxt)}` : ''}
                </div>
                <div class="ing-list">
                  ${rec.ingredients.map(ing => {
                    if (ing.type === 'mod') {
                      const target = itemById[ing.id];
                      if (!target) return `<span class="ing-chip">${esc(ing.id)} <span class="ing-qty">×${ing.qty}</span></span>`;
                      return `<button class="ing-chip clickable" data-open-item="${target.id}">
                        ${renderMiniSpriteHtml(target, 20)}
                        <span>${esc(target.names[lang] || target.names.en)}</span>
                        <span class="ing-qty">×${ing.qty}</span>
                      </button>`;
                    }
                    const label = getVanillaName(ing.id, ing.type === 'group');
                    return `<span class="ing-chip">${esc(label)} <span class="ing-qty">×${ing.qty}</span></span>`;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}

      ${usedInList.length ? `
        <div class="modal-section">
          <h4>${esc(t.modalUsedIn)}</h4>
          <div class="ing-list">
            ${usedInList.map(u => `
              <button class="ing-chip clickable" data-open-item="${u.id}">
                ${renderMiniSpriteHtml(u, 20)}
                <span class="rare-${u.stats.rare || 'White'}">${esc(u.names[lang] || u.names.en)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  // ==========================================================================
  // RENDER SHELL & EVENTS
  // ==========================================================================
  function updateStaticUI() {
    const t = T();
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang;
    document.getElementById('uiSiteTitle').textContent = t.siteTitle;
    document.getElementById('uiSiteSub').textContent = t.siteSub;
    document.getElementById('uiFooterNote').textContent = t.footerNote;
    const footerOrn = document.getElementById('uiFooterOrnament');
    if (footerOrn) {
      footerOrn.textContent = isWinterTheme
        ? '❄ ───────── ✦ ☾ ✦ ───────── ❄'
        : '✦ ─────────── ☾ ─────────── ✦';
    }
    const snowBtn = document.getElementById('snowToggleBtn');
    if (snowBtn && isWinterTheme) {
      const snowTitles = {
        en: 'Toggle Winter Snowfall',
        ru: 'Вкл / Выкл зимний снегопад',
        es: 'Activar / Desactivar nieve',
        zh: '开启 / 关闭冬季飘雪'
      };
      snowBtn.title = snowTitles[lang] || snowTitles.en;
      snowBtn.setAttribute('aria-label', snowBtn.title);
    }
    if (typeof updateMusicButtonUI === 'function') {
      updateMusicButtonUI();
    }
    searchInput.placeholder = t.searchPlaceholder;

    document.getElementById('tab-home').textContent = t.navHome;
    document.getElementById('tab-story').textContent = t.navStory;
    document.getElementById('tab-bosses').textContent = t.navBosses;
    document.getElementById('tab-items').textContent = t.navItems;
    document.getElementById('tab-anorlondo').textContent = t.navAnor;
    document.getElementById('tab-minigames').textContent = t.navMinigames;
    document.getElementById('tab-buffs').textContent = t.navBuffs;
    const tabGal = document.getElementById('tab-gallery');
    if (tabGal) tabGal.textContent = t.navGallery || 'Gallery';

    document.querySelectorAll('.lang-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === lang);
    });
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.classList.toggle('active', !searchQuery && btn.dataset.tab === activeTab);
    });
  }

  function render() {
    updateStaticUI();
    clearSearchBtn.classList.toggle('hidden', !searchQuery);

    if (searchQuery.trim()) {
      appRoot.innerHTML = renderSearchResults();
    } else if (activeTab === 'home') {
      appRoot.innerHTML = renderHome();
    } else if (activeTab === 'story') {
      appRoot.innerHTML = renderStory();
    } else if (activeTab === 'bosses') {
      appRoot.innerHTML = renderBosses();
    } else if (activeTab === 'items') {
      appRoot.innerHTML = renderItems();
    } else if (activeTab === 'anorlondo') {
      appRoot.innerHTML = renderAnorLondo();
    } else if (activeTab === 'minigames') {
      appRoot.innerHTML = renderMinigames();
    } else if (activeTab === 'buffs') {
      appRoot.innerHTML = renderBuffs();
    } else if (activeTab === 'gallery') {
      appRoot.innerHTML = renderGallery();
    }

    initNpcStageAnimators();
    if (activeTab === 'gallery' && !searchQuery.trim()) {
      hydrateGalleryResolutions();
    }
  }

  function trackPageView(tab) {
    if (!window.location.protocol.startsWith('http')) return;
    if (window.goatcounter && typeof window.goatcounter.count === 'function') {
      window.goatcounter.count({
        path: `${window.location.pathname}#${tab}`,
        title: `${document.title} — ${tab}`
      });
    }
  }

  function setTab(tab) {
    const tabChanged = activeTab !== tab;
    activeTab = tab;
    searchQuery = '';
    searchInput.value = '';
    window.location.hash = tab;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
    if (tabChanged) trackPageView(tab);
  }

  // Event delegation
  document.addEventListener('click', (e) => {
    const langBtn = e.target.closest('.lang-btn');
    if (langBtn) {
      lang = langBtn.dataset.lang;
      localStorage.setItem('gwyndolin_wiki_lang', lang);
      render();
      return;
    }

    const navBtn = e.target.closest('.nav-tab');
    if (navBtn) {
      setTab(navBtn.dataset.tab);
      return;
    }

    if (e.target.closest('#brandLink')) {
      e.preventDefault();
      setTab('home');
      return;
    }

    if (e.target.closest('#heroStoryBtn')) {
      setTab('story');
      return;
    }

    const gotoTab = e.target.closest('[data-goto-tab]');
    if (gotoTab) {
      setTab(gotoTab.dataset.gotoTab);
      return;
    }

    const catBtn = e.target.closest('[data-cat]');
    if (catBtn) {
      activeItemCat = catBtn.dataset.cat;
      activeWeaponSub = 'All';
      render();
      return;
    }

    const wsubBtn = e.target.closest('[data-wsub]');
    if (wsubBtn) {
      activeWeaponSub = wsubBtn.dataset.wsub;
      render();
      return;
    }

    const loreBtn = e.target.closest('[data-lore]');
    if (loreBtn) {
      activeLoreKey = loreBtn.dataset.lore;
      render();
      return;
    }

    const anorNpcBtn = e.target.closest('[data-anor-npc]');
    if (anorNpcBtn) {
      activeAnorNpc = anorNpcBtn.dataset.anorNpc;
      render();
      return;
    }

    const merchTabBtn = e.target.closest('[data-merchant-tab]');
    if (merchTabBtn) {
      activeMerchantTab = merchTabBtn.dataset.merchantTab;
      render();
      return;
    }

    const spoilerBtn = e.target.closest('.spoiler-toggle');
    if (spoilerBtn) {
      const stepNum = Number(spoilerBtn.dataset.step);
      if (allSpoilersOpen) {
        allSpoilersOpen = false;
        DB.story.forEach(s => { if (s.spoiler && s.num !== stepNum) openSpoilers.add(s.num); });
      } else if (openSpoilers.has(stepNum)) {
        openSpoilers.delete(stepNum);
      } else {
        openSpoilers.add(stepNum);
      }
      render();
      return;
    }

    if (e.target.closest('#toggleAllSpoilersBtn')) {
      allSpoilersOpen = !allSpoilersOpen;
      openSpoilers.clear();
      render();
      return;
    }

    if (e.target.closest('#inlineClearSearch')) {
      searchQuery = '';
      searchInput.value = '';
      render();
      return;
    }

    const itemTrigger = e.target.closest('[data-open-item]');
    if (itemTrigger) {
      openItemModal(itemTrigger.dataset.openItem);
      return;
    }

    const galFolderBtn = e.target.closest('[data-gallery-folder]');
    if (galFolderBtn) {
      activeGalleryFolder = galFolderBtn.dataset.galleryFolder;
      render();
      return;
    }

    if (e.target.closest('#galleryRefreshBtn') || e.target.closest('#galleryRetryBtn')) {
      loadGallery(true);
      return;
    }

    const galDlBtn = e.target.closest('[data-download-gallery]');
    if (galDlBtn) {
      const idx = Number(galDlBtn.dataset.downloadGallery);
      const list = getFilteredGalleryItems();
      if (list[idx]) triggerImageDownload(list[idx], galDlBtn);
      return;
    }

    const galOpen = e.target.closest('[data-open-gallery]');
    if (galOpen) {
      openGalleryLightbox(Number(galOpen.dataset.openGallery));
      return;
    }
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    render();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchQuery = '';
    searchInput.value = '';
    searchInput.focus();
    render();
  });

  modalCloseBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  if (lightbox) {
    lightboxCloseBtn?.addEventListener('click', closeGalleryLightbox);
    lightboxPrevBtn?.addEventListener('click', () => stepGalleryLightbox(-1));
    lightboxNextBtn?.addEventListener('click', () => stepGalleryLightbox(1));
    lightboxDownloadBtn?.addEventListener('click', () => {
      if (lightboxIndex >= 0 && lightboxList[lightboxIndex]) {
        triggerImageDownload(lightboxList[lightboxIndex], lightboxDownloadBtn);
      }
    });
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) closeGalleryLightbox();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (lightbox && !lightbox.classList.contains('hidden')) {
      if (e.key === 'Escape') closeGalleryLightbox();
      else if (e.key === 'ArrowLeft') stepGalleryLightbox(-1);
      else if (e.key === 'ArrowRight') stepGalleryLightbox(1);
      return;
    }
    if (e.key === 'Escape') closeModal();
  });

  // Initial hash routing
  const initialHash = window.location.hash.replace('#', '');
  if (['home', 'story', 'bosses', 'items', 'anorlondo', 'minigames', 'buffs', 'gallery'].includes(initialHash)) {
    activeTab = initialHash;
  }

  // ==========================================================================
  // WINTER SNOWFALL EFFECT (Active only during Dec — Feb)
  // ==========================================================================
  function initWinterSnowfall() {
    const canvas = document.getElementById('winterSnowCanvas');
    const toggleBtn = document.getElementById('snowToggleBtn');
    if (!isWinterTheme || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let snowEnabled = localStorage.getItem('gwyndolin_wiki_snow') !== 'off' && !reducedMotion;

    if (toggleBtn) {
      toggleBtn.classList.remove('hidden');
      toggleBtn.classList.toggle('snow-off', !snowEnabled);
      toggleBtn.addEventListener('click', () => {
        snowEnabled = !snowEnabled;
        localStorage.setItem('gwyndolin_wiki_snow', snowEnabled ? 'on' : 'off');
        toggleBtn.classList.toggle('snow-off', !snowEnabled);
        if (!snowEnabled) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        } else {
          startLoop();
        }
      });
    }

    let width = 0;
    let height = 0;
    let flakes = [];
    let rafId = null;

    function createFlake(randomY) {
      const depth = 0.35 + Math.random() * 0.65;
      const isWarmSpark = Math.random() < 0.08; // Subtle warm lantern-gold motes
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -12 - Math.random() * 24,
        r: isWarmSpark ? (1.1 + depth * 1.4) : (1.2 + depth * 2.6),
        vy: (0.35 + depth * 0.95),
        vx: -0.25 * depth,
        swayAmp: 0.35 + depth * 0.55,
        swaySpeed: 0.008 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        alpha: isWarmSpark ? (0.35 + depth * 0.40) : (0.28 + depth * 0.58),
        warm: isWarmSpark
      };
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 640 ? 45 : 80;
      if (flakes.length === 0) {
        for (let i = 0; i < targetCount; i++) flakes.push(createFlake(true));
      } else if (flakes.length < targetCount) {
        while (flakes.length < targetCount) flakes.push(createFlake(true));
      } else if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    }

    function tick() {
      if (!snowEnabled) {
        rafId = null;
        return;
      }
      if (!document.hidden) {
        ctx.clearRect(0, 0, width, height);
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.phase += f.swaySpeed;
          f.y += f.vy;
          f.x += f.vx + Math.sin(f.phase) * f.swayAmp;

          if (f.y > height + 16 || f.x < -20 || f.x > width + 20) {
            flakes[i] = createFlake(false);
            continue;
          }

          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = f.warm
            ? `rgba(255, 224, 138, ${f.alpha.toFixed(3)})`
            : `rgba(230, 242, 255, ${f.alpha.toFixed(3)})`;
          ctx.fill();
        }
      }
      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (!rafId && snowEnabled) {
        rafId = requestAnimationFrame(tick);
      }
    }

    resize();
    window.addEventListener('resize', resize);
    startLoop();
  }

  // ==========================================================================
  // DARKMOON MUSIC BOX ENGINE (MP3-First, Live Seek/Volume, Autoplay Unlock)
  // ==========================================================================
  const MUSIC_PREF_KEY = 'gwyndolin_wiki_music';
  const MUSIC_VOL_KEY = 'gwyndolin_wiki_music_vol';
  let updateMusicButtonUI = null;

  function initBackgroundMusic() {
    const audio = document.getElementById('wikiBgmAudio');
    const control = document.getElementById('musicControl');
    const toggleBtn = document.getElementById('musicToggleBtn');
    const drawerBtn = document.getElementById('musicDrawerBtn');
    const panel = document.getElementById('musicPanel');
    const topIcon = document.getElementById('musicTopIcon');
    const panelPlayBtn = document.getElementById('musicPanelPlayBtn');
    const muteBtn = document.getElementById('musicMuteBtn');
    const eyebrowEl = document.getElementById('musicEyebrow');
    const trackNameEl = document.getElementById('musicTrackName');
    const statusEl = document.getElementById('musicStatus');
    const seekSlider = document.getElementById('musicSeekSlider');
    const timeCurEl = document.getElementById('musicTimeCur');
    const timeDurEl = document.getElementById('musicTimeDur');
    const volSlider = document.getElementById('musicVolumeSlider');
    const volPctEl = document.getElementById('musicVolumePct');
    if (!audio || !control || !toggleBtn) return;

    const SVG_PLAY = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>';
    const SVG_PAUSE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
    const SVG_VOL_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
    const SVG_VOL_LOW = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
    const SVG_VOL_HIGH = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

    const cfg = DB.meta.music || {
      defaultVolume: 0.30,
      winter: {
        title: 'Last Christmas (Lo-Fi)',
        sources: ['assets/audio/LastChristmasLofi.mp3', 'assets/audio/LastChristmasLofi.ogg']
      },
      regular: {
        title: 'Darkmoon Deity',
        sources: ['assets/audio/GwyndolinTheme.mp3', 'assets/audio/GwyndolinTheme.ogg']
      }
    };

    const collectTrackSources = (track) => {
      if (!track) return [];
      const list = Array.isArray(track.sources)
        ? track.sources
        : [track.mp3, track.ogg].filter(Boolean);
      return list.map(url => ({ url, title: track.title || 'Anor Londo OST' }));
    };

    // Always prefer MP3 first (100% browser compatibility including Safari/iOS/Chrome/Edge/Firefox)
    const candidates = isWinterTheme
      ? [...collectTrackSources(cfg.winter), ...collectTrackSources(cfg.regular)]
      : [...collectTrackSources(cfg.regular), ...collectTrackSources(cfg.winter)];

    let candIdx = 0;
    let audioFailed = false;
    let waitingForGesture = false;
    let wantPlay = false;
    let isSeeking = false;
    let fadeTimer = null;
    let lastNonZeroVolume = 0.30;

    let savedVol = parseFloat(localStorage.getItem(MUSIC_VOL_KEY));
    if (Number.isNaN(savedVol)) savedVol = cfg.defaultVolume ?? 0.30;
    let targetVolume = Math.max(0, Math.min(1, savedVol));
    if (targetVolume > 0.02) lastNonZeroVolume = targetVolume;

    let userPref = localStorage.getItem(MUSIC_PREF_KEY); // null | 'on' | 'off'

    function fmtTime(sec) {
      if (!Number.isFinite(sec) || sec < 0) return '0:00';
      const total = Math.floor(sec);
      const m = Math.floor(total / 60);
      const s = total % 60;
      return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    function setSliderFill(slider, pct) {
      if (!slider) return;
      const clamped = Math.max(0, Math.min(100, pct));
      slider.style.setProperty('--fill', `${clamped.toFixed(1)}%`);
    }

    function syncVolumeUI() {
      const effectiveVol = audio.muted ? 0 : targetVolume;
      const pct = Math.round(effectiveVol * 100);
      if (volSlider) {
        volSlider.value = String(pct);
        setSliderFill(volSlider, pct);
      }
      if (volPctEl) volPctEl.textContent = `${pct}%`;
      if (muteBtn) {
        muteBtn.innerHTML = pct === 0 ? SVG_VOL_OFF : (pct < 50 ? SVG_VOL_LOW : SVG_VOL_HIGH);
      }
    }

    function syncSeekUI() {
      const dur = audio.duration;
      const cur = audio.currentTime || 0;
      if (timeCurEl) timeCurEl.textContent = fmtTime(cur);
      if (timeDurEl) timeDurEl.textContent = Number.isFinite(dur) ? fmtTime(dur) : '0:00';
      if (seekSlider && !isSeeking) {
        if (Number.isFinite(dur) && dur > 0) {
          const ratio = Math.max(0, Math.min(1, cur / dur));
          seekSlider.value = String(Math.round(ratio * 1000));
          setSliderFill(seekSlider, ratio * 100);
        } else {
          seekSlider.value = '0';
          setSliderFill(seekSlider, 0);
        }
      }
    }

    function clearFade() {
      if (fadeTimer) {
        clearInterval(fadeTimer);
        fadeTimer = null;
      }
    }

    function applyVolumeImmediate(v) {
      const clamped = Math.max(0, Math.min(1, v));
      try { audio.volume = clamped; } catch (_) {}
    }

    function fadeVolumeTo(goal, durationMs, onDone) {
      clearFade();
      const startVol = Number.isFinite(audio.volume) ? audio.volume : 0;
      const steps = 10;
      let step = 0;
      const stepMs = Math.max(16, Math.round(durationMs / steps));
      fadeTimer = setInterval(() => {
        step++;
        const k = step / steps;
        applyVolumeImmediate(startVol + (goal - startVol) * k);
        if (step >= steps) {
          clearFade();
          applyVolumeImmediate(goal);
          if (onDone) onDone();
        }
      }, stepMs);
    }

    updateMusicButtonUI = function () {
      const t = T();
      const isPlaying = !audio.paused && !audio.ended;

      control.classList.toggle('is-playing', isPlaying);
      control.classList.toggle('is-waiting', !isPlaying && waitingForGesture && !audioFailed);

      const iconSvg = isPlaying ? SVG_PAUSE : SVG_PLAY;
      if (topIcon) topIcon.innerHTML = iconSvg;
      if (panelPlayBtn) panelPlayBtn.innerHTML = iconSvg;

      const playLabel = isPlaying
        ? (t.musicPauseTitle || 'Pause background music')
        : (t.musicPlayTitle || 'Play background music');

      toggleBtn.title = playLabel;
      toggleBtn.setAttribute('aria-label', playLabel);
      if (panelPlayBtn) {
        panelPlayBtn.title = playLabel;
        panelPlayBtn.setAttribute('aria-label', playLabel);
      }
      if (drawerBtn) {
        const dTitle = t.musicDrawerTitle || 'Open music player controls';
        drawerBtn.title = dTitle;
        drawerBtn.setAttribute('aria-label', dTitle);
      }
      if (muteBtn) {
        const mTitle = t.musicMuteTitle || 'Mute / Unmute';
        muteBtn.title = mTitle;
        muteBtn.setAttribute('aria-label', mTitle);
      }
      if (volSlider && t.musicVolumeLabel) {
        volSlider.setAttribute('aria-label', t.musicVolumeLabel);
      }
      if (eyebrowEl) {
        eyebrowEl.textContent = isWinterTheme
          ? (t.musicEyebrowWinter || 'WINTER EVENT OST')
          : (t.musicEyebrow || 'ANOR LONDO MUSIC BOX');
      }
      if (trackNameEl && candidates[candIdx]) {
        trackNameEl.textContent = candidates[candIdx].title;
      }
      if (statusEl) {
        statusEl.classList.toggle('status-error', audioFailed);
        if (audioFailed) {
          statusEl.textContent = t.musicStatusError || 'Track not found in assets/audio/';
        } else if (isPlaying) {
          statusEl.textContent = t.musicStatusPlaying || 'Now Playing';
        } else if (waitingForGesture) {
          statusEl.textContent = t.musicStatusWaiting || 'Click anywhere to start';
        } else {
          statusEl.textContent = t.musicStatusPaused || 'Paused';
        }
      }
    };

    function setPanelOpen(open) {
      control.classList.toggle('is-open', open);
      if (drawerBtn) drawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function loadCandidate(idx) {
      candIdx = idx;
      if (candIdx >= candidates.length) {
        audioFailed = true;
        waitingForGesture = false;
        wantPlay = false;
        removeUnlockListeners();
        updateMusicButtonUI();
        return false;
      }
      audioFailed = false;
      audio.src = candidates[candIdx].url;
      audio.load();
      if (trackNameEl) trackNameEl.textContent = candidates[candIdx].title;
      return true;
    }

    async function startPlayback(fromUserGesture = false) {
      if (audioFailed) {
        // Allow retry from first candidate on manual click
        if (fromUserGesture) {
          loadCandidate(0);
        } else {
          return;
        }
      }
      wantPlay = true;
      clearFade();
      audio.muted = false;
      if (targetVolume <= 0) {
        targetVolume = lastNonZeroVolume || cfg.defaultVolume || 0.30;
        localStorage.setItem(MUSIC_VOL_KEY, String(targetVolume));
        syncVolumeUI();
      }

      applyVolumeImmediate(fromUserGesture ? targetVolume * 0.25 : 0);
      try {
        await audio.play();
        waitingForGesture = false;
        removeUnlockListeners();
        fadeVolumeTo(targetVolume, 380);
        updateMusicButtonUI();
      } catch (err) {
        // Distinguish autoplay block (NotAllowedError) from missing/corrupt source
        const name = err && err.name ? err.name : '';
        if (name === 'NotAllowedError' || (!fromUserGesture && userPref !== 'off')) {
          waitingForGesture = true;
          attachUnlockListeners();
        }
        updateMusicButtonUI();
      }
    }

    function pausePlayback() {
      wantPlay = false;
      waitingForGesture = false;
      removeUnlockListeners();
      if (audio.paused) {
        updateMusicButtonUI();
        return;
      }
      fadeVolumeTo(0, 200, () => {
        audio.pause();
        applyVolumeImmediate(targetVolume);
        updateMusicButtonUI();
      });
    }

    function togglePlayPause() {
      if (audio.paused) {
        userPref = 'on';
        localStorage.setItem(MUSIC_PREF_KEY, 'on');
        startPlayback(true);
      } else {
        userPref = 'off';
        localStorage.setItem(MUSIC_PREF_KEY, 'off');
        pausePlayback();
      }
    }

    function onFirstUserGesture(e) {
      if (e.target && e.target.closest && e.target.closest('#musicControl')) return;
      if (userPref === 'off' || audioFailed) {
        removeUnlockListeners();
        return;
      }
      if (audio.paused) {
        startPlayback(true);
      } else {
        removeUnlockListeners();
      }
    }

    let unlockAttached = false;
    function attachUnlockListeners() {
      if (unlockAttached) return;
      unlockAttached = true;
      document.addEventListener('pointerdown', onFirstUserGesture, true);
      document.addEventListener('keydown', onFirstUserGesture, true);
    }

    function removeUnlockListeners() {
      if (!unlockAttached) return;
      unlockAttached = false;
      document.removeEventListener('pointerdown', onFirstUserGesture, true);
      document.removeEventListener('keydown', onFirstUserGesture, true);
    }

    // Native audio events keep UI 100% synced at all times
    audio.addEventListener('play', updateMusicButtonUI);
    audio.addEventListener('playing', updateMusicButtonUI);
    audio.addEventListener('pause', updateMusicButtonUI);
    audio.addEventListener('loadedmetadata', syncSeekUI);
    audio.addEventListener('durationchange', syncSeekUI);
    audio.addEventListener('timeupdate', syncSeekUI);

    audio.addEventListener('error', () => {
      if (candIdx + 1 < candidates.length) {
        loadCandidate(candIdx + 1);
        if (wantPlay) {
          startPlayback(true);
        }
      } else {
        audioFailed = true;
        waitingForGesture = false;
        wantPlay = false;
        removeUnlockListeners();
        updateMusicButtonUI();
      }
    });

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePlayPause();
    });

    panelPlayBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePlayPause();
    });

    drawerBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelOpen(!control.classList.contains('is-open'));
    });

    muteBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearFade();
      if (audio.muted || targetVolume === 0) {
        audio.muted = false;
        if (targetVolume === 0) {
          targetVolume = lastNonZeroVolume || cfg.defaultVolume || 0.30;
          localStorage.setItem(MUSIC_VOL_KEY, String(targetVolume));
        }
        applyVolumeImmediate(targetVolume);
      } else {
        audio.muted = true;
      }
      syncVolumeUI();
    });

    function handleVolumeInput() {
      const val = Math.max(0, Math.min(100, Number(volSlider.value) || 0));
      targetVolume = val / 100;
      if (targetVolume > 0.01) {
        lastNonZeroVolume = targetVolume;
        audio.muted = false;
      }
      localStorage.setItem(MUSIC_VOL_KEY, String(targetVolume));
      clearFade();
      applyVolumeImmediate(targetVolume);
      syncVolumeUI();
    }

    if (volSlider) {
      volSlider.addEventListener('input', handleVolumeInput);
      volSlider.addEventListener('change', handleVolumeInput);
    }

    if (seekSlider) {
      const startSeek = () => { isSeeking = true; };
      const moveSeek = () => {
        const ratio = Math.max(0, Math.min(1, (Number(seekSlider.value) || 0) / 1000));
        setSliderFill(seekSlider, ratio * 100);
        if (Number.isFinite(audio.duration) && audio.duration > 0 && timeCurEl) {
          timeCurEl.textContent = fmtTime(ratio * audio.duration);
        }
      };
      const commitSeek = () => {
        const ratio = Math.max(0, Math.min(1, (Number(seekSlider.value) || 0) / 1000));
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          audio.currentTime = ratio * audio.duration;
        }
        isSeeking = false;
        syncSeekUI();
      };
      seekSlider.addEventListener('pointerdown', startSeek);
      seekSlider.addEventListener('input', moveSeek);
      seekSlider.addEventListener('change', commitSeek);
      seekSlider.addEventListener('pointerup', commitSeek);
    }

    // Close panel when clicking outside or pressing Escape
    document.addEventListener('click', (e) => {
      if (control.classList.contains('is-open') && !control.contains(e.target)) {
        setPanelOpen(false);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && control.classList.contains('is-open')) {
        setPanelOpen(false);
      }
    });

    // Prevent clicks inside the panel from closing it
    panel?.addEventListener('click', (e) => e.stopPropagation());

    syncVolumeUI();
    syncSeekUI();
    loadCandidate(0);
    updateMusicButtonUI();

    if (userPref !== 'off') {
      startPlayback(false);
    }
  }

  initWinterSnowfall();
  initBackgroundMusic();

  render();
})();
