/**
 * Soft-body 2D spring-mesh jelly physics + WebGL textured mesh renderer
 * (with automatic Canvas 2D fallback if WebGL is unavailable).
 */
const JELLY_PRESETS = {
  pudding: {
    name: "布丁",
    kAnchor: 92,
    kStruct: 175,
    kShear: 95,
    damping: 3.1,
    globalK: 135,
    globalDamp: 5.2,
    pokePower: 1.08,
    hopPower: 1.0,
    dragPull: 0.44
  },
  mochi: {
    name: "麻薯",
    kAnchor: 68,
    kStruct: 145,
    kShear: 80,
    damping: 4.5,
    globalK: 95,
    globalDamp: 6.4,
    pokePower: 0.95,
    hopPower: 0.78,
    dragPull: 0.56
  },
  jelly: {
    name: "果冻",
    kAnchor: 155,
    kStruct: 255,
    kShear: 140,
    damping: 2.6,
    globalK: 210,
    globalDamp: 5.0,
    pokePower: 1.15,
    hopPower: 1.12,
    dragPull: 0.38
  },
  boing: {
    name: "超弹",
    kAnchor: 120,
    kStruct: 210,
    kShear: 120,
    damping: 2.0,
    globalK: 165,
    globalDamp: 3.6,
    pokePower: 1.42,
    hopPower: 1.55,
    dragPull: 0.52
  }
};

class JellyBearEngine {
  constructor(canvas, image) {
    this.canvas = canvas;
    this.image = image;
    this.grid = 18; // 19x19 vertices = 361 verts, 648 triangles
    this.cols = this.grid + 1;
    this.rows = this.grid + 1;
    this.vertCount = this.cols * this.rows;

    // Local spring-grid displacement and velocity (in normalized bear-size units)
    this.dx = new Float32Array(this.vertCount);
    this.dy = new Float32Array(this.vertCount);
    this.vx = new Float32Array(this.vertCount);
    this.vy = new Float32Array(this.vertCount);
    this.fx = new Float32Array(this.vertCount);
    this.fy = new Float32Array(this.vertCount);

    // Precomputed UVs & triangle indices
    this.uvs = new Float32Array(this.vertCount * 2);
    this.positions = new Float32Array(this.vertCount * 2);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const idx = j * this.cols + i;
        this.uvs[idx * 2] = i / this.grid;
        this.uvs[idx * 2 + 1] = j / this.grid;
      }
    }

    const triIndices = [];
    for (let j = 0; j < this.grid; j++) {
      for (let i = 0; i < this.grid; i++) {
        const a = j * this.cols + i;
        const b = a + 1;
        const c = a + this.cols;
        const d = c + 1;
        triIndices.push(a, b, c, b, d, c);
      }
    }
    this.indices = new Uint16Array(triIndices);

    // Global elastic oscillators for big cohesive squash-and-stretch + bounce hop
    this.g = {
      sx: 1, vsx: 0,
      sy: 1, vsy: 0,
      ox: 0, vox: 0,
      oy: 0, voy: 0,
      rot: 0, vrot: 0,
      skew: 0, vskew: 0
    };

    // Dynamic rosy blush spots (up to 4 simultaneous slap spots)
    this.blushSpots = [
      { u: 0.5, v: 0.5, intensity: 0, radius: 0.24 },
      { u: 0.5, v: 0.5, intensity: 0, radius: 0.24 },
      { u: 0.5, v: 0.5, intensity: 0, radius: 0.24 },
      { u: 0.5, v: 0.5, intensity: 0, radius: 0.24 }
    ];
    this.nextBlushIdx = 0;
    this.comboBlush = 0;

    // Layout metrics (CSS pixels)
    this.width = 600;
    this.height = 460;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.cx = 300;
    this.cy = 230;
    this.bearSize = 280;

    // Preset & runtime state
    this.presetKey = "pudding";
    this.preset = JELLY_PRESETS.pudding;
    this.time = 0;
    this.energy = 0;
    this.accumulator = 0;

    // Drag / pinch interaction state
    this.drag = {
      active: false,
      startU: 0.5,
      startV: 0.5,
      currU: 0.5,
      currV: 0.5
    };

    // Hit alpha mask sampled from bear image for accurate silhouette hit-testing
    this.hitMask = this.buildHitMask(image);

    // Try WebGL first (with full safety guard), fall back to Canvas 2D seamlessly
    this.useWebGL = false;
    try {
      this.useWebGL = this.initWebGL(image);
    } catch (err) {
      console.warn("WebGL init error, falling back to 2D:", err);
      this.useWebGL = false;
    }
    if (!this.useWebGL) {
      this.ctx2d = this.canvas.getContext("2d");
    } else {
      // Handle WebGL context loss gracefully on mobile browsers / WebViews
      this.canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        this.useWebGL = false;
        this.ctx2d = this.canvas.getContext("2d");
      }, false);
    }
  }

  buildHitMask(img) {
    const size = 64;
    const mask = new Uint8Array(size * size);
    try {
      const off = document.createElement("canvas");
      off.width = size;
      off.height = size;
      const ctx = off.getContext("2d");
      ctx.drawImage(img, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;
      let anyOpaque = false;
      for (let i = 0; i < size * size; i++) {
        const hit = data[i * 4 + 3] > 20 ? 1 : 0;
        mask[i] = hit;
        if (hit) anyOpaque = true;
      }
      if (anyOpaque) return { size, mask };
    } catch (e) {
      // Fallback circular mask if getImageData is ever restricted in a strict WebView
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x / size - 0.5;
        const dy = y / size - 0.5;
        mask[y * size + x] = (dx * dx + dy * dy <= 0.19) ? 1 : 0;
      }
    }
    return { size, mask };
  }

  initWebGL(image) {
    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true
    });
    if (!gl) return false;
    this.gl = gl;

    const vsSource = `
      attribute vec2 a_pos;
      attribute vec2 a_uv;
      uniform vec2 u_res;
      varying vec2 v_uv;
      void main() {
        vec2 clip = (a_pos / u_res) * 2.0 - 1.0;
        gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
        v_uv = a_uv;
      }
    `;

    const fsSource = `
      precision mediump float;
      varying vec2 v_uv;
      uniform sampler2D u_tex;
      uniform vec4 u_blush0;
      uniform vec4 u_blush1;
      uniform vec4 u_blush2;
      uniform vec4 u_blush3;
      uniform float u_comboBlush;

      float spotInfluence(vec2 uv, vec4 spot) {
        if (spot.z <= 0.001) return 0.0;
        float d = distance(uv, spot.xy) / max(spot.w, 0.05);
        return spot.z * smoothstep(1.0, 0.0, d);
      }

      void main() {
        vec4 col = texture2D(u_tex, v_uv);
        if (col.a < 0.01) discard;

        // Un-premultiply RGB so luminance & blush stay accurate without gray edge halos
        vec3 rgb = col.rgb / col.a;

        // Apply cute rosy blush ONLY to the white interior body, preserving crisp black ink lines
        float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
        float whiteMask = smoothstep(0.55, 0.88, lum);

        float blush = 0.0;
        blush += spotInfluence(v_uv, u_blush0);
        blush += spotInfluence(v_uv, u_blush1);
        blush += spotInfluence(v_uv, u_blush2);
        blush += spotInfluence(v_uv, u_blush3);

        // Soft cheek blush on high combos
        if (u_comboBlush > 0.01) {
          float c1 = smoothstep(0.32, 0.0, distance(v_uv, vec2(0.34, 0.62)));
          float c2 = smoothstep(0.32, 0.0, distance(v_uv, vec2(0.68, 0.56)));
          blush += (c1 + c2) * u_comboBlush * 0.42;
        }

        blush = clamp(blush, 0.0, 0.62) * whiteMask;
        vec3 pink = vec3(1.0, 0.56, 0.70);
        vec3 finalRgb = mix(rgb, pink, blush);

        gl_FragColor = vec4(finalRgb * col.a, col.a);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn("Shader compile failed:", gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return false;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;

    this.program = prog;
    gl.useProgram(prog);

    // Buffers
    this.posBuffer = gl.createBuffer();
    this.uvBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.uvs, gl.STATIC_DRAW);

    this.idxBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices, gl.STATIC_DRAW);

    // Texture (enable hardware trilinear mipmapping on power-of-two HD textures)
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);

    const isPOT = (n) => (n & (n - 1)) === 0 && n > 0;
    if (isPOT(image.naturalWidth || image.width) && isPOT(image.naturalHeight || image.height)) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }

    // Locations
    this.loc = {
      pos: gl.getAttribLocation(prog, "a_pos"),
      uv: gl.getAttribLocation(prog, "a_uv"),
      res: gl.getUniformLocation(prog, "u_res"),
      tex: gl.getUniformLocation(prog, "u_tex"),
      blush0: gl.getUniformLocation(prog, "u_blush0"),
      blush1: gl.getUniformLocation(prog, "u_blush1"),
      blush2: gl.getUniformLocation(prog, "u_blush2"),
      blush3: gl.getUniformLocation(prog, "u_blush3"),
      comboBlush: gl.getUniformLocation(prog, "u_comboBlush")
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (gl.getError() !== gl.NO_ERROR) {
      return false;
    }
    return true;
  }

  setPreset(key) {
    if (JELLY_PRESETS[key]) {
      this.presetKey = key;
      this.preset = JELLY_PRESETS[key];
    }
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    this.cx = this.width * 0.5;
    this.cy = this.height * 0.49;
    this.bearSize = Math.min(this.width * 0.62, this.height * 0.62, 340);

    if (this.useWebGL) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /**
   * Convert stage CSS pixel coordinate to normalized bear UV [0, 1].
   */
  pixelToUV(px, py) {
    const u = (px - (this.cx + this.g.ox)) / this.bearSize + 0.5;
    const v = (py - (this.cy + this.g.oy)) / this.bearSize + 0.5;
    return { u, v };
  }

  /**
   * Check whether a stage CSS coordinate hits the bear's butt (with friendly touch margin).
   */
  hitTest(px, py) {
    const { u, v } = this.pixelToUV(px, py);
    if (u < -0.08 || u > 1.08 || v < -0.08 || v > 1.08) return false;
    const { size, mask } = this.hitMask;
    const cu = Math.max(0, Math.min(size - 1, Math.floor(u * size)));
    const cv = Math.max(0, Math.min(size - 1, Math.floor(v * size)));

    // Check small 3-cell radius for forgiving finger taps around edges/ears
    const r = 3;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = cu + dx;
        const ny = cv + dy;
        if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
          if (mask[ny * size + nx]) return true;
        }
      }
    }
    return false;
  }

  /**
   * Apply a juicy elastic slap / poke impulse at pixel coordinate (px, py).
   */
  pokeAt(px, py, strength = 1.0, combo = 1, tool = "finger") {
    const raw = this.pixelToUV(px, py);
    const u = Math.max(0.12, Math.min(0.88, raw.u));
    const v = Math.max(0.12, Math.min(0.88, raw.v));

    const p = this.preset;
    const toolMul = tool === "whip" ? 1.24 : (tool === "foxtail" ? 0.84 : 1.0);
    const power = p.pokePower * strength * toolMul;
    const relX = u - 0.5; // -0.38..0.38
    const relY = v - 0.5;

    // 1) Local jelly ripple across mesh vertices
    const radius = tool === "whip" ? 0.48 : 0.44;
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const idx = j * this.cols + i;
        const vu = i / this.grid;
        const vv = j / this.grid;
        const ddx = vu - u;
        const ddy = vv - v;
        const dist = Math.hypot(ddx, ddy);
        if (dist < radius) {
          const norm = dist / radius;
          const falloff = Math.cos(norm * Math.PI * 0.5);
          const falloff2 = falloff * falloff;

          // Outward radial puff ring + directional slap shove
          const invDist = dist > 0.001 ? 1 / dist : 0;
          const ring = Math.sin(norm * Math.PI) * 1.45 * power;
          const shoveX = -relX * 2.2 * falloff2 * power;
          const shoveY = (0.85 - relY * 1.5) * falloff2 * power;

          this.vx[idx] += (ddx * invDist * ring + shoveX) * 1.35;
          this.vy[idx] += (ddy * invDist * ring + shoveY) * 1.35;
        }
      }
    }

    // 2) Global squash-and-stretch + joyful rebound hop
    const hop = p.hopPower * strength * toolMul;
    // Squash wide & flat immediately, spring will rebound tall & narrow!
    this.g.vsx += (2.8 + Math.abs(relY) * 1.4) * power;
    this.g.vsy += (-3.1 - Math.abs(relX) * 1.1) * power;
    // Directional kick + subtle upward hop
    this.g.vox += -relX * 340 * hop;
    this.g.voy += (-220 + relY * 140) * hop;
    // Cheek tilt + shear wobble (foxtail adds extra ticklish wiggle!)
    const wiggleBoost = tool === "foxtail" ? 1.85 : (tool === "whip" ? 1.25 : 1.0);
    this.g.vrot += (-relX * 5.2 + (Math.random() - 0.5) * 1.6 * wiggleBoost) * power;
    this.g.vskew += (-relX * 2.8 + (Math.random() - 0.5) * 0.8 * wiggleBoost) * power;

    // 3) Spawn rosy slap blush right where tapped (whip makes a deeper rosy mark!)
    const spot = this.blushSpots[this.nextBlushIdx];
    this.nextBlushIdx = (this.nextBlushIdx + 1) % this.blushSpots.length;
    spot.u = u;
    spot.v = v;
    const blushBoost = tool === "whip" ? 0.72 : (tool === "foxtail" ? 0.32 : 0.44);
    spot.intensity = Math.min(0.95, blushBoost + strength * 0.2);
    spot.radius = (tool === "whip" ? 0.28 : 0.24) + Math.min(0.08, combo * 0.004);

    this.comboBlush = Math.min(1.0, this.comboBlush + (tool === "whip" ? 0.22 : 0.14));
    this.energy = Math.min(1.0, this.energy + 0.24 * strength * toolMul);
  }

  /**
   * Gentle ticklish micro-shiver when rubbing the foxtail grass across the butt.
   */
  tickleAt(px, py) {
    const raw = this.pixelToUV(px, py);
    const u = Math.max(0.14, Math.min(0.86, raw.u));
    const v = Math.max(0.14, Math.min(0.86, raw.v));
    const radius = 0.34;
    const dir = Math.random() < 0.5 ? -1 : 1;

    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const idx = j * this.cols + i;
        const ddx = i / this.grid - u;
        const ddy = j / this.grid - v;
        const dist = Math.hypot(ddx, ddy);
        if (dist < radius) {
          const w = Math.cos((dist / radius) * Math.PI * 0.5);
          this.vx[idx] += dir * 0.9 * w * w;
          this.vy[idx] += (Math.random() - 0.5) * 0.8 * w * w;
        }
      }
    }

    // Cute ticklish squirm
    this.g.vrot += dir * 1.9;
    this.g.vskew += dir * 1.2;
    this.g.vsx += 0.65;
    this.g.vsy -= 0.65;

    const spot = this.blushSpots[this.nextBlushIdx];
    this.nextBlushIdx = (this.nextBlushIdx + 1) % this.blushSpots.length;
    spot.u = u;
    spot.v = v;
    spot.intensity = 0.28;
    spot.radius = 0.22;
    this.comboBlush = Math.min(0.85, this.comboBlush + 0.06);
    this.energy = Math.min(1.0, this.energy + 0.08);
  }

  startDrag(px, py) {
    const { u, v } = this.pixelToUV(px, py);
    this.drag.active = true;
    this.drag.startU = Math.max(0.08, Math.min(0.92, u));
    this.drag.startV = Math.max(0.08, Math.min(0.92, v));
    this.drag.currU = this.drag.startU;
    this.drag.currV = this.drag.startV;
  }

  updateDrag(px, py) {
    if (!this.drag.active) return;
    const { u, v } = this.pixelToUV(px, py);
    this.drag.currU = u;
    this.drag.currV = v;
  }

  endDrag() {
    if (!this.drag.active) return 0;
    const pullX = this.drag.currU - this.drag.startU;
    const pullY = this.drag.currV - this.drag.startV;
    const mag = Math.hypot(pullX, pullY);
    this.drag.active = false;

    if (mag > 0.06) {
      // Snap-back rebound impulse proportional to stretch!
      const snap = Math.min(1.6, mag * 2.8);
      this.g.vox += -pullX * 520 * this.preset.hopPower;
      this.g.voy += -pullY * 520 * this.preset.hopPower;
      this.g.vsx += (Math.abs(pullY) - Math.abs(pullX)) * 3.8;
      this.g.vsy += (Math.abs(pullX) - Math.abs(pullY)) * 3.8;
      this.energy = Math.min(1.0, this.energy + 0.3 * snap);
      return snap;
    }
    return 0;
  }

  stepSub(dt) {
    const p = this.preset;
    const cols = this.cols;
    const rows = this.rows;

    // 1) Local spring-mass lattice forces
    this.fx.fill(0);
    this.fy.fill(0);

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const idx = j * cols + i;
        const x = this.dx[idx];
        const y = this.dy[idx];

        // Anchor spring + damping
        let ax = -p.kAnchor * x - p.damping * this.vx[idx];
        let ay = -p.kAnchor * y - p.damping * this.vy[idx];

        // 4 structural neighbors
        if (i > 0) {
          const n = idx - 1;
          ax += p.kStruct * (this.dx[n] - x);
          ay += p.kStruct * (this.dy[n] - y);
        }
        if (i < cols - 1) {
          const n = idx + 1;
          ax += p.kStruct * (this.dx[n] - x);
          ay += p.kStruct * (this.dy[n] - y);
        }
        if (j > 0) {
          const n = idx - cols;
          ax += p.kStruct * (this.dx[n] - x);
          ay += p.kStruct * (this.dy[n] - y);
        }
        if (j < rows - 1) {
          const n = idx + cols;
          ax += p.kStruct * (this.dx[n] - x);
          ay += p.kStruct * (this.dy[n] - y);
        }

        // 4 diagonal shear neighbors
        if (i > 0 && j > 0) {
          const n = idx - cols - 1;
          ax += p.kShear * (this.dx[n] - x);
          ay += p.kShear * (this.dy[n] - y);
        }
        if (i < cols - 1 && j > 0) {
          const n = idx - cols + 1;
          ax += p.kShear * (this.dx[n] - x);
          ay += p.kShear * (this.dy[n] - y);
        }
        if (i > 0 && j < rows - 1) {
          const n = idx + cols - 1;
          ax += p.kShear * (this.dx[n] - x);
          ay += p.kShear * (this.dy[n] - y);
        }
        if (i < cols - 1 && j < rows - 1) {
          const n = idx + cols + 1;
          ax += p.kShear * (this.dx[n] - x);
          ay += p.kShear * (this.dy[n] - y);
        }

        // Continuous soft grab/pinch force while dragging
        if (this.drag.active) {
          const vu = i / this.grid;
          const vv = j / this.grid;
          const d = Math.hypot(vu - this.drag.startU, vv - this.drag.startV);
          if (d < 0.48) {
            const w = Math.cos((d / 0.48) * Math.PI * 0.5);
            const targetDx = Math.max(-0.34, Math.min(0.34, (this.drag.currU - this.drag.startU) * p.dragPull));
            const targetDy = Math.max(-0.34, Math.min(0.34, (this.drag.currV - this.drag.startV) * p.dragPull));
            ax += (targetDx - x) * 260 * w * w;
            ay += (targetDy - y) * 260 * w * w;
          }
        }

        this.fx[idx] = ax;
        this.fy[idx] = ay;
      }
    }

    // Semi-implicit Euler integration + soft clamp
    for (let k = 0; k < this.vertCount; k++) {
      this.vx[k] += this.fx[k] * dt;
      this.vy[k] += this.fy[k] * dt;
      this.dx[k] += this.vx[k] * dt;
      this.dy[k] += this.vy[k] * dt;

      if (this.dx[k] > 0.38) this.dx[k] = 0.38;
      else if (this.dx[k] < -0.38) this.dx[k] = -0.38;
      if (this.dy[k] > 0.38) this.dy[k] = 0.38;
      else if (this.dy[k] < -0.38) this.dy[k] = -0.38;
    }

    // 2) Global elastic body oscillators
    const g = this.g;
    const gk = p.globalK;
    const gd = p.globalDamp;

    // Area-conserving cross-coupling between scaleX and scaleY
    const targetSx = 1.0 - (g.sy - 1.0) * 0.25;
    const targetSy = 1.0 - (g.sx - 1.0) * 0.25;

    g.vsx += ((targetSx - g.sx) * gk - g.vsx * gd) * dt;
    g.vsy += ((targetSy - g.sy) * gk - g.vsy * gd) * dt;
    g.sx = Math.max(0.62, Math.min(1.45, g.sx + g.vsx * dt));
    g.sy = Math.max(0.62, Math.min(1.45, g.sy + g.vsy * dt));

    // Gentle drag follow for global position
    const targetOx = this.drag.active ? Math.max(-75, Math.min(75, (this.drag.currU - this.drag.startU) * this.bearSize * 0.32)) : 0;
    const targetOy = this.drag.active ? Math.max(-75, Math.min(75, (this.drag.currV - this.drag.startV) * this.bearSize * 0.32)) : 0;

    g.vox += ((targetOx - g.ox) * (gk * 0.88) - g.vox * (gd * 1.08)) * dt;
    g.voy += ((targetOy - g.oy) * (gk * 0.88) - g.voy * (gd * 1.08)) * dt;
    g.ox += g.vox * dt;
    g.oy += g.voy * dt;

    g.vrot += (-g.rot * (gk * 0.95) - g.vrot * (gd * 0.92)) * dt;
    g.rot = Math.max(-0.45, Math.min(0.45, g.rot + g.vrot * dt));

    g.vskew += (-g.skew * (gk * 1.1) - g.vskew * (gd * 0.95)) * dt;
    g.skew = Math.max(-0.35, Math.min(0.35, g.skew + g.vskew * dt));
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05);
    this.time += safeDt;

    // Fixed 180Hz physics substeps for rock-solid spring simulation
    const fixedStep = 1 / 180;
    this.accumulator += safeDt;
    let guard = 0;
    while (this.accumulator >= fixedStep && guard < 12) {
      this.stepSub(fixedStep);
      this.accumulator -= fixedStep;
      guard++;
    }

    // Decay blush spots & energy smoothly
    for (const s of this.blushSpots) {
      if (s.intensity > 0) {
        s.intensity = Math.max(0, s.intensity - safeDt * 0.42);
      }
    }
    this.comboBlush = Math.max(0, this.comboBlush - safeDt * 0.25);
    this.energy = Math.max(0, this.energy - safeDt * 0.48);
  }

  /**
   * Compute dynamic ground shadow metrics for the overlay canvas.
   */
  getShadowState() {
    const breath = Math.sin(this.time * 2.2) * 0.014;
    const lift = Math.max(-25, Math.min(80, -this.g.oy));
    const scale = Math.max(0.68, 1 - lift / 260) * (this.g.sx * (1 - breath));
    return {
      x: this.cx + this.g.ox * 0.85,
      y: this.cy + this.bearSize * 0.46,
      rx: this.bearSize * 0.36 * scale,
      ry: this.bearSize * 0.062 * Math.max(0.7, 1 - lift / 320),
      alpha: Math.max(0.06, 0.14 - lift / 700)
    };
  }

  /**
   * Measure instantaneous jiggle intensity (used for comic motion lines).
   */
  getWobbleIntensity() {
    const g = this.g;
    return Math.min(
      1.5,
      Math.abs(g.sx - 1) * 3.8 +
      Math.abs(g.sy - 1) * 3.8 +
      Math.abs(g.rot) * 2.6 +
      Math.abs(g.vsx) * 0.12
    );
  }

  render() {
    // Gentle alive idle breathing
    const breath = Math.sin(this.time * 2.2) * 0.015;
    const idleFloatY = Math.sin(this.time * 2.2 - 0.5) * 2.8;

    const sx = this.g.sx * (1 - breath);
    const sy = this.g.sy * (1 + breath);
    const cosR = Math.cos(this.g.rot);
    const sinR = Math.sin(this.g.rot);
    const skew = this.g.skew;
    const centerX = this.cx + this.g.ox;
    const centerY = this.cy + this.g.oy + idleFloatY;
    const size = this.bearSize;

    if (this.useWebGL) {
      const gl = this.gl;
      const dpr = this.dpr;

      // Write transformed vertex pixel coordinates (in device pixels)
      for (let j = 0; j < this.rows; j++) {
        for (let i = 0; i < this.cols; i++) {
          const idx = j * this.cols + i;
          // Local normalized coords centered at 0 + soft-body displacement
          let lx = (i / this.grid - 0.5) + this.dx[idx];
          let ly = (j / this.grid - 0.5) + this.dy[idx];

          // Apply global squash/stretch + shear + rotation
          let tx = lx * sx + ly * skew;
          let ty = ly * sy;
          const rx = tx * cosR - ty * sinR;
          const ry = tx * sinR + ty * cosR;

          this.positions[idx * 2] = (centerX + rx * size) * dpr;
          this.positions[idx * 2 + 1] = (centerY + ry * size) * dpr;
        }
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.program);

      gl.uniform2f(this.loc.res, this.canvas.width, this.canvas.height);
      gl.uniform1i(this.loc.tex, 0);
      gl.uniform1f(this.loc.comboBlush, this.comboBlush);

      const b = this.blushSpots;
      gl.uniform4f(this.loc.blush0, b[0].u, b[0].v, b[0].intensity, b[0].radius);
      gl.uniform4f(this.loc.blush1, b[1].u, b[1].v, b[1].intensity, b[1].radius);
      gl.uniform4f(this.loc.blush2, b[2].u, b[2].v, b[2].intensity, b[2].radius);
      gl.uniform4f(this.loc.blush3, b[3].u, b[3].v, b[3].intensity, b[3].radius);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.positions, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.loc.pos);
      gl.vertexAttribPointer(this.loc.pos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
      gl.enableVertexAttribArray(this.loc.uv);
      gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuffer);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);

      gl.drawElements(gl.TRIANGLES, this.indices.length, gl.UNSIGNED_SHORT, 0);
    } else if (this.ctx2d) {
      // Enhanced Canvas 2D fallback (with squash-and-stretch, jelly skew & rosy blush!)
      const ctx = this.ctx2d;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(this.g.rot);
      ctx.transform(sx, 0, skew, sy, 0, 0);
      ctx.drawImage(this.image, -size * 0.5, -size * 0.5, size, size);

      // Soft rosy blush overlay on fallback 2D canvas
      for (const s of this.blushSpots) {
        if (s.intensity > 0.02) {
          const bx = (s.u - 0.5) * size;
          const by = (s.v - 0.5) * size;
          const br = s.radius * size;
          const grad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
          grad.addColorStop(0, `rgba(255, 130, 168, ${(s.intensity * 0.52).toFixed(3)})`);
          grad.addColorStop(1, "rgba(255, 130, 168, 0)");
          ctx.globalCompositeOperation = "source-atop";
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
}

window.JellyBearEngine = JellyBearEngine;
window.JELLY_PRESETS = JELLY_PRESETS;
