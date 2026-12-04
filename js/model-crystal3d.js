/* 09 模型实验室 · 3D 概率观测台
 * 中心晶体 = 预测概率；周围 5 块碎片 = 当前输入的主要驱动。
 * 只用本地 three.js r128 与运行时几何，不加载外部模型；WebGL 不可用时整块降级隐藏。
 */
(function () {
  'use strict';

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LOW = new THREE.Color(0x49e0c0);
  const HIGH = new THREE.Color(0xf5b542);
  const POS = new THREE.Color(0xf5a623);
  const NEG = new THREE.Color(0x49e0c0);

  let inited = false;
  let renderer = null;
  let scene = null;
  let camera = null;
  let world = null;
  let core = null;
  let coreMat = null;
  let wire = null;
  let rings = [];
  let coreLight = null;
  let shards = [];
  let starField = null;
  let clock = null;
  let raf = 0;
  let visible = true;
  let canvas = null;
  let container = null;

  let targetProb = 0.08;
  let currentProb = 0.08;
  let targetDrivers = [];
  let yaw = 0;
  let pitch = -0.06;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let driverList = null;

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const DEFAULT_DRIVERS = [
    { label: '主类型', value: 0 },
    { label: '售价', value: 0 },
    { label: '开发商', value: 0 },
    { label: '平台', value: 0 },
    { label: '语言', value: 0 },
  ];

  function resize() {
    if (!renderer || !camera || !container) return;
    const width = Math.max(280, container.clientWidth);
    const height = Math.max(220, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function buildShards() {
    const geo = new THREE.OctahedronGeometry(0.26, 0);
    for (let i = 0; i < 5; i += 1) {
      const material = new THREE.MeshStandardMaterial({
        color: NEG,
        emissive: NEG,
        emissiveIntensity: 0.8,
        metalness: 0.2,
        roughness: 0.35,
        flatShading: true,
      });
      const mesh = new THREE.Mesh(geo, material);
      const group = new THREE.Group();
      const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
      group.position.set(Math.cos(angle) * 2.45, 0, Math.sin(angle) * 2.1);
      group.add(mesh);
      world.add(group);
      shards.push({ group, mesh, material, angle, current: 0 });
    }
  }

  function setDrivers(rows) {
    targetDrivers = Array.isArray(rows) && rows.length ? rows : [];
    shards.forEach((shard, i) => {
      shard.group.visible = !!targetDrivers[i];
    });
    if (!driverList) return;
    const list = (targetDrivers.length ? targetDrivers : DEFAULT_DRIVERS).slice(0, 5);
    driverList.innerHTML = list.map((row) => {
      const value = clamp(Number(row.value) || 0, -1.2, 1.2);
      const short = String(row.label || '特征')
        .replace(/^(主类型|标签) · /, '')
        .replace(/[<>&"]/g, '');
      const label = short.length > 11 ? short.slice(0, 10) + '…' : short;
      const up = value >= 0;
      return '<span><i class="' + (up ? '' : 'is-down') + '"></i><b>' + label +
        '</b><em class="' + (up ? '' : 'is-down') + '">' +
        (up ? '+' : '') + value.toFixed(2) + '</em></span>';
    }).join('');
  }

  function animate() {
    if (!inited) return;
    raf = window.requestAnimationFrame(animate);
    if (!visible) return;

    const dt = Math.min(clock.getDelta(), 0.05);
    currentProb += (targetProb - currentProb) * Math.min(1, dt * 4);

    const t = clamp(currentProb, 0, 1);
    const scale = 0.82 + t * 0.62;
    if (!reduced) {
      core.rotation.y += dt * 0.35;
      core.rotation.x += dt * 0.1;
      if (!dragging) yaw += dt * 0.08;
    }
    core.scale.setScalar(scale);
    coreMat.color.lerpColors(LOW, HIGH, t);
    coreMat.emissive.copy(coreMat.color);
    coreMat.emissiveIntensity = 0.2 + t * 0.55;
    coreLight.color.copy(coreMat.color);
    coreLight.intensity = 0.35 + t * 0.95;
    coreLight.distance = 5 + t * 3;

    rings.forEach((ring, i) => {
      ring.rotation.z += dt * (0.12 + i * 0.08);
      ring.material.opacity = 0.16 + t * 0.2;
    });

    const yawLimit = dragging ? 0.68 : 0.5;
    yaw = clamp(yaw, -yawLimit, yawLimit);
    pitch = clamp(pitch, -0.2, 0.26);
    world.rotation.y = yaw;
    world.rotation.x = pitch;

    shards.forEach((shard, i) => {
      const row = targetDrivers[i];
      const target = row ? clamp(Number(row.value) || 0, -1.2, 1.2) : 0;
      shard.current += (target - shard.current) * Math.min(1, dt * 5);
      const lift = shard.current * 0.62;
      shard.group.position.y = 0.1 + lift;
      shard.mesh.scale.setScalar(0.72 + Math.min(1.1, Math.abs(shard.current)) * 0.66);
      const targetColor = shard.current >= 0 ? POS : NEG;
      shard.material.color.lerp(targetColor, Math.min(1, dt * 5));
      shard.material.emissive.copy(shard.material.color);
      shard.material.emissiveIntensity = 0.45 + Math.min(0.9, Math.abs(shard.current));
      shard.mesh.rotation.x += dt * 0.4;
      shard.mesh.rotation.y += dt * 0.5;
    });

    if (!dragging && !reduced) world.rotation.y = yaw + Math.sin(clock.elapsedTime * 0.2) * 0.015;
    renderer.render(scene, camera);
  }

  function init(canvasEl) {
    if (inited || !canvasEl || !window.THREE) return false;
    canvas = canvasEl;
    container = canvasEl.parentElement;
    driverList = document.getElementById('model-3d-drivers');

    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      console.warn('模型实验室 3D 不可用，已降级为 2D 解释。', error);
      container.classList.add('is-unavailable');
      return false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
    camera.position.set(0, 1.15, 7.2);
    camera.lookAt(0, 0, 0);

    world = new THREE.Group();
    scene.add(world);

    scene.add(new THREE.AmbientLight(0x7aa6c2, 0.55));
    const key = new THREE.DirectionalLight(0xd7efff, 1.25);
    key.position.set(3.5, 5, 5);
    scene.add(key);
    const rim = new THREE.PointLight(0x2f6fed, 1.4, 18, 2);
    rim.position.set(-4, 1.2, -3);
    scene.add(rim);
    coreLight = new THREE.PointLight(0x49e0c0, 1, 8, 2);
    world.add(coreLight);

    coreMat = new THREE.MeshStandardMaterial({
      color: LOW.clone(),
      emissive: LOW.clone(),
      emissiveIntensity: 0.7,
      metalness: 0.4,
      roughness: 0.22,
      flatShading: true,
    });
    core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.92, 1), coreMat);
    world.add(core);

    wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.2, 1)),
      new THREE.LineBasicMaterial({
        color: 0x9fe8ff, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    world.add(wire);

    for (let i = 0; i < 3; i += 1) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.55 + i * 0.38, 0.012, 6, 96),
        new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xb99cff : 0x66c0f4,
          transparent: true,
          opacity: 0.2,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.rotation.x = Math.PI / 2.2 + i * 0.34;
      ring.rotation.y = i * 0.6;
      world.add(ring);
      rings.push(ring);
    }

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.72, 2.4, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x66c0f4, transparent: true, opacity: 0.055,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    beam.position.y = -1.25;
    world.add(beam);

    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(2.5, 2.54, 96),
      new THREE.MeshBasicMaterial({
        color: 0x66c0f4, transparent: true, opacity: 0.26,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
      })
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -1.2;
    world.add(floorRing);

    const starGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i += 1) {
      const r = 3.2 + Math.random() * 5.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * 0.7;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0x9cc9e4, size: 0.018, transparent: true, opacity: 0.75,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    scene.add(starField);

    buildShards();
    setDrivers(DEFAULT_DRIVERS);
    resize();

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        visible = entries[0] ? entries[0].isIntersecting : true;
      }, { threshold: 0.05 });
      io.observe(container.closest('#model-lab') || container);
    }
    window.addEventListener('resize', resize);

    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      yaw += (event.clientX - lastX) * 0.005;
      pitch += (event.clientY - lastY) * 0.003;
      lastX = event.clientX;
      lastY = event.clientY;
    });
    const endDrag = () => { dragging = false; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', endDrag);

    clock = new THREE.Clock();
    inited = true;
    raf = window.requestAnimationFrame(animate);
    return true;
  }

  function update(payload) {
    if (payload && typeof payload === 'object') {
      targetProb = clamp(Number(payload.probability) || 0, 0, 1);
      setDrivers(payload.drivers);
    } else {
      targetProb = clamp(Number(payload) || 0, 0, 1);
    }
  }

  window.ModelCrystal3D = { init: init, update: update };
})();
