// EtherealVoyage 全屏交互粒子星体门户（原生 WebGL2 乒乓浮点帧缓冲 GPGPU + 2D Canvas 自动回退）
// 设计约束（见 docs/decisions.md D2 & D3）：
// 1. 零打包依赖、不使用 type="module" 与 fetch()，保证本地 file:// 双击与线上 GitHub Pages 行为完全一致；
// 2. 双档粒子预算：视口 <= 760px 或粗指针触屏 (pointer: coarse) 运行 256×256 = 65,536 颗（含 2,048 颗轮廓粒子），
//    其余桌面环境运行 448×448 = 200,704 颗（含 6,144 颗轮廓粒子），跨阈值缩放防抖重建帧缓冲并主动释放旧显存；
// 3. 固定 1/60s 物理步长四步管线：双频三维无散度切向流自漫游 -> 3 节点平滑射线风力/外扬/旋涡/阻尼弹簧 -> 位移积分 -> 屏幕速度方向细丝拉伸；
// 4. prefers-reduced-motion: reduce 仅绘单帧静态星体；document.hidden 立即停表休眠；不支持浮点 FBO 或携带 ?fallback=canvas 时降级 2D Canvas。
(function () {
  'use strict';

  const TIER_BREAKPOINT = 760;
  const DESKTOP_TIER = { key: 'desktop', size: 448, count: 200704, rimCount: 6144, densityGain: 1.0 };
  const MOBILE_TIER = { key: 'mobile', size: 256, count: 65536, rimCount: 2048, densityGain: 1.56 };
  const FALLBACK_COUNT = 2500;
  const FIXED_DT = 1 / 60;
  const TAN_HALF_FOV = 0.48;

  // 确定性伪随机数（Mulberry32）：确保减少动画静态单帧与常规首帧的星尘构图完全可复现
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function hexToRgb01(hex, fallback) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // 严格卡齐需求断点：760px 走 65,536 轻载档，761px（非粗触屏）走 200,704 满血档
  function selectTier() {
    const isNarrow = window.innerWidth <= TIER_BREAKPOINT;
    const isCoarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    return isNarrow || isCoarse ? MOBILE_TIER : DESKTOP_TIER;
  }

  // 宽屏维持球径约占视口高 70%；窄竖屏自动拉远相机并微抬球心，避免球廓擦边或遮挡底部文案胶囊
  function computeFraming(width, height) {
    const aspect = Math.max(width, 1) / Math.max(height, 1);
    const minSpan = Math.min(1.0, aspect * 1.05);
    const camDist = Math.sqrt(1.0 + Math.pow(2.96 / Math.max(minSpan, 0.38), 2));
    const centerY = aspect < 0.88 ? (0.88 - Math.max(aspect, 0.42)) * 0.17 : 0.02;
    return { aspect, camDist, centerX: 0.0, centerY };
  }

  // 逆透视投影求指针三维射线与 1.06R 交互球面交点；掠过球外时平滑过渡至射线近球点以延续空中飞散粒子的风场尾迹
  function projectPointer(ndcX, ndcY, framing) {
    const rx = (ndcX - framing.centerX) * framing.aspect * TAN_HALF_FOV;
    const ry = (ndcY - framing.centerY) * TAN_HALF_FOV;
    const inv = 1.0 / Math.hypot(rx, ry, -1.0);
    const dx = rx * inv, dy = ry * inv, dz = -inv;

    const camZ = framing.camDist;
    const hitR = 1.06;
    const b = camZ * dz;
    const disc = b * b - (camZ * camZ - hitR * hitR);
    let px, py, pz, proximity = 1.0;

    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      px = dx * t; py = dy * t; pz = camZ + dz * t;
    } else {
      const t = -b;
      px = dx * t; py = dy * t; pz = camZ + dz * t;
      proximity = 1.0 - smoothstep(hitR, 1.62, Math.hypot(px, py, pz));
    }
    const nl = Math.hypot(px, py, pz) || 1.0;
    return { x: px, y: py, z: pz, nx: px / nl, ny: py / nl, nz: pz / nl, proximity };
  }

  // 仅当由本地 preview/index.html 以 ?preview=1 嵌入时，点击返回胶囊通知外层切回主页模拟，避免线上被第三方 iframe 嵌入时拦死返回链接
  function bindPreviewBackBridge() {
    const link = document.getElementById('back-profile-link');
    if (!link) return;
    const isPreview = new URLSearchParams(window.location.search || '').get('preview') === '1';
    link.addEventListener('click', function (e) {
      if (isPreview && window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({ type: 'ethereal:show-profile' }, '*');
          e.preventDefault();
        } catch (_) {}
      }
    });
  }

  // 统一 Pointer Events 追踪与 3 节点指数平滑轨迹，跳过底部返回按钮区域
  function createPointerTracker(getCanvas, isIgnored) {
    const nodes = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: 0, nx: 0, ny: 0, nz: 1 }));
    const st = {
      hasPointer: false, activeId: null, pointerType: 'mouse',
      ndcX: 0, ndcY: 0, pressed: false, pressSmooth: 0,
      brushEnergy: 0, chirality: 1.0, prevAngle: 0, seeded: false, nodes,
    };

    function updateNdc(e) {
      const rect = getCanvas().getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      st.ndcX = ((e.clientX - rect.left) / rect.width) * 2.0 - 1.0;
      st.ndcY = 1.0 - ((e.clientY - rect.top) / rect.height) * 2.0;
      return true;
    }

    function release() {
      st.pressed = false;
      if (st.pointerType !== 'mouse') {
        st.hasPointer = false;
        st.seeded = false;
      }
      st.activeId = null;
    }

    window.addEventListener('pointerdown', function (e) {
      if (isIgnored(e.target)) { st.hasPointer = false; st.pressed = false; st.seeded = false; return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (st.activeId !== null && st.activeId !== e.pointerId && e.pointerType !== 'mouse') return;
      if (!updateNdc(e)) return;
      st.activeId = e.pointerId;
      st.pointerType = e.pointerType || 'mouse';
      if (st.pointerType !== 'mouse') st.seeded = false;
      st.hasPointer = true;
      st.pressed = true;
    }, { passive: true });

    window.addEventListener('pointermove', function (e) {
      if (isIgnored(e.target)) { if (!st.pressed) { st.hasPointer = false; st.seeded = false; } return; }
      if (st.activeId !== null && e.pointerId !== st.activeId && e.pointerType !== 'mouse') return;
      if (!updateNdc(e)) return;
      st.pointerType = e.pointerType || 'mouse';
      st.hasPointer = true;
    }, { passive: true });

    function onEndPointer(e) {
      if (st.activeId === null || e.pointerId === st.activeId || e.pointerType === 'mouse') release();
    }
    window.addEventListener('pointerup', onEndPointer, { passive: true });
    window.addEventListener('pointercancel', onEndPointer, { passive: true });
    document.addEventListener('mouseleave', () => { st.hasPointer = false; st.pressed = false; st.seeded = false; });
    window.addEventListener('blur', () => { st.hasPointer = false; st.pressed = false; st.seeded = false; });

    function reset() {
      st.hasPointer = false; st.pressed = false; st.pressSmooth = 0; st.brushEnergy = 0; st.seeded = false;
      for (let i = 0; i < 3; i++) nodes[i].vx = nodes[i].vy = nodes[i].vz = 0;
    }

    function step(framing) {
      st.pressSmooth += ((st.hasPointer && st.pressed ? 1.0 : 0.0) - st.pressSmooth) * 0.22;
      if (!st.hasPointer) {
        st.brushEnergy *= 0.84;
        for (let i = 0; i < 3; i++) { nodes[i].vx *= 0.82; nodes[i].vy *= 0.82; nodes[i].vz *= 0.82; }
        return st;
      }

      const hit = projectPointer(st.ndcX, st.ndcY, framing);
      if (!st.seeded) {
        for (let i = 0; i < 3; i++) {
          Object.assign(nodes[i], { x: hit.x, y: hit.y, z: hit.z, nx: hit.nx, ny: hit.ny, nz: hit.nz, vx: 0, vy: 0, vz: 0 });
        }
        st.seeded = true;
        return st;
      }

      const rates = [0.46, 0.34, 0.26];
      let maxSpd = 0;
      for (let i = 0; i < 3; i++) {
        const tgt = i === 0 ? hit : nodes[i - 1];
        const nd = nodes[i];
        const px = nd.x, py = nd.y, pz = nd.z, k = rates[i];
        nd.x += (tgt.x - px) * k;
        nd.y += (tgt.y - py) * k;
        nd.z += (tgt.z - pz) * k;
        nd.vx = nd.vx * 0.42 + ((nd.x - px) / FIXED_DT) * 0.58;
        nd.vy = nd.vy * 0.42 + ((nd.y - py) / FIXED_DT) * 0.58;
        nd.vz = nd.vz * 0.42 + ((nd.z - pz) / FIXED_DT) * 0.58;
        const nl = Math.hypot(nd.x, nd.y, nd.z) || 1.0;
        nd.nx = nd.x / nl; nd.ny = nd.y / nl; nd.nz = nd.z / nl;
        const spd = Math.hypot(nd.vx, nd.vy, nd.vz);
        if (spd > maxSpd) maxSpd = spd;
      }

      if (maxSpd > 0.05) {
        const ang = Math.atan2(nodes[0].vy, nodes[0].vx);
        const turn = Math.sin(ang - st.prevAngle);
        st.prevAngle = ang;
        st.chirality += ((turn >= -0.05 ? 1.0 : -1.0) - st.chirality) * 0.16;
      }
      // 采用幂次软膝盖曲线消除“慢速滑过时 能量×速度 二次方衰减死区”，保证轻移鼠标即有灵动拨动感、快扫与按压爆发强风尾迹
      const moveResponse = maxSpd > 0.012 ? Math.pow(clamp(maxSpd / 1.05, 0.0, 1.0), 0.44) : 0.0;
      const targetEnergy = hit.proximity * clamp(moveResponse + st.pressSmooth * 1.15, 0.0, 1.0);
      st.brushEnergy = Math.max(st.brushEnergy * 0.90, targetEnergy);
      return st;
    }

    return { state: st, step, reset };
  }

  // 三层球体粒子初始化：按固定配额严格切分 95.5% 外球壳 (0.955~1.002R) + 4.5% 内核 (0.45~0.92R) + 向内羽化的边缘轮廓层
  function buildParticleBuffers(tier, camDist) {
    const count = tier.count, bodyCount = count - tier.rimCount;
    const outerCount = Math.round(bodyCount * 0.955);
    const rand = mulberry32(tier.size === 448 ? 20261221 : 20260760);
    const baseData = new Float32Array(count * 4);
    const metaData = new Float32Array(count * 4);
    const zeroData = new Float32Array(count * 4);
    const rimZ = 1.0 / Math.max(camDist, 1.8);

    let idx = 0;
    while (idx < bodyCount) {
      const u = rand() * 2.0 - 1.0, phi = rand() * Math.PI * 2.0;
      const s = Math.sqrt(Math.max(0.0, 1.0 - u * u));
      const nx = s * Math.cos(phi), ny = u, nz = s * Math.sin(phi);

      if (idx < outerCount) {
        const band =
          0.5 +
          0.27 * Math.sin(nx * 5.4 + ny * 4.6 - nz * 5.1) +
          0.18 * Math.cos(ny * 9.2 + nz * 8.1 + nx * 7.3);
        if (rand() > 0.38 + 0.62 * smoothstep(0.28, 0.72, band)) continue;
        const r = 0.955 + 0.047 * Math.pow(rand(), 0.78);
        const o = idx * 4;
        baseData[o] = nx * r; baseData[o + 1] = ny * r; baseData[o + 2] = nz * r; baseData[o + 3] = 1.0;
        metaData[o] = r; metaData[o + 1] = rand(); metaData[o + 2] = 0.0; metaData[o + 3] = rand();
      } else {
        const r = 0.45 + 0.47 * Math.sqrt(rand());
        const o = idx * 4;
        baseData[o] = nx * r; baseData[o + 1] = ny * r; baseData[o + 2] = nz * r; baseData[o + 3] = 1.0;
        metaData[o] = r; metaData[o + 1] = rand(); metaData[o + 2] = 0.5; metaData[o + 3] = rand();
      }
      idx++;
    }

    // 轮廓粒子层放宽纵向带宽 (rimZ ± 0.34) 与径向内羽化深度 (0.942~1.002R)，避免 6,144 颗粒子挤在 2px 圆周上叠出刺眼白线
    for (let i = 0; i < tier.rimCount; i++) {
      const phi = rand() * Math.PI * 2.0;
      const z = clamp(rimZ + (rand() - 0.52) * 0.68, -0.62, 0.86);
      const xy = Math.sqrt(Math.max(0.0, 1.0 - z * z));
      const r = 1.002 - 0.060 * Math.pow(rand(), 1.35);
      const o = (bodyCount + i) * 4;
      baseData[o] = xy * Math.cos(phi) * r; baseData[o + 1] = xy * Math.sin(phi) * r; baseData[o + 2] = z * r; baseData[o + 3] = 1.0;
      metaData[o] = r; metaData[o + 1] = rand(); metaData[o + 2] = 1.0; metaData[o + 3] = rand();
    }
    return { baseData, metaData, zeroData };
  }

  // ==================== GLSL ES 3.00 四步着色器（首行严格 #version 300 es） ====================
  const FULLSCREEN_VS = `#version 300 es
void main() {
  gl_Position = vec4(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0, 0.0, 1.0);
}`;

  const GLSL_SNOISE = `
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)),x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz),l=1.0-g,i1=min(g.xyz,l.zxy),i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx,x2=x0-i2+C.yyy,x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  vec3 ns=0.142857142857*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z),x_=floor(j*ns.z),y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy,y=y_*ns.x+ns.yyyy,h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy),b1=vec4(x.zw,y.zw),s0=floor(b0)*2.0+1.0,s1=floor(b1)*2.0+1.0,sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy,a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x),p1=vec3(a0.zw,h.y),p2=vec3(a1.xy,h.z),p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

  const GLSL_SAFE_NORM = `vec3 safeNorm(vec3 v){return v*inversesqrt(max(dot(v,v),1e-12));}`;

  const BASE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uBaseTex, uMetaTex;
uniform float uTime, uDt, uRimZ;
out vec4 fragColor;
${GLSL_SAFE_NORM}
${GLSL_SNOISE}
float pot(vec3 p) {
  return 0.66 * snoise(p * 1.42 + vec3(0.036, -0.029, 0.041) * uTime)
       + 0.34 * snoise(p * 2.95 + vec3(-0.072, 0.061, -0.054) * uTime);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 pos = texelFetch(uBaseTex, c, 0).xyz;
  vec4 meta = texelFetch(uMetaTex, c, 0);
  vec3 n = safeNorm(pos);
  const float e = 0.035;
  vec3 grad = vec3(
    pot(n + vec3(e, 0, 0)) - pot(n - vec3(e, 0, 0)),
    pot(n + vec3(0, e, 0)) - pot(n - vec3(0, e, 0)),
    pot(n + vec3(0, 0, e)) - pot(n - vec3(0, 0, e))
  ) / (2.0 * e);
  vec3 curlFlow = cross(n, grad);
  vec3 nextDir;
  if (meta.z > 0.8) {
    float dirSign = meta.y > 0.5 ? 1.0 : -1.0;
    vec3 rawTan = vec3(-n.y, n.x, 0.0);
    vec3 rimTan = (dot(rawTan, rawTan) > 1e-10 ? safeNorm(rawTan) : vec3(1.0, 0.0, 0.0)) * (0.075 * dirSign);
    vec3 d = n + (rimTan + curlFlow * 0.055) * uDt;
    d.z = mix(d.z, clamp(uRimZ + (meta.y - 0.52) * 0.68, -0.62, 0.86), 0.045);
    nextDir = safeNorm(d);
  } else {
    const vec3 axis = normalize(vec3(-0.24, 0.94, 0.23));
    float spin = meta.z > 0.25 ? 0.038 : 0.056;
    float curlK = meta.z > 0.25 ? 0.052 : 0.078;
    nextDir = safeNorm(n + (curlFlow * curlK + cross(axis, n) * spin) * uDt);
  }
  float breath = 1.0 + 0.006 * snoise(nextDir * 1.8 + vec3(0.0, uTime * 0.12, 0.0));
  fragColor = vec4(nextDir * (meta.x * breath), 1.0);
}`;

  const VEL_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uBaseTex, uVelTex, uOffTex, uMetaTex;
uniform float uDt, uCamDist, uBrushEnergy, uBrushRadius, uPress, uChirality;
uniform vec3 uNodes[3], uNodeVels[3], uNodeNormals[3];
out vec4 fragColor;
${GLSL_SAFE_NORM}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 base = texelFetch(uBaseTex, c, 0).xyz;
  vec3 vel = texelFetch(uVelTex, c, 0).xyz;
  vec3 off = texelFetch(uOffTex, c, 0).xyz;
  vec4 meta = texelFetch(uMetaTex, c, 0);
  vec3 pos = base + off;
  vec3 pNorm = safeNorm(pos);
  float invMass = 0.74 + 0.62 * meta.y;
  vec3 force = vec3(0.0);

  if (uBrushEnergy > 0.001) {
    const float w[3] = float[3](0.50, 0.32, 0.18);
    float gain = (1.0 + 0.85 * uPress) * uBrushEnergy * invMass;
    float rad = uBrushRadius * (1.0 + 0.22 * uPress);
    vec3 camOrigin = vec3(0.0, 0.0, uCamDist);
    vec3 q = pos - camOrigin;
    // 前半球 100% 满风力响应，透过稀疏星隙可见的内核与后半球粒子亦给予 45%~100% 纵深视差响应，杜绝“鼠标移到稀疏区看起来没反应”
    float depthWeight = mix(0.45, 1.0, smoothstep(-0.92, 0.18, pos.z));

    for (int k = 0; k < 3; k++) {
      vec3 rayDir = safeNorm(uNodes[k] - camOrigin);
      float tProj = dot(q, rayDir);
      vec3 perpVec = q - rayDir * tProj;
      float perpDist = length(perpVec);
      vec3 sphereDelta = pos - uNodes[k];
      // 以视线射线柱面距离为主判据（消除球体临边 Z 落差与透射层漏判），混合少量三维球面距离保持立体层次
      float effDist = mix(perpDist, length(sphereDelta), 0.18);

      if (effDist < rad) {
        float t = 1.0 - effDist / rad;
        float fall = t * t * (3.0 - 2.0 * t) * w[k] * depthWeight;
        vec3 bv = uNodeVels[k];
        float spd = min(length(bv), 5.2);
        // 附加轻柔悬停拨动项 hoverWake：即使慢速轻移鼠标（spd 较小），光标所到之处也能立刻轻推并旋起周围星尘
        float hoverWake = smoothstep(0.01, 0.40, spd) * 0.65 + uPress * 1.65;
        vec3 radialOut = perpDist > 1e-4 ? (perpVec / perpDist) : pNorm;
        vec3 liftDir = safeNorm(pNorm * 0.65 + radialOut * 0.95);
        float eddy = (meta.y > 0.32 ? 1.0 : -0.68) * uChirality;
        vec3 swirlAxis = pos.z >= 0.0 ? uNodeNormals[k] : -rayDir;
        vec3 swirl = (cross(swirlAxis, perpVec) / (perpDist + 0.05)) * ((spd * 4.6 + hoverWake * 1.55) * eddy);
        force += (bv * 6.8 + liftDir * (spd * 2.8 + hoverWake * 1.30) + swirl) * (fall * gain);
      }
    }
  }

  float omega = mix(1.90, 3.00, meta.y);
  vec3 nextVel = (vel + (force - (omega * omega) * off) * uDt) * exp(-1.86 * omega * uDt);
  float vLen = length(nextVel);
  if (vLen > 6.5) nextVel *= 6.5 / vLen;
  else if (vLen < 1e-5 && length(off) < 1e-5) nextVel = vec3(0.0);
  fragColor = vec4(nextVel, 1.0);
}`;

  const OFF_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uVelTex, uOffTex;
uniform float uDt;
out vec4 fragColor;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 vel = texelFetch(uVelTex, c, 0).xyz;
  vec3 nextOff = texelFetch(uOffTex, c, 0).xyz + vel * uDt;
  float oLen = length(nextOff);
  if (oLen > 1.85) nextOff *= 1.85 / oLen;
  else if (oLen < 1e-5 && length(vel) < 1e-5) nextOff = vec3(0.0);
  fragColor = vec4(nextOff, 1.0);
}`;

  const RENDER_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBaseTex, uVelTex, uOffTex, uMetaTex;
uniform int uTexSize;
uniform float uCamDist, uAspect, uTanHalfFov, uPointScalePx, uDensityGain;
uniform vec2 uCenterNdc, uResolutionPx;
uniform vec3 uColGlow, uColAccent, uColBright;
out vec2 vUv;
out vec3 vColor;
out float vAlpha, vStreak;
${GLSL_SAFE_NORM}
void main() {
  ivec2 c = ivec2(gl_InstanceID % uTexSize, gl_InstanceID / uTexSize);
  vec3 base = texelFetch(uBaseTex, c, 0).xyz;
  vec3 vel = texelFetch(uVelTex, c, 0).xyz;
  vec3 off = texelFetch(uOffTex, c, 0).xyz;
  vec4 meta = texelFetch(uMetaTex, c, 0);

  vec3 pos = base + off;
  vec3 cam0 = vec3(pos.x, pos.y, pos.z - uCamDist);
  float d0 = -cam0.z;
  if (d0 <= 0.18) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0); vColor = vec3(0.0); vAlpha = 0.0; vStreak = 0.0;
    return;
  }

  vec2 projScale = vec2(1.0 / (uAspect * uTanHalfFov), 1.0 / uTanHalfFov);
  vec2 ndc0 = (cam0.xy * projScale) / d0 + uCenterNdc;
  vec3 cam1 = cam0 + vel * 0.046;
  vec2 ndc1 = (cam1.xy * projScale) / max(0.18, -cam1.z) + uCenterNdc;
  vec2 deltaPx = (ndc1 - ndc0) * 0.5 * uResolutionPx;
  float speedPx = length(deltaPx);

  float isRim = step(0.8, meta.z);
  float isInner = step(0.25, meta.z) * (1.0 - isRim);
  float rad = mix(0.82, 1.46, pow(meta.w, 2.4)) * uPointScalePx * mix(1.0, 0.94, isRim) * mix(1.0, 1.16, isInner);
  vec2 dir = speedPx > 0.06 ? (deltaPx / speedPx) : vec2(1.0, 0.0);
  float stretch = clamp(speedPx * 1.05, 0.0, 36.0 * uPointScalePx);
  float sNorm = clamp(speedPx / (11.0 * uPointScalePx), 0.0, 1.0);

  vec2 corner = vec2(float((gl_VertexID & 1) * 2 - 1), float((gl_VertexID & 2) - 1));
  vec2 offPx = dir * (corner.x * (rad + stretch * 0.5) - stretch * 0.24) + vec2(-dir.y, dir.x) * (corner.y * rad * mix(1.0, 0.72, sNorm));
  gl_Position = vec4(ndc0 + (offPx * 2.0) / uResolutionPx, 0.0, 1.0);

  const vec3 LIGHT = normalize(vec3(-0.45, 0.6, 1.0));
  vec3 n = safeNorm(pos);
  vec3 vDir = safeNorm(vec3(0.0, 0.0, uCamDist) - pos);
  float lit = pow(clamp(dot(n, LIGHT) * 0.5 + 0.5, 0.0, 1.0), 1.42);
  float facing = clamp(abs(dot(n, vDir)), 0.0, 1.0);
  // 球壳边缘处几何投影密度天然放大 8~10 倍，此处不额外硬加无光照菲涅尔底数，反而对掠射极边缘做柔和限幅 (limbGuard)，
  // 使球体仅在左上受光侧靠几何密度自然浮现柔和微光弧，彻底消除整圈过曝白边
  float limbGuard = mix(0.46, 1.0, smoothstep(0.0, 0.30, facing));
  float centerAtten = mix(1.0, 0.52, pow(facing, 1.15));
  float depthFade = mix(0.24, 1.0, smoothstep(-0.95, 0.36, n.z));
  float sparkle = mix(0.62, 1.32, meta.w) + 0.95 * pow(meta.w, 6.5);

  float shellA = (0.052 + 0.185 * lit) * limbGuard * centerAtten * depthFade * sparkle;
  float rimA = (0.018 + 0.095 * pow(lit, 1.55)) * mix(0.55, 1.0, smoothstep(0.55, 0.05, facing)) * mix(0.65, 1.25, meta.w);
  float alpha = isRim > 0.5 ? rimA : (isInner > 0.5 ? shellA * 0.74 : shellA);
  float excite = max(clamp(speedPx / (8.0 * uPointScalePx), 0.0, 1.0) * 0.90, smoothstep(0.0, 0.20, length(off)) * 0.50);
  vAlpha = clamp(mix(alpha, max(alpha * 1.75, 0.34), excite) * uDensityGain, 0.0, 0.88);

  vec3 bodyCol = mix(mix(uColGlow, uColAccent, 0.34), uColBright, clamp(lit * 0.80, 0.0, 1.0));
  vColor = mix(bodyCol, mix(uColBright, vec3(1.0), 0.45), clamp(excite * 0.85 + pow(meta.w, 7.5) * 0.32, 0.0, 1.0));
  vUv = corner;
  vStreak = sNorm;
}`;

  const RENDER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
in float vAlpha, vStreak;
out vec4 fragColor;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float taper = mix(1.0, smoothstep(-1.0, 0.55, vUv.x) * 0.84 + 0.24, vStreak);
  // 预乘 Alpha 下输出 alpha=0.0 配合 gl.ONE 加法混合：使发光粒子直接叠加在底层 .viewport 深空径向渐变之上而不遮挡背景微光
  fragColor = vec4(vColor * (vAlpha * exp(-r2 * 2.6) * (1.0 - r2) * taper), 0.0);
}`;

  // ==================== WebGL2 GPGPU 渲染器 ====================
  function createProgram(gl, vsSrc, fsSrc) {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc), fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); return null; }
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl.deleteProgram(p); return null; }
    p._u = Object.create(null);
    return p;
  }

  function uni(gl, prog, name) {
    return name in prog._u ? prog._u[name] : (prog._u[name] = gl.getUniformLocation(prog, name));
  }

  function bindTexUnit(gl, prog, unit, name, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(uni(gl, prog, name), unit);
  }

  function createFloatTex(gl, fmt, size, data) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, size, size, 0, gl.RGBA, gl.FLOAT, data);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  function createFbo(gl, fmt, size, data) {
    const tex = createFloatTex(gl, fmt, size, data);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
    return { tex, fbo };
  }

  function freeTarget(gl, t) {
    if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
  }

  function createPingPong(gl, fmt, size, data) {
    const a = createFbo(gl, fmt, size, data), b = createFbo(gl, fmt, size, data);
    if (!a || !b) { freeTarget(gl, a); freeTarget(gl, b); return null; }
    return { read: a, write: b };
  }

  function tryCreateWebGL2Engine(canvas, colors) {
    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;

    const progs = [
      createProgram(gl, FULLSCREEN_VS, BASE_FS),
      createProgram(gl, FULLSCREEN_VS, VEL_FS),
      createProgram(gl, FULLSCREEN_VS, OFF_FS),
      createProgram(gl, RENDER_VS, RENDER_FS),
    ];
    if (progs.some((p) => !p)) { progs.forEach((p) => p && gl.deleteProgram(p)); return null; }
    const [baseProg, velProg, offProg, renderProg] = progs;

    // 严格要求 RGBA32F 单精度浮点帧缓冲完整，避免退化至半精度 RGBA16F 后微小漫游步长陷入浮点量化死区
    const fmt = gl.RGBA32F;
    const p32 = createFbo(gl, fmt, 4, new Float32Array(64));
    if (!p32) {
      progs.forEach((p) => gl.deleteProgram(p));
      return null;
    }
    freeTarget(gl, p32);

    const vao = gl.createVertexArray();
    const nPos = new Float32Array(9), nVel = new Float32Array(9), nNrm = new Float32Array(9);
    let tier = null, basePP = null, velPP = null, offPP = null, metaTex = null;
    let simTime = 0, dpr = 1, framing = computeFraming(window.innerWidth, window.innerHeight);

    function freePair(pp) {
      if (pp) { freeTarget(gl, pp.read); freeTarget(gl, pp.write); }
    }

    function releaseTier() {
      freePair(basePP); freePair(velPP); freePair(offPP);
      if (metaTex) gl.deleteTexture(metaTex);
      tier = basePP = velPP = offPP = metaTex = null;
    }

    // 先完整分配新档位纹理再替换释放旧档位，防止低显存设备拉宽窗口时因大图分配失败而把正在运行的轻载档清空成黑屏
    function allocateTier(next) {
      const { baseData, metaData, zeroData } = buildParticleBuffers(next, framing.camDist);
      const nBase = createPingPong(gl, fmt, next.size, baseData);
      const nVelPP = createPingPong(gl, fmt, next.size, zeroData);
      const nOff = createPingPong(gl, fmt, next.size, zeroData);
      const nMeta = createFloatTex(gl, fmt, next.size, metaData);
      if (!nBase || !nVelPP || !nOff || !nMeta) {
        freePair(nBase); freePair(nVelPP); freePair(nOff);
        if (nMeta) gl.deleteTexture(nMeta);
        return false;
      }
      releaseTier();
      basePP = nBase; velPP = nVelPP; offPP = nOff; metaTex = nMeta;
      tier = next;
      canvas.dataset.engine = 'webgl2';
      canvas.dataset.particles = String(next.count);
      return true;
    }

    function resizeViewport() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      framing = computeFraming(w, h);
    }

    resizeViewport();
    if (!allocateTier(selectTier())) {
      gl.deleteVertexArray(vao);
      progs.forEach((p) => gl.deleteProgram(p));
      return null;
    }

    const swap = (pp) => { const t = pp.read; pp.read = pp.write; pp.write = t; };

    function stepPhysics(ps) {
      if (!tier || !basePP) return;
      simTime += FIXED_DT;
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, tier.size, tier.size);

      gl.useProgram(baseProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, basePP.write.fbo);
      bindTexUnit(gl, baseProg, 0, 'uBaseTex', basePP.read.tex);
      bindTexUnit(gl, baseProg, 1, 'uMetaTex', metaTex);
      gl.uniform1f(uni(gl, baseProg, 'uTime'), simTime);
      gl.uniform1f(uni(gl, baseProg, 'uDt'), FIXED_DT);
      gl.uniform1f(uni(gl, baseProg, 'uRimZ'), 1.0 / framing.camDist);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      swap(basePP);

      for (let i = 0; i < 3; i++) {
        const nd = ps.nodes[i], o = i * 3;
        nPos[o] = nd.x; nPos[o + 1] = nd.y; nPos[o + 2] = nd.z;
        nVel[o] = nd.vx; nVel[o + 1] = nd.vy; nVel[o + 2] = nd.vz;
        nNrm[o] = nd.nx; nNrm[o + 1] = nd.ny; nNrm[o + 2] = nd.nz;
      }
      gl.useProgram(velProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, velPP.write.fbo);
      bindTexUnit(gl, velProg, 0, 'uBaseTex', basePP.read.tex);
      bindTexUnit(gl, velProg, 1, 'uVelTex', velPP.read.tex);
      bindTexUnit(gl, velProg, 2, 'uOffTex', offPP.read.tex);
      bindTexUnit(gl, velProg, 3, 'uMetaTex', metaTex);
      gl.uniform1f(uni(gl, velProg, 'uDt'), FIXED_DT);
      gl.uniform1f(uni(gl, velProg, 'uCamDist'), framing.camDist);
      gl.uniform1f(uni(gl, velProg, 'uBrushEnergy'), ps.brushEnergy);
      gl.uniform1f(uni(gl, velProg, 'uBrushRadius'), tier.key === 'mobile' ? 0.56 : 0.48);
      gl.uniform1f(uni(gl, velProg, 'uPress'), ps.pressSmooth);
      gl.uniform1f(uni(gl, velProg, 'uChirality'), ps.chirality);
      gl.uniform3fv(uni(gl, velProg, 'uNodes[0]'), nPos);
      gl.uniform3fv(uni(gl, velProg, 'uNodeVels[0]'), nVel);
      gl.uniform3fv(uni(gl, velProg, 'uNodeNormals[0]'), nNrm);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      swap(velPP);

      gl.useProgram(offProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, offPP.write.fbo);
      bindTexUnit(gl, offProg, 0, 'uVelTex', velPP.read.tex);
      bindTexUnit(gl, offProg, 1, 'uOffTex', offPP.read.tex);
      gl.uniform1f(uni(gl, offProg, 'uDt'), FIXED_DT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      swap(offPP);
    }

    function renderFrame() {
      if (!tier || !basePP) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      gl.bindVertexArray(vao);
      gl.useProgram(renderProg);
      bindTexUnit(gl, renderProg, 0, 'uBaseTex', basePP.read.tex);
      bindTexUnit(gl, renderProg, 1, 'uVelTex', velPP.read.tex);
      bindTexUnit(gl, renderProg, 2, 'uOffTex', offPP.read.tex);
      bindTexUnit(gl, renderProg, 3, 'uMetaTex', metaTex);
      gl.uniform1i(uni(gl, renderProg, 'uTexSize'), tier.size);
      gl.uniform1f(uni(gl, renderProg, 'uCamDist'), framing.camDist);
      gl.uniform1f(uni(gl, renderProg, 'uAspect'), framing.aspect);
      gl.uniform1f(uni(gl, renderProg, 'uTanHalfFov'), TAN_HALF_FOV);
      gl.uniform2f(uni(gl, renderProg, 'uCenterNdc'), framing.centerX, framing.centerY);
      gl.uniform2f(uni(gl, renderProg, 'uResolutionPx'), canvas.width, canvas.height);
      gl.uniform1f(uni(gl, renderProg, 'uPointScalePx'), Math.pow(dpr, 0.82) * (tier.key === 'mobile' ? 1.12 : 1.0));
      gl.uniform1f(uni(gl, renderProg, 'uDensityGain'), tier.densityGain);
      gl.uniform3fv(uni(gl, renderProg, 'uColGlow'), colors.glow);
      gl.uniform3fv(uni(gl, renderProg, 'uColAccent'), colors.accent);
      gl.uniform3fv(uni(gl, renderProg, 'uColBright'), colors.bright);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tier.count);
    }

    return {
      getFraming: () => framing,
      resizeViewport,
      checkTierSwitch: () => { const next = selectTier(); if (!tier || next.key !== tier.key) allocateTier(next); },
      stepPhysics,
      renderFrame,
    };
  }

  // ==================== 2D Canvas 自动回退引擎（约 2,500 颗粒子） ====================
  // 防踩坑：已被 getContext('webgl2') 绑定过的 <canvas> 无法再取 2D 上下文，需克隆替换新节点
  function createCanvasFallback(initialCanvas, colors, onCanvasReplaced) {
    let canvas = initialCanvas;
    let ctx = canvas.getContext('2d');
    if (!ctx) {
      const fresh = canvas.cloneNode(false);
      canvas.replaceWith(fresh);
      canvas = fresh;
      onCanvasReplaced(fresh);
      ctx = canvas.getContext('2d');
    }

    let dpr = 1, cssW = 1, cssH = 1, simTime = 0;
    let framing = computeFraming(window.innerWidth, window.innerHeight);
    const count = FALLBACK_COUNT, bodyCount = count - 220;
    const rand = mulberry32(20262500);
    const bx = new Float32Array(count), by = new Float32Array(count), bz = new Float32Array(count);
    const ox = new Float32Array(count), oy = new Float32Array(count), oz = new Float32Array(count);
    const vx = new Float32Array(count), vy = new Float32Array(count), vz = new Float32Array(count);
    const rTgt = new Float32Array(count), seed = new Float32Array(count);
    const layer = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
      if (i < bodyCount) {
        const u = rand() * 2 - 1, phi = rand() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - u * u));
        const outer = rand() < 0.94;
        const r = outer ? 0.955 + 0.045 * rand() : 0.45 + 0.47 * Math.sqrt(rand());
        bx[i] = s * Math.cos(phi) * r; by[i] = u * r; bz[i] = s * Math.sin(phi) * r;
        rTgt[i] = r; layer[i] = outer ? 0 : 1;
      } else {
        const phi = rand() * Math.PI * 2, z = clamp(1 / framing.camDist + (rand() - 0.52) * 0.2, -0.4, 0.75);
        const xy = Math.sqrt(Math.max(0, 1 - z * z)), r = 0.992 + 0.012 * rand();
        bx[i] = xy * Math.cos(phi) * r; by[i] = xy * Math.sin(phi) * r; bz[i] = z * r;
        rTgt[i] = r; layer[i] = 2;
      }
      seed[i] = rand();
    }

    canvas.dataset.engine = 'canvas2d';
    canvas.dataset.particles = String(count);

    function resizeViewport() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = Math.max(1, window.innerWidth);
      cssH = Math.max(1, window.innerHeight);
      canvas.width = Math.max(1, Math.round(cssW * dpr));
      canvas.height = Math.max(1, Math.round(cssH * dpr));
      framing = computeFraming(cssW, cssH);
    }
    resizeViewport();

    const c255 = (v) => Math.round(clamp(v, 0, 1) * 255);
    const colGlow = `${c255(colors.glow[0])},${c255(colors.glow[1])},${c255(colors.glow[2])}`;
    const colAcc = `${c255(colors.accent[0])},${c255(colors.accent[1])},${c255(colors.accent[2])}`;
    const colBri = `${c255(colors.bright[0])},${c255(colors.bright[1])},${c255(colors.bright[2])}`;

    function stepPhysics(ps) {
      simTime += FIXED_DT;
      const rimZ = 1.0 / framing.camDist;
      const hasBrush = ps.brushEnergy > 0.001;
      const rad = 0.5 * (1 + 0.22 * ps.pressSmooth);
      const gain = (1 + 0.85 * ps.pressSmooth) * ps.brushEnergy;
      const nd = ps.nodes[0];

      for (let i = 0; i < count; i++) {
        let x = bx[i], y = by[i], z = bz[i];
        const invL = 1.0 / (Math.hypot(x, y, z) || 1.0);
        const nx = x * invL, ny = y * invL, nz = z * invL;
        if (layer[i] === 2) {
          const dir = seed[i] > 0.5 ? 1 : -1;
          const targetZ = clamp(rimZ + (seed[i] - 0.52) * 0.45, -0.5, 0.8);
          x += -ny * 0.08 * dir * FIXED_DT; y += nx * 0.08 * dir * FIXED_DT; z += (targetZ - nz) * 0.05;
        } else {
          x += (Math.sin(ny * 3.1 + simTime * 0.22) * 0.05 - nz * 0.052) * FIXED_DT;
          y += (Math.cos(nz * 2.9 - simTime * 0.19) * 0.05 + nz * 0.014) * FIXED_DT;
          z += (Math.sin(nx * 3.2 + simTime * 0.21) * 0.05 + nx * 0.052 - ny * 0.014) * FIXED_DT;
        }
        const nr = rTgt[i] / (Math.hypot(x, y, z) || 1.0);
        bx[i] = x * nr; by[i] = y * nr; bz[i] = z * nr;

        let fx = 0, fy = 0, fz = 0;
        if (hasBrush) {
          const dx = bx[i] + ox[i] - nd.x, dy = by[i] + oy[i] - nd.y, dz = bz[i] + oz[i] - nd.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < rad) {
            const t = 1 - dist / rad, fall = t * t * (3 - 2 * t) * gain * (0.75 + 0.55 * seed[i]);
            const spd = Math.min(Math.hypot(nd.vx, nd.vy, nd.vz), 4.4), invD = 1 / (dist + 0.05);
            const eddy = (seed[i] > 0.35 ? 1 : -0.6) * ps.chirality * (spd * 3 + ps.pressSmooth * 2);
            const lift = spd * 1.8 + ps.pressSmooth * 1.4;
            fx = (nd.vx * 4.2 + (nx * 0.7 + dx * invD * 0.8) * lift + (nd.ny * dz - nd.nz * dy) * invD * eddy) * fall;
            fy = (nd.vy * 4.2 + (ny * 0.7 + dy * invD * 0.8) * lift + (nd.nz * dx - nd.nx * dz) * invD * eddy) * fall;
            fz = (nd.vz * 4.2 + (nz * 0.7 + dz * invD * 0.8) * lift + (nd.nx * dy - nd.ny * dx) * invD * eddy) * fall;
          }
        }
        const w = 2.8 + 1.3 * seed[i], damp = Math.exp(-1.92 * w * FIXED_DT), k2 = w * w;
        vx[i] = (vx[i] + (fx - k2 * ox[i]) * FIXED_DT) * damp;
        vy[i] = (vy[i] + (fy - k2 * oy[i]) * FIXED_DT) * damp;
        vz[i] = (vz[i] + (fz - k2 * oz[i]) * FIXED_DT) * damp;
        ox[i] += vx[i] * FIXED_DT; oy[i] += vy[i] * FIXED_DT; oz[i] += vz[i] * FIXED_DT;
      }
    }

    function renderFrame() {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.globalCompositeOperation = 'source-over';

      const cxS = (framing.centerX * 0.5 + 0.5) * cssW;
      const cyS = (0.5 - framing.centerY * 0.5) * cssH;
      const rPx = (1 / (Math.sqrt(Math.max(1, framing.camDist * framing.camDist - 1)) * TAN_HALF_FOV)) * (cssH * 0.5);
      const glow = ctx.createRadialGradient(cxS - rPx * 0.2, cyS - rPx * 0.22, rPx * 0.05, cxS, cyS, rPx * 1.25);
      glow.addColorStop(0, `rgba(${colGlow},0.18)`);
      glow.addColorStop(0.65, `rgba(${colGlow},0.05)`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const invX = 1 / (framing.aspect * TAN_HALF_FOV), invY = 1 / TAN_HALF_FOV;

      for (let i = 0; i < count; i++) {
        const px = bx[i] + ox[i], py = by[i] + oy[i], pz = bz[i] + oz[i];
        const d0 = framing.camDist - pz;
        if (d0 <= 0.2) continue;
        const sx0 = (((px * invX) / d0 + framing.centerX) * 0.5 + 0.5) * cssW;
        const sy0 = (0.5 - ((py * invY) / d0 + framing.centerY) * 0.5) * cssH;
        const d1 = Math.max(0.2, d0 - vz[i] * 0.038);
        const sx1 = ((((px + vx[i] * 0.038) * invX) / d1 + framing.centerX) * 0.5 + 0.5) * cssW;
        const sy1 = (0.5 - (((py + vy[i] * 0.038) * invY) / d1 + framing.centerY) * 0.5) * cssH;

        const nl = 1 / (Math.hypot(px, py, pz) || 1);
        const lit = clamp((px * nl * -0.37 + py * nl * 0.49 + pz * nl * 0.79) * 0.5 + 0.5, 0.08, 1);
        const fade = 0.24 + 0.76 * smoothstep(-0.95, 0.35, pz * nl);
        const spdPx = Math.hypot(sx1 - sx0, sy1 - sy0);
        const isRim = layer[i] === 2;
        const alpha = clamp((isRim ? 0.50 + 0.40 * lit : (0.24 + 0.56 * lit) * fade) + Math.min(0.38, spdPx * 0.03), 0.06, 0.94);

        ctx.strokeStyle = `rgba(${isRim || spdPx > 2.5 ? colBri : colAcc},${alpha.toFixed(3)})`;
        ctx.lineWidth = isRim ? 1.45 : 1.15 + seed[i] * 0.95;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(spdPx > 0.6 ? sx1 : sx0 + 0.01, spdPx > 0.6 ? sy1 : sy0);
        ctx.stroke();
      }
    }

    return { getFraming: () => framing, resizeViewport, checkTierSwitch: () => {}, stepPhysics, renderFrame };
  }

  // ==================== 生命周期调度（休眠、减少动画、防抖切档与异常兜底） ====================
  function boot() {
    bindPreviewBackBridge();
    let canvas = document.getElementById('planet-canvas');
    if (!canvas) return;

    const colors = {
      glow: hexToRgb01(canvas.dataset.colGlow, [0.165, 0.29, 0.471]),
      accent: hexToRgb01(canvas.dataset.colAccent, [0.659, 0.796, 1.0]),
      bright: hexToRgb01(canvas.dataset.colBright, [0.894, 0.941, 1.0]),
    };

    const forceFallback = new URLSearchParams(window.location.search || '').get('fallback') === 'canvas';
    let engine = forceFallback ? null : tryCreateWebGL2Engine(canvas, colors);
    if (!engine) engine = createCanvasFallback(canvas, colors, (next) => { canvas = next; });

    const pointer = createPointerTracker(
      () => canvas,
      (t) => Boolean(t && t.closest && t.closest('[data-ignore-pointer], a, button'))
    );
    const reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const coarseQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;

    let rafId = 0, lastTime = 0, acc = 0, resizeTimer = 0;
    const stopLoop = () => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } };

    for (let i = 0; i < 4; i++) engine.stepPhysics(pointer.state);
    engine.renderFrame();

    function tick(now) {
      if (document.hidden || reduceQuery.matches) { rafId = 0; return; }
      acc += Math.min(Math.max(0, (now - lastTime) / 1000), 0.05);
      lastTime = now;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 3) {
        pointer.step(engine.getFraming());
        engine.stepPhysics(pointer.state);
        acc -= FIXED_DT;
        steps++;
      }
      if (steps === 3) acc = 0;
      engine.renderFrame();
      rafId = requestAnimationFrame(tick);
    }

    function syncState() {
      if (document.hidden) { stopLoop(); pointer.reset(); return; }
      if (reduceQuery.matches) { stopLoop(); engine.renderFrame(); return; }
      if (!rafId) { lastTime = performance.now(); acc = 0; rafId = requestAnimationFrame(tick); }
    }

    document.addEventListener('visibilitychange', syncState);
    if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', syncState);
    if (coarseQuery && coarseQuery.addEventListener) {
      coarseQuery.addEventListener('change', function () {
        engine.checkTierSwitch();
        if (reduceQuery.matches && !document.hidden) engine.renderFrame();
      });
    }

    window.addEventListener('resize', function () {
      engine.resizeViewport();
      if (reduceQuery.matches && !document.hidden) engine.renderFrame();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        engine.checkTierSwitch();
        if (reduceQuery.matches && !document.hidden) engine.renderFrame();
      }, 140);
    });

    // 发生上下文丢失后直接切换至 2D Canvas 新节点兜底（不调 e.preventDefault()，让浏览器立即回收已脱离 DOM 的旧 WebGL 上下文）
    canvas.addEventListener('webglcontextlost', function () {
      stopLoop();
      engine = createCanvasFallback(canvas, colors, (next) => { canvas = next; });
      syncState();
    });

    syncState();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
