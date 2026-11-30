/* 进入页实时 3D：原生 Three.js（本地 r128），鼠标拖动旋转，滚轮缩放。
 * 不依赖构建工具/网络；WebGL 不可用时保留原视频作为降级。
 */
(function () {
  'use strict';

  const boot = document.getElementById('boot');
  const canvas = document.getElementById('boot-canvas');
  if (!boot || !canvas || !window.THREE) return;

  let destroyed = false;
  let renderer;
  let scene;
  let camera;
  let world;
  let clock;
  let raf = 0;
  let startAt = 0;
  let introDone = false;
  let arrived = false;
  let wheelUsed = false;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let targetYaw = -0.05;
  let targetPitch = 0.015;
  let hoverYaw = 0;
  let hoverPitch = 0;
  let yaw = targetYaw;
  let pitch = targetPitch;
  let targetScroll = 0;
  let scrollProgress = 0;
  let lastStage = 0;
  let enterButton = null;
  const gateSpinners = [];
  const gateObjects = [];
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,.95)');
    g.addColorStop(.25, 'rgba(160,225,255,.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  const glowTexture = makeGlowTexture();

  function addGlow(parent, x, y, z, size, color, opacity) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      color: color,
      transparent: true,
      opacity: opacity == null ? .34 : opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    }));
    sprite.position.set(x, y, z);
    sprite.scale.set(size, size, 1);
    parent.add(sprite);
    return sprite;
  }

  function ringMaterial(color, intensity) {
    return new THREE.MeshBasicMaterial({
      color: color,
      transparent: true,
      opacity: .94,
      toneMapped: false,
      fog: false
    });
  }

  function addGate(z, radius, color) {
    const group = new THREE.Group();
    group.position.set(0, 2.2, z);

    // 环体外圈的加法混合光晕，让发光门在深色场景里真正“亮”起来。
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(radius, .26, 8, 96),
      new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: .16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false
      })
    );
    group.add(halo);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, .075, 8, 96),
      ringMaterial(color, 2.4)
    );
    group.add(ring);

    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(radius - .52, .018, 6, 96),
      ringMaterial(color, 1.35)
    );
    group.add(inner);

    // 环上的刻度：像舱门/档案盘的机械刻度。
    for (let i = 0; i < 20; i += 1) {
      const angle = (i / 20) * Math.PI * 2;
      const tick = new THREE.Mesh(
        new THREE.BoxGeometry(.065, i % 5 === 0 ? .42 : .26, .045),
        ringMaterial(color, 1.7)
      );
      tick.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      tick.rotation.z = angle;
      group.add(tick);
    }

    const light = new THREE.PointLight(color, 1.25, 20, 2);
    light.position.set(0, .2, .7);
    group.add(light);
    addGlow(group, 0, 0, -.2, radius * 1.9, color, .16);

    world.add(group);
    gateObjects.push(group);
    gateSpinners.push({ ring: ring, inner: inner, group: group, speed: .025 + Math.abs(z) * .001 });
    return group;
  }

  function makeCardTexture(title, subtitle, accent) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 640;
    const ctx = c.getContext('2d');

    ctx.clearRect(0, 0, 512, 640);
    ctx.fillStyle = 'rgba(5,14,23,.94)';
    ctx.fillRect(14, 14, 484, 612);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, 484, 612);

    ctx.strokeStyle = 'rgba(130,190,220,.16)';
    ctx.lineWidth = 1;
    for (let y = 96; y < 590; y += 48) {
      ctx.beginPath();
      ctx.moveTo(38, y);
      ctx.lineTo(474, y);
      ctx.stroke();
    }

    ctx.fillStyle = accent;
    ctx.font = '700 24px "Courier New", monospace';
    ctx.letterSpacing = '4px';
    ctx.fillText('STEAM / LIBRARY', 38, 62);

    ctx.fillStyle = '#eaf4fb';
    ctx.font = '800 100px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(title, 38, 236);

    ctx.fillStyle = accent;
    ctx.fillRect(38, 270, 108, 5);

    ctx.fillStyle = '#8fa8b9';
    ctx.font = '600 22px "Courier New", monospace';
    ctx.fillText(subtitle, 38, 326);

    ctx.fillStyle = 'rgba(150,205,230,.38)';
    ctx.font = '16px "Courier New", monospace';
    ctx.fillText('18 YEARS / 155,372 WORLDS', 38, 568);
    ctx.fillText('ONE PLATFORM · EVERY STORY', 38, 596);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  function addCard(x, y, z, rotY, title, subtitle, color) {
    const texture = makeCardTexture(title, subtitle, color);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 2.94),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: .94,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
        fog: false
      })
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    world.add(mesh);
    addGlow(world, x, y, z - .06, 3.4, color, .13);
    return mesh;
  }

  function addGamepad(x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.z = -.25;
    group.scale.setScalar(.78);

    const shell = new THREE.MeshStandardMaterial({ color: 0x142838, emissive: 0x0b3448, emissiveIntensity: .65, metalness: .38, roughness: .48 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, .62, .42), shell);
    body.geometry.translate(0, 0, 0);
    group.add(body);

    const gripGeo = new THREE.CylinderGeometry(.34, .44, 1.05, 12);
    [-.78, .78].forEach((gx) => {
      const grip = new THREE.Mesh(gripGeo, shell);
      grip.position.set(gx, -.48, 0);
      grip.rotation.z = gx < 0 ? -.38 : .38;
      group.add(grip);
    });

    const stickMat = new THREE.MeshStandardMaterial({ color: 0x1a2731, emissive: 0x42d6c1, emissiveIntensity: 1.8, metalness: .2, roughness: .3 });
    [-.38, .38].forEach((sx) => {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, .12, 18), stickMat);
      stick.position.set(sx, .1, .26);
      stick.rotation.x = Math.PI / 2;
      group.add(stick);
    });

    const dotMat = new THREE.MeshBasicMaterial({ color: 0x66c0f4 });
    [[-.42, .42], [.42, .42], [0, .22]].forEach(([bx, by]) => {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.055, 10, 10), dotMat);
      dot.position.set(bx, by, .25);
      group.add(dot);
    });

    addGlow(group, 0, 0, -.3, 4.4, 0x49e0c0, .16);
    world.add(group);
    return group;
  }

  function addDice(x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.set(.4, -.3, .6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xcfe7f1, emissive: 0x2a5368, emissiveIntensity: .22, metalness: .2, roughness: .42 });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18), mat);
    group.add(cube);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x0a1b26 });
    const dots = [[-.34, .34], [0, .34], [.34, .34], [-.34, 0], [0, 0], [.34, 0], [-.34, -.34], [0, -.34], [.34, -.34]];
    dots.forEach(([dx, dy], i) => {
      if (i === 0 || i === 2 || i === 4 || i === 6 || i === 8) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(.07, 12), dotMat);
        dot.position.set(dx, dy, .596);
        group.add(dot);
      }
    });
    addGlow(group, 0, 0, 0, 2.8, 0x9d7bff, .12);
    world.add(group);
  }

  function addTrophy(x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const gold = new THREE.MeshStandardMaterial({ color: 0x3a2b0e, emissive: 0xf5b942, emissiveIntensity: 1.15, metalness: .75, roughness: .28 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(.58, .28, .62, 20, 1, true), gold);
    cup.position.y = .3;
    group.add(cup);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.07, .1, .52, 10), gold);
    stem.position.y = -.18;
    group.add(stem);
    const base = new THREE.Mesh(new THREE.BoxGeometry(.72, .13, .46), gold);
    base.position.y = -.48;
    group.add(base);
    [-.72, .72].forEach((hx) => {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(.3, .045, 8, 20, Math.PI), gold);
      handle.position.set(hx, .3, 0);
      handle.rotation.z = hx < 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(handle);
    });
    addGlow(group, 0, 0, 0, 3.2, 0xf5b942, .14);
    world.add(group);
  }

  function addWheel(x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = -.35;
    const mat = new THREE.MeshStandardMaterial({ color: 0x24150c, emissive: 0xf5a623, emissiveIntensity: 1.2, metalness: .55, roughness: .32 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.8, .09, 10, 40), mat);
    group.add(rim);
    for (let i = 0; i < 3; i += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(.07, .72, .06), mat);
      spoke.position.y = .36;
      spoke.rotation.z = i * Math.PI * 2 / 3;
      group.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(.17, .17, .12, 18), mat);
    hub.rotation.x = Math.PI / 2;
    group.add(hub);
    addGlow(group, 0, 0, 0, 2.6, 0xf5a623, .15);
    world.add(group);
  }

  function makeTitleTexture() {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 1024, 512);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(102,192,244,.82)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = '#f4fbff';
    ctx.font = '800 170px "Arial Narrow", Arial, sans-serif';
    ctx.fillText('STEAM', 512, 190);

    ctx.shadowColor = 'rgba(245,185,66,.58)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#f5b942';
    ctx.font = '700 42px "Courier New", monospace';
    ctx.fillText('155,372 GAMES  ·  18 YEARS', 512, 316);

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(210,232,243,.86)';
    ctx.font = '600 24px "Courier New", monospace';
    ctx.fillText('ONE PLATFORM  ·  EVERY STORY', 512, 374);

    ctx.fillStyle = 'rgba(130,190,220,.55)';
    ctx.font = '16px "Courier New", monospace';
    ctx.fillText('STEAM MARKET OBSERVATORY / ARCHIVE 00—08', 512, 430);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  function addMonument() {
    const group = new THREE.Group();
    group.position.set(0, 2.8, -52);

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(11.2, 7.5, .5),
      new THREE.MeshStandardMaterial({ color: 0x061018, emissive: 0x0a2537, emissiveIntensity: .55, metalness: .5, roughness: .28 })
    );
    group.add(slab);

    const title = new THREE.Mesh(
      new THREE.PlaneGeometry(17.4, 8.7),
      new THREE.MeshBasicMaterial({ map: makeTitleTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false })
    );
    title.position.z = .34;
    group.add(title);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5.05, .052, 8, 96),
      ringMaterial(0xf5b942, 1.5)
    );
    ring.position.z = .42;
    group.add(ring);

    // 4 根细直边作为纪念碑框架，替代会拉出白线的大外环。
    const frameMat = ringMaterial(0x66c0f4, 1.4);
    const vertical = new THREE.BoxGeometry(.035, 6.7, .035);
    [-7.15, 7.15].forEach((x) => {
      const bar = new THREE.Mesh(vertical, frameMat);
      bar.position.set(x, 0, .42);
      group.add(bar);
    });
    const horizontal = new THREE.BoxGeometry(14.3, .035, .035);
    [3.35, -3.35].forEach((y) => {
      const bar = new THREE.Mesh(horizontal, frameMat);
      bar.position.set(0, y, .42);
      group.add(bar);
    });

    addGlow(group, 0, 0, -.25, 17, 0xf5b942, .18);
    addGlow(group, 0, 0, .3, 9, 0x66c0f4, .12);
    addGlow(group, 0, 1.1, .55, 6.2, 0xf5b942, .24);
    world.add(group);
    return group;
  }

  function addStars() {
    const count = reduced ? 220 : 720;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [new THREE.Color(0x66c0f4), new THREE.Color(0x49e0c0), new THREE.Color(0xf5b942), new THREE.Color(0xaab9c8)];
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - .5) * 34;
      positions[i * 3 + 1] = Math.random() * 12 - 1;
      positions[i * 3 + 2] = -Math.random() * 48 + 8;
      const color = palette[i % palette.length];
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: .055,
      vertexColors: true,
      transparent: true,
      opacity: .82,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    world.add(points);
  }

  function bindPointer() {
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.classList.add('is-dragging');
      canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener('pointermove', (event) => {
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        targetYaw = clamp(targetYaw + dx * .0045, -.34, .34);
        targetPitch = clamp(targetPitch + dy * .0024, -.2, .24);
        return;
      }
      hoverYaw = (event.clientX / Math.max(1, window.innerWidth) - .5) * .22;
      hoverPitch = (event.clientY / Math.max(1, window.innerHeight) - .5) * .1;
    });

    const endDrag = () => {
      dragging = false;
      canvas.classList.remove('is-dragging');
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', endDrag);
    canvas.addEventListener('pointerleave', () => {
      if (!dragging) {
        hoverYaw = 0;
        hoverPitch = 0;
      }
    });

    // 滚轮向下推进，向上回退；滑到底才抵达档案门。
    boot.addEventListener('wheel', (event) => {
      event.preventDefault();
      wheelUsed = true;
      targetScroll = clamp(targetScroll + event.deltaY * .00055, 0, 1);
    }, { passive: false });
  }

  function resize() {
    if (!renderer || !camera) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.fov = width < 900 ? 57 : 47;
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  function animate(now) {
    if (destroyed) return;
    const dt = Math.min(clock.getDelta(), .05);
    if (!startAt) startAt = now;

    const autoProgress = reduced ? 0 : clamp((now - startAt) / 6500, 0, 1) * .18;
    scrollProgress = lerp(scrollProgress, targetScroll, .2);
    const progress = clamp(Math.max(autoProgress, scrollProgress), 0, 1);
    const ease = progress * progress * (3 - 2 * progress);
    if (!introDone && progress >= .18) introDone = true;

    // 镜头沿着门轴向前推进：滚轮向下滑到底，依次穿过四道门，最后停在纪念碑前。
    camera.position.z = lerp(17, -25.0, ease);
    camera.position.y = lerp(2.35, 2.55, ease);
    camera.lookAt(0, lerp(2.0, 2.7, ease), lerp(-14, -52, ease));

    // 已经穿过的门隐藏，避免环面贴到相机上形成切线。
    gateObjects.forEach((gate) => {
      gate.visible = camera.position.z > gate.position.z + 1.5;
    });

    const desiredYaw = clamp(targetYaw + (dragging ? 0 : hoverYaw), -.4, .4);
    const desiredPitch = clamp(targetPitch + (dragging ? 0 : hoverPitch), -.25, .3);
    if (!dragging && introDone && !reduced) {
      yaw = lerp(yaw, desiredYaw + Math.sin(now * .00028) * .045, .055);
    } else {
      yaw = lerp(yaw, desiredYaw, .085);
    }
    pitch = lerp(pitch, desiredPitch, .085);
    // 到终点后收紧旋转幅度，避免把纪念碑转出画面。
    const yawLimit = progress > .82 ? .12 : .4;
    const pitchLimit = progress > .82 ? .1 : .3;
    world.rotation.y = clamp(yaw, -yawLimit, yawLimit);
    world.rotation.x = clamp(pitch, -pitchLimit, pitchLimit);

    // 滚轮真正滑到底后，才出现“进入数据世界”。
    const reached = reduced ? progress >= .97 : (wheelUsed && progress >= .97);
    if (reached !== arrived) {
      arrived = reached;
      boot.classList.toggle('is-arrived', arrived);
      if (enterButton) {
        enterButton.disabled = !arrived;
        enterButton.setAttribute('aria-hidden', arrived ? 'false' : 'true');
      }
    }

    const stage = progress >= .97 ? 4 : progress >= .72 ? 3 : progress >= .47 ? 2 : progress >= .22 ? 1 : 0;
    if (stage !== lastStage) {
      lastStage = stage;
      const hint = document.getElementById('boot-hint');
      if (hint && !hint.classList.contains('is-error')) {
        hint.textContent = stage === 4
          ? '已抵达档案门 · 点击进入数据世界'
          : stage === 0
            ? '拖动旋转 · 滚轮向下 ↓ 滑到底'
            : '已穿过 ' + stage + ' / 4 道门 · 继续向下滑';
      }
    }

    gateSpinners.forEach((item, index) => {
      item.ring.rotation.z += item.speed * dt;
      item.inner.rotation.z -= item.speed * 1.7 * dt;
      item.group.position.y = 2.2 + Math.sin(now * .0007 + index) * .12;
    });

    renderer.render(scene, camera);
    raf = window.requestAnimationFrame(animate);
  }

  function destroy() {
    destroyed = true;
    if (raf) window.cancelAnimationFrame(raf);
    document.documentElement.classList.remove('has-3d');
    window.__INTRO_3D_ACTIVE__ = false;
    if (renderer) {
      renderer.dispose();
      renderer = null;
    }
  }

  function init() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (error) {
      console.warn('WebGL 不可用，进入页回退到预渲染视频。', error);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04080d);
    scene.fog = new THREE.FogExp2(0x04080d, .0105);

    camera = new THREE.PerspectiveCamera(47, window.innerWidth / Math.max(1, window.innerHeight), .1, 120);
    camera.position.set(0, 2.35, 17);
    camera.lookAt(0, 2.0, -14);

    world = new THREE.Group();
    scene.add(world);

    world.add(new THREE.AmbientLight(0x7aa6c2, .55));
    const key = new THREE.DirectionalLight(0xcfeaff, 1.1);
    key.position.set(4, 8, 12);
    world.add(key);
    const rim = new THREE.PointLight(0x2f6fed, 1.4, 40, 2);
    rim.position.set(-8, 2, -15);
    world.add(rim);

    addGate(7, 5.2, 0x66c0f4);
    addGate(-5, 4.85, 0x49e0c0);
    addGate(-17, 4.55, 0x9d7bff);
    addGate(-40, 4.25, 0xf5b942);
    addMonument();
    addStars();

    addCard(-5.6, 4.35, -1.5, .24, 'RPG', 'TACTICAL / STORY', '#8f7bff');
    addCard(5.7, 4.7, -6.5, -.24, 'FPS', 'SQUADS / ARENA', '#66c0f4');
    addCard(-6.15, 1.35, -12.2, .18, 'INDIE', 'SOLO / EXPERIMENT', '#49e0c0');
    addCard(6.1, 1.65, -17.8, -.18, 'SIM', 'SYSTEMS / CRAFT', '#f5b942');

    addGamepad(5.35, 1.1, -6.6);
    addDice(-6.25, 3.7, -10.8);
    addTrophy(-4.9, 5.4, -21.4);
    addWheel(5.15, 1.15, -24.2);

    bindPointer();
    resize();
    window.addEventListener('resize', resize);

    document.documentElement.classList.add('has-3d');
    window.__INTRO_3D_ACTIVE__ = true;
    document.body.classList.add('is-booting');

    const video = document.getElementById('boot-video');
    if (video) {
      video.pause();
      video.classList.add('is-hidden');
    }
    enterButton = document.getElementById('enter-hall');
    if (enterButton) {
      enterButton.disabled = true;
      enterButton.setAttribute('aria-hidden', 'true');
    }
    const hint = document.getElementById('boot-hint');
    if (hint) hint.textContent = '拖动旋转 · 滚轮向下 ↓ 滑到底';

    clock = new THREE.Clock();
    raf = window.requestAnimationFrame(animate);
    window.Intro3D = {
      destroy: destroy,
      isActive: function () { return !destroyed; }
    };
  }

  init();
})();
