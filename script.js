(() => {
  const canvas      = document.getElementById("scene");
  const ctx         = canvas.getContext("2d");
  const timeScaleInput = document.getElementById("timeScale");
  const timeScaleLabel = document.getElementById("timeScaleLabel");
  const statusEl    = document.getElementById("status");
  const planetName  = document.getElementById("planetName");
  const planetData  = document.getElementById("planetData");
  const focusBtn    = document.getElementById("focusBtn");
  const dateInput   = document.getElementById("dateInput");
  const ephemerisBtn = document.getElementById("ephemerisBtn");

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp  = (a, b, t) => a + (b - a) * t;

  // ── Ephemeris: mean longitude at J2000.0 and daily motion (deg/day) ───────
  // Source: NASA Keplerian Elements for Approximate Positions of Major Planets
  const ORBITAL = {
    Mercury: { L0: 252.25032, dL: 4.09233  },
    Venus:   { L0: 181.97973, dL: 1.60217  },
    Earth:   { L0: 100.46457, dL: 0.98560  },
    Mars:    { L0: 355.45332, dL: 0.52403  },
    Jupiter: { L0:  34.40438, dL: 0.08309  },
    Saturn:  { L0:  50.07747, dL: 0.03346  },
    Uranus:  { L0: 314.05501, dL: 0.01175  },
    Neptune: { L0: 304.34867, dL: 0.00599  },
    Ceres:   { L0:  95.98,    dL: 0.21407  },
    Pluto:   { L0: 238.92881, dL: 0.00397  }
  };

  const J2000 = Date.UTC(2000, 0, 1, 12, 0, 0);

  function daysSinceJ2000(date) {
    return (date.getTime() - J2000) / 86400000;
  }

  function ephemerisAngle(name, d) {
    const o = ORBITAL[name];
    const L = ((o.L0 + o.dL * d) % 360 + 360) % 360;
    return (L * Math.PI) / 180;
  }

  // ── Planet definitions ────────────────────────────────────────────────────
  const DEFS = [
    { name: "Mercury", radius: 4,  orbit:  45, speed: 4.15,    color: "#cbd5e1", moons: 0,   info: "Closest to the Sun. A Mercurian day lasts 59 Earth days." },
    { name: "Venus",   radius: 6,  orbit:  70, speed: 1.62,    color: "#f59e0b", moons: 0,   info: "Hottest planet due to greenhouse effect. Retrograde rotation." },
    { name: "Earth",   radius: 6,  orbit:  95, speed: 1.0,     color: "#38bdf8", moons: 1,   info: "Reference orbital ratio 1.0. Only known inhabited world." },
    { name: "Mars",    radius: 5,  orbit: 125, speed: 0.53,    color: "#f97316", moons: 2,   info: "Home to Olympus Mons, the tallest volcano in the solar system." },
    { name: "Ceres",   radius: 3,  orbit: 148, speed: 0.2141,  color: "#94a3b8", moons: 0,   info: "Largest object in the asteroid belt. Dwarf planet since 2006." },
    { name: "Jupiter", radius: 11, orbit: 170, speed: 0.084,   color: "#fcd34d", moons: 95,  info: "Largest planet. The Great Red Spot storm has raged 300+ years." },
    { name: "Saturn",  radius: 10, orbit: 210, speed: 0.034,   color: "#fde68a", moons: 146, info: "Iconic rings of ice and rock. Least dense planet — floats on water." },
    { name: "Uranus",  radius: 8,  orbit: 250, speed: 0.012,   color: "#7dd3fc", moons: 27,  info: "Rotates on its side. Coldest atmosphere at −224 °C." },
    { name: "Neptune", radius: 8,  orbit: 290, speed: 0.006,   color: "#60a5fa", moons: 16,  info: "Windiest planet — gusts reach 2 100 km/h. 165-year orbit." },
    { name: "Pluto",   radius: 3,  orbit: 335, speed: 0.00397, color: "#c4a882", moons: 5,   info: "Dwarf planet in the Kuiper Belt, reclassified in 2006." }
  ];

  const planets = DEFS.map((p, i) => ({ ...p, angle: i * 0.65, sx: 0, sy: 0 }));

  // ── Asteroid belt: 300 rocks between Mars & Jupiter ──────────────────────
  // LCG-seeded so the pattern is deterministic and cheap to generate
  const ASTEROIDS = Array.from({ length: 300 }, (_, i) => {
    const s1 = (i * 1664525 + 1013904223) >>> 0;
    const s2 = (s1 * 1664525 + 1013904223) >>> 0;
    const s3 = (s2 * 1664525 + 1013904223) >>> 0;
    return {
      angle:  (s1 / 0xFFFFFFFF) * Math.PI * 2,
      orbit:  130 + (s2 / 0xFFFFFFFF) * 33,   // 130 – 163 (between Mars 125 & Ceres 148 & Jupiter 170)
      alpha:  0.18 + (s3 / 0xFFFFFFFF) * 0.22
    };
  });

  // ── State ─────────────────────────────────────────────────────────────────
  let width = 0, height = 0;
  let paused = false;
  let selected = null;
  let focused  = null;   // planet the camera trails
  let ephemerisMode = false;

  // Camera offset — smoothly lerped each frame
  const cam = { ox: 0, oy: 0, tx: 0, ty: 0 };

  // ── Resize ────────────────────────────────────────────────────────────────
  function resize() {
    width  = window.innerWidth;
    height = window.innerHeight;
    canvas.width  = width;
    canvas.height = height;
  }

  function setStatus(msg) { statusEl.textContent = msg; }

  // ── Apply ephemeris to all planet angles ──────────────────────────────────
  function applyEphemeris(date) {
    const d = daysSinceJ2000(date);
    planets.forEach(p => {
      if (ORBITAL[p.name]) p.angle = ephemerisAngle(p.name, d);
    });
  }

  // ── Main draw loop ────────────────────────────────────────────────────────
  function drawScene(dt) {
    const cx = width  / 2;
    const cy = height / 2;
    const bs = Math.min(width, height) / 760;   // baseScale

    ctx.clearRect(0, 0, width, height);

    // Stars — drawn without camera offset so they stay fixed
    for (let i = 0; i < 400; i++) {
      const sx = (i * 97  + 13) % width;
      const sy = (i * 57  +  7) % height;
      ctx.fillStyle = `rgba(255,255,255,${0.12 + (i % 5) * 0.10})`;
      ctx.fillRect(sx, sy, 1.2, 1.2);
    }

    // Update planet angles (skip in ephemeris mode — positions are fixed)
    const ts = clamp(Number(timeScaleInput.value), 0.1, 5);
    timeScaleLabel.textContent = `${ts.toFixed(1)}x`;
    if (!paused && !ephemerisMode) {
      planets.forEach(p => { p.angle += dt * ts * p.speed; });
    }

    // Compute screen positions relative to canvas centre (no cam yet)
    planets.forEach(p => {
      const orbit = p.orbit * bs;
      p.sx = cx + Math.cos(p.angle) * orbit;
      p.sy = cy + Math.sin(p.angle) * orbit;
    });

    // Camera target: trail focused planet, else drift back to centre
    if (focused) {
      cam.tx = cx - focused.sx;
      cam.ty = cy - focused.sy;
    } else {
      cam.tx = 0;
      cam.ty = 0;
    }
    cam.ox = lerp(cam.ox, cam.tx, 0.07);
    cam.oy = lerp(cam.oy, cam.ty, 0.07);

    // All scene objects rendered inside camera transform
    ctx.save();
    ctx.translate(cam.ox, cam.oy);

    // Sun glow
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 32 * bs);
    glow.addColorStop(0,   "rgba(251,191,36,0.85)");
    glow.addColorStop(0.5, "rgba(251,191,36,0.15)");
    glow.addColorStop(1,   "rgba(251,191,36,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 32 * bs, 0, Math.PI * 2);
    ctx.fill();

    // Sun core
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(cx, cy, 14 * bs, 0, Math.PI * 2);
    ctx.fill();

    // Asteroid belt — drawn before orbit rings so they sit beneath them
    ASTEROIDS.forEach(a => {
      const orbit = a.orbit * bs;
      const ax = cx + Math.cos(a.angle) * orbit;
      const ay = cy + Math.sin(a.angle) * orbit;
      ctx.fillStyle = `rgba(148,163,184,${a.alpha})`;
      ctx.fillRect(ax - 0.8, ay - 0.8, 1.6, 1.6);
    });

    // Orbit rings + planets
    planets.forEach(p => {
      const orbit  = p.orbit * bs;
      const isSel  = selected && selected.name === p.name;
      const isFoc  = focused  && focused.name  === p.name;

      // Orbit ring — dashed for dwarf planets
      ctx.setLineDash(p.name === "Pluto" || p.name === "Ceres" ? [4, 4] : []);
      ctx.strokeStyle = isSel ? "rgba(147,197,253,0.45)" : "rgba(148,163,184,0.18)";
      ctx.lineWidth   = isSel ? 1.5 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, orbit, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;

      // Planet body
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.radius * bs, 0, Math.PI * 2);
      ctx.fill();

      // Saturn's ring
      if (p.name === "Saturn") {
        ctx.strokeStyle = "rgba(250,204,21,0.65)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, 15 * bs, 7 * bs, 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      // Selection / focus halo
      if (isSel) {
        ctx.strokeStyle = isFoc ? "#f59e0b" : "#93c5fd";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, (p.radius + 4) * bs, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;

        // Name label above planet
        ctx.fillStyle = "#e2e8f0";
        ctx.font = `${Math.round(11 * bs)}px Segoe UI, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(p.name, p.sx, p.sy - (p.radius + 8) * bs);
      }
    });

    ctx.restore();
  }

  // ── Click / touch hit-test ────────────────────────────────────────────────
  function pickPlanet(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    // Inverse-transform the click point by the current camera offset
    const x = clientX - rect.left - cam.ox;
    const y = clientY - rect.top  - cam.oy;

    const hit = planets.find(p => {
      const dx = x - p.sx;
      const dy = y - p.sy;
      return Math.hypot(dx, dy) <= Math.max(12, p.radius + 8);
    });

    if (!hit) {
      selected = null;
      focused  = null;
      planetName.textContent  = "No planet selected";
      planetData.textContent  = "Tap/click a planet to view details.";
      focusBtn.textContent    = "Focus Camera";
      focusBtn.disabled       = true;
      focusBtn.classList.remove("following");
      return;
    }

    selected = hit;
    planetName.textContent = hit.name;
    planetData.innerHTML = `
      <strong>Orbital speed ratio:</strong> ${hit.speed.toFixed(4)}<br>
      <strong>Moons:</strong> ${hit.moons}<br>
      <em>${hit.info}</em>
    `;
    focusBtn.disabled = false;
    const isFollowing = focused && focused.name === hit.name;
    focusBtn.textContent = isFollowing ? "Unfollow" : "Focus Camera";
    focusBtn.classList.toggle("following", isFollowing);
  }

  // ── Focus button ──────────────────────────────────────────────────────────
  focusBtn.addEventListener("click", () => {
    if (!selected) return;
    if (focused && focused.name === selected.name) {
      focused = null;
      focusBtn.textContent = "Focus Camera";
      focusBtn.classList.remove("following");
      setStatus(`Unfollowed ${selected.name}.`);
    } else {
      focused = selected;
      focusBtn.textContent = "Unfollow";
      focusBtn.classList.add("following");
      setStatus(`Following ${selected.name}.`);
    }
  });

  // ── Pause / Resume ────────────────────────────────────────────────────────
  document.getElementById("pauseBtn").addEventListener("click", () => {
    paused = true;
    setStatus("Paused.");
  });

  document.getElementById("resumeBtn").addEventListener("click", () => {
    paused = false;
    ephemerisMode = false;
    setStatus("Running.");
  });

  // ── Time scale ────────────────────────────────────────────────────────────
  timeScaleInput.addEventListener("input", () => {
    const ts = clamp(Number(timeScaleInput.value), 0.1, 5);
    timeScaleInput.value = String(ts);
    timeScaleLabel.textContent = `${ts.toFixed(1)}x`;
  });

  // ── Ephemeris date picker ─────────────────────────────────────────────────
  ephemerisBtn.addEventListener("click", () => {
    if (!dateInput.value) { setStatus("Pick a date first."); return; }
    const d = new Date(dateInput.value + "T12:00:00Z");
    if (isNaN(d.getTime())) { setStatus("Invalid date."); return; }
    ephemerisMode = true;
    paused = true;
    applyEphemeris(d);
    setStatus(`Ephemeris: ${d.toDateString()}`);
  });

  // ── Set today as default date ─────────────────────────────────────────────
  dateInput.value = new Date().toISOString().split("T")[0];

  // ── Canvas events ─────────────────────────────────────────────────────────
  canvas.addEventListener("click", e => pickPlanet(e.clientX, e.clientY));
  canvas.addEventListener("touchstart", e => {
    const t = e.changedTouches[0];
    if (t) pickPlanet(t.clientX, t.clientY);
  }, { passive: true });

  window.addEventListener("resize", resize);

  // ── Animate ───────────────────────────────────────────────────────────────
  let last = performance.now();
  function animate(now) {
    const dt = Math.max(0.001, (now - last) / 1000);
    last = now;
    drawScene(dt);
    requestAnimationFrame(animate);
  }

  resize();
  requestAnimationFrame(animate);
})();
