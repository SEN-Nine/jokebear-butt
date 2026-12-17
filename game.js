(() => {
  const STORAGE_TOTAL_KEY = "jokebear_butt_total_v1";
  const STORAGE_BEST_KEY = "jokebear_butt_best10s_v1";
  const STORAGE_TOOL_KEY = "jokebear_butt_tool_v1";

  const TOOL_WORDS = {
    finger: ["Duang~", "Q弹!", "戳!", "噗叽~", "弹!", "好软!", "啵唧~", "晃悠~"],
    whip:   ["啪!!", "咻啪!", "抽一下!", "好弹!!", "啪叽!", "Duang!!", "嗷呜~"],
    foxtail:["痒~", "挠挠~", "好痒!", "沙沙~", "呼呼~", "毛茸茸~", "噗哧~"]
  };

  const TICKLE_HOVER_WORDS = ["痒~", "挠挠~", "沙沙~", "呼呼~", "好痒!"];

  const FEVER_WORDS = [
    "超级Q弹!!",
    "屁股发光了!",
    "弹力爆表!",
    "停不下来!",
    "布丁觉醒!"
  ];

  const CHALLENGE_RANKS = [
    { min: 0,  tag: "🐾 轻拍路人",   msg: "轻轻摸了一下自嘲熊的屁股" },
    { min: 18, tag: "🍡 麻薯学徒",   msg: "手感刚刚热起来，还能更弹！" },
    { min: 35, tag: "🍮 布丁大师",   msg: "这频率，屁股已经完全变成布丁了！" },
    { min: 55, tag: "💥 Q弹之神",    msg: "残影都出来了，自嘲熊直呼好弹！" },
    { min: 75, tag: "👑 弹力传说",   msg: "突破物理极限的黄金拍屁股手速！" }
  ];

  // DOM Elements
  const stageWrap = document.getElementById("stageWrap");
  const bearShadow = document.getElementById("bearShadow");
  const glCanvas = document.getElementById("glCanvas");
  const fxCanvas = document.getElementById("fxCanvas");
  const fxCtx = fxCanvas.getContext("2d");

  const totalCounterEl = document.getElementById("totalCounter").querySelector("strong");
  const modeFreeBtn = document.getElementById("modeFreeBtn");
  const modeChallengeBtn = document.getElementById("modeChallengeBtn");
  const soundToggleBtn = document.getElementById("soundToggleBtn");
  const soundIcon = document.getElementById("soundIcon");

  const challengeBar = document.getElementById("challengeBar");
  const challengeTimerEl = document.getElementById("challengeTimer");
  const challengeProgressFill = document.getElementById("challengeProgressFill");
  const challengeScoreEl = document.getElementById("challengeScore");
  const challengeBestEl = document.getElementById("challengeBest");
  const challengeReadyPill = document.getElementById("challengeReadyPill");

  const comboBadge = document.getElementById("comboBadge");
  const comboNumEl = document.getElementById("comboNum");
  const comboLabelEl = document.getElementById("comboLabel");
  const startHint = document.getElementById("startHint");
  const hintFingerIcon = document.getElementById("hintFingerIcon");
  const fingerCursor = document.getElementById("fingerCursor");
  const fingerCursorImg = document.getElementById("fingerCursorImg");
  const toolDock = document.getElementById("toolDock");
  const toolBtns = Array.from(document.querySelectorAll(".tool-btn"));
  const thumbFinger = document.getElementById("thumbFinger");
  const thumbWhip = document.getElementById("thumbWhip");
  const thumbFoxtail = document.getElementById("thumbFoxtail");

  const resultOverlay = document.getElementById("resultOverlay");
  const resultRankTag = document.getElementById("resultRankTag");
  const resultScoreNum = document.getElementById("resultScoreNum");
  const resultSub = document.getElementById("resultSub");
  const resultNewRecord = document.getElementById("resultNewRecord");
  const retryChallengeBtn = document.getElementById("retryChallengeBtn");
  const backToFreeBtn = document.getElementById("backToFreeBtn");

  const energyFill = document.getElementById("energyFill");
  const autoPatBtn = document.getElementById("autoPatBtn");
  const presetBtns = Array.from(document.querySelectorAll(".preset-btn"));

  // Safe localStorage wrapper (prevents crashes in strict mobile WebViews)
  function safeGetStorage(key, fallback = "") {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }
  function safeSetStorage(key, val) {
    try { localStorage.setItem(key, val); } catch (e) {}
  }

  // State
  const audio = new window.BounceAudio();
  let engine = null;
  let totalBounces = parseInt(safeGetStorage(STORAGE_TOTAL_KEY, "0"), 10) || 0;
  let bestChallenge = parseInt(safeGetStorage(STORAGE_BEST_KEY, "0"), 10) || 0;

  let mode = "free"; // "free" | "challenge"
  let combo = 0;
  let lastBounceTime = 0;
  let hasInteracted = false;
  let autoPatActive = false;
  let autoPatTimer = 0;

  // 10-second Challenge state
  const challenge = {
    state: "idle", // "idle" | "running" | "finished"
    timeLeft: 10.0,
    score: 0
  };

  // Visual FX pools (hand-drawn comic rings, particles, floating words)
  const rings = [];
  const particles = [];
  const texts = [];

  // Pointer drag tracking + HD yellow finger cursor spring state
  let activePointerId = null;
  let pointerDownPos = { x: 0, y: 0 };
  let isDraggingBear = false;
  let dragMoved = false;

  const pointerTools = window.POINTER_TOOLS || {
    finger:  { name: "小手指", src: window.FINGER_POINTER_DATA_URL || "assets/finger-pointer.png", u: 0.0284, v: 0.1074, aspect: 2.3398, widthPx: 112 },
    whip:    { name: "小皮鞭", src: "assets/whip-pointer.svg",    u: 0.042, v: 0.125, aspect: 1.4444, widthPx: 142 },
    foxtail: { name: "狗尾草", src: "assets/foxtail-pointer.svg", u: 0.088, v: 0.160, aspect: 1.7333, widthPx: 124 }
  };

  if (thumbFinger) thumbFinger.src = pointerTools.finger.src;
  if (thumbWhip) thumbWhip.src = pointerTools.whip.src;
  if (thumbFoxtail) thumbFoxtail.src = pointerTools.foxtail.src;

  const savedTool = safeGetStorage(STORAGE_TOOL_KEY, "");
  let currentTool = pointerTools[savedTool] ? savedTool : "finger";

  const finger = {
    x: 0,
    y: 0,
    visible: false,
    hoveringMouse: false,
    autoFadeTimer: 0,
    // Springy animation state (poke / whip-crack / foxtail tickle swish)
    poke: 0,
    vPoke: 0,
    tilt: 0,
    vTilt: 0,
    swishPhase: 0,
    swishAmp: 0,
    widthPx: 112
  };

  let lastTickleHoverTime = 0;
  let lastTicklePos = { x: 0, y: 0 };

  function applyTool(toolKey, showPreview = false) {
    if (!pointerTools[toolKey]) return;
    currentTool = toolKey;
    safeSetStorage(STORAGE_TOOL_KEY, toolKey);
    const cfg = pointerTools[toolKey];
    fingerCursorImg.src = cfg.src;
    finger.widthPx = cfg.widthPx;
    fingerCursor.style.width = `${cfg.widthPx}px`;
    if (hintFingerIcon) hintFingerIcon.src = cfg.src;

    const hintSpan = startHint ? startHint.querySelector("span") : null;
    if (hintSpan) {
      if (toolKey === "whip") hintSpan.textContent = "用小皮鞭抽一下屁股！";
      else if (toolKey === "foxtail") hintSpan.textContent = "用狗尾草戳一戳或滑过挠痒痒！";
      else hintSpan.textContent = "用黄色小手指戳一下屁股！";
    }

    toolBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === toolKey);
    });

    if (showPreview && engine) {
      bounceRandomSpot(0.95);
    }
  }

  applyTool(currentTool, false);

  toolBtns.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      applyTool(btn.dataset.tool, true);
    });
  });

  function positionFingerElement() {
    const cfg = pointerTools[currentTool] || pointerTools.finger;
    const w = cfg.widthPx;
    const h = w / cfg.aspect;
    const hotX = w * cfg.u;
    const hotY = h * cfg.v;

    const jabX = finger.poke * 0.92;
    const jabY = finger.poke * 0.36;
    const drawX = finger.x - hotX + jabX;
    const drawY = finger.y - hotY + jabY;

    let extraTilt = 0;
    if (finger.swishAmp > 0.1) {
      extraTilt = Math.sin(finger.swishPhase) * finger.swishAmp;
    }

    const pivotX = currentTool === "whip" ? w * 0.68 : (currentTool === "foxtail" ? w * 0.72 : hotX);
    const pivotY = currentTool === "whip" ? h * 0.66 : (currentTool === "foxtail" ? h * 0.84 : hotY);

    fingerCursor.style.transformOrigin = `${pivotX.toFixed(1)}px ${pivotY.toFixed(1)}px`;
    fingerCursor.style.transform = `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0) rotate(${(finger.tilt + extraTilt).toFixed(2)}deg)`;
  }

  function pokeFingerCursor(x, y, fromMouse = true) {
    finger.x = x;
    finger.y = y;
    finger.visible = true;
    if (!fromMouse) {
      finger.autoFadeTimer = 0.45;
    }
    if (currentTool === "whip") {
      finger.vPoke = -320;
      finger.vTilt = -540;
    } else if (currentTool === "foxtail") {
      finger.vPoke = -150;
      finger.vTilt = -180;
      finger.swishAmp = Math.min(20, finger.swishAmp + 15);
    } else {
      finger.vPoke = -240;
      finger.vTilt = -160;
    }
    // Position BEFORE revealing so pointer never flashes at (0, 0)
    positionFingerElement();
    fingerCursor.classList.add("visible");
  }

  function updateFingerCursor(dt) {
    if (!finger.hoveringMouse && finger.autoFadeTimer > 0) {
      finger.autoFadeTimer -= dt;
      if (finger.autoFadeTimer <= 0) {
        finger.visible = false;
        fingerCursor.classList.remove("visible");
      }
    }

    if (!finger.visible) return;

    const kPoke = currentTool === "whip" ? 390 : 320;
    const dPoke = currentTool === "whip" ? 21 : 20;
    const kTilt = currentTool === "whip" ? 360 : 280;
    const dTilt = currentTool === "whip" ? 19 : 18;

    const targetPoke = isDraggingBear ? -8 : 0;
    const targetTilt = isDraggingBear ? (currentTool === "whip" ? -18 : -8) : 0;
    finger.vPoke += ((targetPoke - finger.poke) * kPoke - finger.vPoke * dPoke) * dt;
    finger.poke += finger.vPoke * dt;
    finger.vTilt += ((targetTilt - finger.tilt) * kTilt - finger.vTilt * dTilt) * dt;
    finger.tilt += finger.vTilt * dt;

    if (finger.swishAmp > 0.1) {
      finger.swishPhase += dt * 36;
      finger.swishAmp = Math.max(0, finger.swishAmp - dt * 36);
    }

    positionFingerElement();
  }

  totalCounterEl.textContent = String(totalBounces);
  challengeBestEl.textContent = String(bestChallenge);

  // Load bear image from embedded data URL (with sync-complete + ResizeObserver guards for mobile WebViews)
  let engineStarted = false;
  function initEngineWithImage(img) {
    if (engineStarted) return;
    if (!img || !(img.naturalWidth || img.width)) return;
    engineStarted = true;
    engine = new window.JellyBearEngine(glCanvas, img);
    handleResize();
    requestAnimationFrame(handleResize);
    setTimeout(handleResize, 120);
    startLoop();
  }

  const bearImg = new Image();
  bearImg.onload = () => initEngineWithImage(bearImg);
  bearImg.onerror = () => {
    if (bearImg.src !== "assets/bear.png") {
      bearImg.src = "assets/bear.png";
    }
  };
  bearImg.src = window.BEAR_IMAGE_DATA_URL || "assets/bear.png";
  if (bearImg.complete && bearImg.naturalWidth > 0) {
    initEngineWithImage(bearImg);
  }

  function handleResize() {
    const rect = stageWrap.getBoundingClientRect();
    const w = Math.max(1, rect.width || stageWrap.clientWidth || window.innerWidth - 24);
    const h = Math.max(1, rect.height || stageWrap.clientHeight || 360);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    fxCanvas.width = Math.round(w * dpr);
    fxCanvas.height = Math.round(h * dpr);
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (engine) {
      engine.resize(w, h);
    }
  }

  window.addEventListener("resize", handleResize);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => handleResize()).observe(stageWrap);
  }

  // Spawn cute comic hit effects at (x, y) tailored to active pointer tool
  function spawnHitEffects(x, y, currentCombo, isFever, tool = currentTool) {
    // 1) Expanding hand-drawn impact ring
    const ringColor = tool === "whip"
      ? "#ff3b6b"
      : (tool === "foxtail" ? "#8ca35b" : (isFever ? "#ff6b95" : "#1b1b1b"));
    rings.push({
      x,
      y,
      r: tool === "whip" ? 14 : 10,
      maxR: tool === "whip" ? (isFever ? 84 : 66) : (isFever ? 68 : 50),
      life: 1.0,
      color: ringColor
    });

    // 2) Comic particles (tailored per tool)
    const count = tool === "whip" ? (isFever ? 11 : 7) : (isFever ? 9 : 5);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = (tool === "whip" ? 120 : 85) + Math.random() * (isFever ? 165 : 105);
      let shapes, colors;
      if (tool === "whip") {
        shapes = ["spark", "star", "spark"];
        colors = ["#ff3b6b", "#1b1b1b", "#ffd166"];
      } else if (tool === "foxtail") {
        shapes = ["dot", "heart", "star"];
        colors = ["#b8ca84", "#ffe066", "#ff9ebb"];
      } else {
        shapes = isFever ? ["heart", "star", "dot"] : ["dot", "star", "spark"];
        colors = ["#ff8fab", "#ffd166", "#1b1b1b"];
      }
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: (tool === "whip" ? 6.5 : 5) + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        life: 1.0,
        shape: shapes[i % shapes.length],
        color: colors[i % colors.length]
      });
    }

    // 3) Floating comic sound word
    const basePool = TOOL_WORDS[tool] || TOOL_WORDS.finger;
    const pool = isFever && Math.random() < 0.42 ? FEVER_WORDS : basePool;
    const word = pool[Math.floor(Math.random() * pool.length)];
    texts.push({
      x: x + (Math.random() - 0.5) * 34,
      y: y - 16,
      vx: (Math.random() - 0.5) * 38,
      vy: -78 - Math.random() * 28,
      text: word,
      scale: tool === "whip" ? 1.12 : (isFever ? 1.15 : 0.96),
      rot: (Math.random() - 0.5) * 0.28,
      life: 1.0,
      isFever: isFever || tool === "whip"
    });
  }

  function spawnTickleHoverFX(x, y) {
    for (let i = 0; i < 3; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 35 + Math.random() * 55;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 25,
        size: 3.5 + Math.random() * 3.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 6,
        life: 0.85,
        shape: i === 0 ? "star" : "dot",
        color: i % 2 === 0 ? "#b8ca84" : "#ffe066"
      });
    }
    if (Math.random() < 0.7) {
      const word = TICKLE_HOVER_WORDS[Math.floor(Math.random() * TICKLE_HOVER_WORDS.length)];
      texts.push({
        x: x + (Math.random() - 0.5) * 26,
        y: y - 14,
        vx: (Math.random() - 0.5) * 24,
        vy: -56 - Math.random() * 20,
        text: word,
        scale: 0.86,
        rot: (Math.random() - 0.5) * 0.24,
        life: 0.88,
        isFever: false
      });
    }
  }

  function updateComboUI() {
    if (combo >= 2) {
      comboBadge.classList.remove("hidden");
      comboNumEl.textContent = `x${combo}`;
      const isFever = combo >= 15;
      comboBadge.classList.toggle("fever", isFever);
      comboLabelEl.textContent = isFever ? "狂热弹跳!" : (combo >= 8 ? "好Q弹!" : "连击!");

      comboBadge.classList.remove("pop");
      // Trigger reflow for crisp pop animation
      void comboBadge.offsetWidth;
      comboBadge.classList.add("pop");
      clearTimeout(comboBadge._popTimer);
      comboBadge._popTimer = setTimeout(() => comboBadge.classList.remove("pop"), 120);
    } else {
      comboBadge.classList.add("hidden");
    }
  }

  function triggerBounce(x, y, strength = 1.0) {
    if (!engine) return;
    if (mode === "challenge" && challenge.state === "finished") return;

    if (!hasInteracted) {
      hasInteracted = true;
      startHint.classList.add("hidden");
    }

    // Challenge auto-start on first tap
    if (mode === "challenge" && challenge.state === "idle") {
      challenge.state = "running";
      challenge.timeLeft = 10.0;
      challenge.score = 0;
      challengeReadyPill.classList.add("hidden");
    }

    const now = performance.now();
    if (now - lastBounceTime < 900) {
      combo += 1;
    } else {
      combo = 1;
    }
    lastBounceTime = now;

    totalBounces += 1;
    totalCounterEl.textContent = String(totalBounces);
    safeSetStorage(STORAGE_TOTAL_KEY, String(totalBounces));

    if (mode === "challenge" && challenge.state === "running") {
      challenge.score += 1;
      challengeScoreEl.textContent = String(challenge.score);
    }

    const isFever = combo >= 15;
    engine.pokeAt(x, y, strength * (isFever ? 1.14 : 1.0), combo, currentTool);
    if (currentTool === "whip") {
      audio.playWhipCrack(engine.presetKey, combo, strength);
    } else if (currentTool === "foxtail") {
      audio.playTickle(combo, true);
    } else {
      audio.playBounce(engine.presetKey, combo, strength);
    }
    spawnHitEffects(x, y, combo, isFever, currentTool);
    updateComboUI();
  }

  function bounceRandomSpot(strength = 1.0) {
    if (!engine) return;
    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * engine.bearSize * 0.24;
    const x = engine.cx + Math.cos(angle) * r;
    const y = engine.cy + Math.sin(angle) * r;
    triggerBounce(x, y, strength);
    pokeFingerCursor(x, y, false);
  }

  // Pointer interaction (tap to bounce, hold & drag to squish/pull and release to boing!)
  function getStageCoords(e) {
    const rect = stageWrap.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  function isOverStageUI(target) {
    return Boolean(target && target.closest && (target.closest(".result-overlay") || target.closest(".tool-dock")));
  }

  function showMouseFinger(e) {
    // Strictly only activate hover cursor for real mouse pointers (never mobile touch/synthetic 0,0)
    if (e.pointerType !== "mouse") return;
    if (e.clientX === 0 && e.clientY === 0) return;
    if (isOverStageUI(e.target)) {
      hideMouseFinger();
      return;
    }
    const pt = getStageCoords(e);
    finger.x = pt.x;
    finger.y = pt.y;
    finger.hoveringMouse = true;
    finger.visible = true;
    stageWrap.classList.add("custom-cursor-active");
    positionFingerElement();
    fingerCursor.classList.add("visible");
  }

  function hideMouseFinger() {
    finger.hoveringMouse = false;
    stageWrap.classList.remove("custom-cursor-active");
    if (finger.autoFadeTimer <= 0) {
      finger.visible = false;
      fingerCursor.classList.remove("visible");
    }
  }

  stageWrap.addEventListener("pointerenter", showMouseFinger);
  stageWrap.addEventListener("pointerleave", hideMouseFinger);

  stageWrap.addEventListener("pointerdown", (e) => {
    if (!engine) return;
    if (isOverStageUI(e.target)) return;
    if (e.button !== undefined && e.button !== 0) return;

    const pt = getStageCoords(e);
    const isMouse = e.pointerType === "mouse";
    if (isMouse) {
      showMouseFinger(e);
    }
    pokeFingerCursor(pt.x, pt.y, isMouse);

    const hit = engine.hitTest(pt.x, pt.y);

    // If user clicks right on the bear's butt: immediate bounce + enable drag squish!
    if (hit) {
      activePointerId = e.pointerId;
      stageWrap.setPointerCapture(e.pointerId);
      pointerDownPos = pt;
      dragMoved = false;
      isDraggingBear = true;

      triggerBounce(pt.x, pt.y, 1.0);
      engine.startDrag(pt.x, pt.y);
      stageWrap.classList.add("dragging");
    } else if (mode === "challenge" && challenge.state === "running") {
      // In fast challenge mode, be slightly forgiving if finger slips just near the bear
      const dist = Math.hypot(pt.x - engine.cx, pt.y - engine.cy);
      if (dist < engine.bearSize * 0.62) {
        triggerBounce(pt.x, pt.y, 0.92);
      }
    } else {
      // Clicking outside nudges the bear gently toward the click to invite tapping the butt
      const dx = pt.x - engine.cx;
      const dy = pt.y - engine.cy;
      engine.g.vrot += Math.sign(dx) * 0.9;
      engine.g.voy -= 35;
    }
  });

  stageWrap.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") {
      showMouseFinger(e);
    }
    const pt = getStageCoords(e);

    // Special foxtail grass hover-rub tickle on the bear's butt!
    if (engine && currentTool === "foxtail" && !isDraggingBear && !isOverStageUI(e.target)) {
      const now = performance.now();
      const moved = Math.hypot(pt.x - lastTicklePos.x, pt.y - lastTicklePos.y);
      if (moved > 18 && now - lastTickleHoverTime > 155 && engine.hitTest(pt.x, pt.y)) {
        lastTickleHoverTime = now;
        lastTicklePos = pt;
        finger.swishAmp = Math.min(18, finger.swishAmp + 10);
        engine.tickleAt(pt.x, pt.y);
        audio.playTickle(combo, false);
        spawnTickleHoverFX(pt.x, pt.y);
      }
    }

    if (!engine || !isDraggingBear || e.pointerId !== activePointerId) return;
    if (Math.hypot(pt.x - pointerDownPos.x, pt.y - pointerDownPos.y) > 10) {
      dragMoved = true;
    }
    engine.updateDrag(pt.x, pt.y);
  });

  function finishPointer(e) {
    if (!engine || !isDraggingBear || e.pointerId !== activePointerId) return;
    const snap = engine.endDrag();
    if (dragMoved && snap > 0.2) {
      audio.playRelease(snap);
      spawnHitEffects(engine.cx + engine.g.ox, engine.cy + engine.g.oy, combo, snap > 0.9);
    }
    isDraggingBear = false;
    activePointerId = null;
    stageWrap.classList.remove("dragging");
  }

  stageWrap.addEventListener("pointerup", finishPointer);
  stageWrap.addEventListener("pointercancel", finishPointer);

  // Keyboard support (Space / Enter to bounce, 1/2/3 to switch tools)
  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.key === "1") { applyTool("finger", true); return; }
    if (e.key === "2") { applyTool("whip", true); return; }
    if (e.key === "3") { applyTool("foxtail", true); return; }
    if (e.code === "Space" || e.code === "Enter") {
      if (resultOverlay && !resultOverlay.classList.contains("hidden")) return;
      e.preventDefault();
      bounceRandomSpot(1.05);
    }
  });

  // Preset buttons
  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.preset;
      if (!engine || !key) return;
      engine.setPreset(key);
      presetBtns.forEach((b) => b.classList.toggle("active", b === btn));
      // Give a tiny preview bounce so the user immediately feels the new texture!
      bounceRandomSpot(0.95);
    });
  });

  // Sound toggle
  soundToggleBtn.addEventListener("click", () => {
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    soundToggleBtn.classList.toggle("muted", nextMuted);
    soundIcon.textContent = nextMuted ? "🔇" : "🔊";
  });

  // Auto-pat toggle (disabled during 10s challenge)
  function setAutoPat(active) {
    autoPatActive = active;
    autoPatBtn.classList.toggle("active", active);
    autoPatBtn.textContent = active ? "停止自动" : "自动拍";
  }

  autoPatBtn.addEventListener("click", () => {
    if (mode === "challenge") return;
    setAutoPat(!autoPatActive);
  });

  // Mode switching
  function switchMode(newMode) {
    mode = newMode;
    modeFreeBtn.classList.toggle("active", mode === "free");
    modeFreeBtn.setAttribute("aria-selected", String(mode === "free"));
    modeChallengeBtn.classList.toggle("active", mode === "challenge");
    modeChallengeBtn.setAttribute("aria-selected", String(mode === "challenge"));

    resultOverlay.classList.add("hidden");

    if (mode === "challenge") {
      setAutoPat(false);
      autoPatBtn.classList.add("hidden");
      challengeBar.classList.remove("hidden");
      startHint.classList.add("hidden");
      resetChallenge();
    } else {
      autoPatBtn.classList.remove("hidden");
      challengeBar.classList.add("hidden");
      challengeReadyPill.classList.add("hidden");
      challenge.state = "idle";
    }
  }

  function resetChallenge() {
    challenge.state = "idle";
    challenge.timeLeft = 10.0;
    challenge.score = 0;
    challengeTimerEl.textContent = "10.0s";
    challengeScoreEl.textContent = "0";
    challengeProgressFill.style.width = "100%";
    challengeReadyPill.classList.remove("hidden");
    resultOverlay.classList.add("hidden");
  }

  function finishChallenge() {
    challenge.state = "finished";
    challenge.timeLeft = 0;
    challengeTimerEl.textContent = "0.0s";
    challengeProgressFill.style.width = "0%";
    hideMouseFinger();

    const score = challenge.score;
    const isNewRecord = score > bestChallenge && score > 0;
    if (isNewRecord) {
      bestChallenge = score;
      safeSetStorage(STORAGE_BEST_KEY, String(bestChallenge));
      challengeBestEl.textContent = String(bestChallenge);
    }

    let rank = CHALLENGE_RANKS[0];
    for (const r of CHALLENGE_RANKS) {
      if (score >= r.min) rank = r;
    }

    resultRankTag.textContent = rank.tag;
    resultScoreNum.textContent = String(score);
    resultSub.textContent = `手速 ${(score / 10).toFixed(1)} 下/秒 · ${rank.msg}`;
    resultNewRecord.classList.toggle("hidden", !isNewRecord);
    resultOverlay.classList.remove("hidden");
    audio.playFinishFanfare();
  }

  modeFreeBtn.addEventListener("click", () => switchMode("free"));
  modeChallengeBtn.addEventListener("click", () => switchMode("challenge"));
  retryChallengeBtn.addEventListener("click", () => resetChallenge());
  backToFreeBtn.addEventListener("click", () => switchMode("free"));

  // Overlay 2D drawing helpers
  function drawHeart(ctx, size) {
    ctx.beginPath();
    ctx.moveTo(0, size * 0.35);
    ctx.bezierCurveTo(-size, -size * 0.45, -size * 0.55, -size * 1.15, 0, -size * 0.42);
    ctx.bezierCurveTo(size * 0.55, -size * 1.15, size, -size * 0.45, 0, size * 0.35);
    ctx.closePath();
    ctx.fill();
  }

  function drawStar(ctx, size) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? size : size * 0.42;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function renderFX(dt) {
    const w = engine.width;
    const h = engine.height;
    fxCtx.clearRect(0, 0, w, h);

    // 1) Update hardware-accelerated ground shadow behind the bear
    const sh = engine.getShadowState();
    const scaleX = sh.rx / 100;
    const scaleY = sh.ry / 18;
    bearShadow.style.transform = `translate3d(${(sh.x - 100).toFixed(1)}px, ${(sh.y - 18).toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
    bearShadow.style.opacity = String(Math.min(1, sh.alpha * 6.5).toFixed(2));

    // 2) Hand-drawn comic wobble lines around bear when bouncing hard!
    const wobble = engine.getWobbleIntensity();
    if (wobble > 0.24) {
      const alpha = Math.min(0.85, (wobble - 0.24) * 1.25);
      const rOuter = engine.bearSize * 0.51;
      const cx = engine.cx + engine.g.ox;
      const cy = engine.cy + engine.g.oy;

      fxCtx.save();
      fxCtx.strokeStyle = `rgba(27, 27, 27, ${alpha.toFixed(2)})`;
      fxCtx.lineWidth = 3;
      fxCtx.lineCap = "round";

      // Left and right vibration arcs
      for (const side of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const arcR = rOuter + k * 12 + Math.sin(engine.time * 32 + k) * 2.5;
          const startA = side === 1 ? -0.34 : Math.PI - 0.34;
          const endA = side === 1 ? 0.34 : Math.PI + 0.34;
          fxCtx.beginPath();
          fxCtx.arc(cx, cy, arcR, startA, endA);
          fxCtx.stroke();
        }
      }
      fxCtx.restore();
    }

    // 3) Expanding ink impact rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dt * 3.1;
      if (r.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      const prog = 1 - r.life;
      const radius = r.r + (r.maxR - r.r) * (1 - Math.pow(1 - prog, 3));
      fxCtx.save();
      fxCtx.globalAlpha = r.life * 0.85;
      fxCtx.strokeStyle = r.color;
      fxCtx.lineWidth = 2.5 * r.life + 1;
      fxCtx.setLineDash([7, 5]);
      fxCtx.beginPath();
      fxCtx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      fxCtx.stroke();
      fxCtx.restore();
    }

    // 4) Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt * 1.9;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      fxCtx.save();
      fxCtx.globalAlpha = Math.min(1, p.life * 1.4);
      fxCtx.translate(p.x, p.y);
      fxCtx.rotate(p.rot);
      fxCtx.fillStyle = p.color;

      const s = p.size * (0.5 + 0.5 * p.life);
      if (p.shape === "heart") {
        drawHeart(fxCtx, s);
      } else if (p.shape === "star") {
        drawStar(fxCtx, s);
      } else if (p.shape === "spark") {
        fxCtx.fillRect(-s, -1.6, s * 2, 3.2);
      } else {
        fxCtx.beginPath();
        fxCtx.arc(0, 0, s * 0.6, 0, Math.PI * 2);
        fxCtx.fill();
      }
      fxCtx.restore();
    }

    // 5) Floating comic text
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt * 1.35;
      if (t.life <= 0) {
        texts.splice(i, 1);
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.vy *= 0.94;

      const pop = t.life > 0.85 ? 0.7 + ((1 - t.life) / 0.15) * 0.45 : 1.0;
      fxCtx.save();
      fxCtx.globalAlpha = Math.min(1, t.life * 1.6);
      fxCtx.translate(t.x, t.y);
      fxCtx.rotate(t.rot);
      fxCtx.scale(t.scale * pop, t.scale * pop);
      fxCtx.font = `900 ${t.isFever ? 22 : 18}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      fxCtx.textAlign = "center";
      fxCtx.textBaseline = "middle";
      fxCtx.lineJoin = "round";
      fxCtx.lineWidth = 4.5;
      fxCtx.strokeStyle = "#ffffff";
      fxCtx.strokeText(t.text, 0, 0);
      fxCtx.fillStyle = t.isFever ? "#ff4d7d" : "#1b1b1b";
      fxCtx.fillText(t.text, 0, 0);
      fxCtx.restore();
    }
  }

  // Main animation loop
  let lastTime = performance.now();
  function startLoop() {
    function frame(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Decay combo if idle > 1.2s
      if (combo > 0 && now - lastBounceTime > 1200) {
        combo = 0;
        updateComboUI();
      }

      // Auto-pat rhythm in free mode
      if (autoPatActive && mode === "free") {
        autoPatTimer += dt;
        if (autoPatTimer >= 0.34) {
          autoPatTimer = 0;
          bounceRandomSpot(0.92);
        }
      }

      // 10s challenge timer
      if (mode === "challenge" && challenge.state === "running") {
        challenge.timeLeft -= dt;
        if (challenge.timeLeft <= 0) {
          finishChallenge();
        } else {
          challengeTimerEl.textContent = `${challenge.timeLeft.toFixed(1)}s`;
          challengeProgressFill.style.width = `${(challenge.timeLeft / 10) * 100}%`;
        }
      }

      // Update physics + render both canvases + animate yellow finger pointer
      engine.update(dt);
      engine.render();
      renderFX(dt);
      updateFingerCursor(dt);

      // Update energy meter smoothly
      energyFill.style.width = `${Math.round(engine.energy * 100)}%`;

      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
})();
