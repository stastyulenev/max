/* Колесо баланса: рисует SVG-радар и обрабатывает тапы по секторам.
   areaData[areaId] = { base, bonus, value } — базовая оценка, вклад целей, итог. */

function drawWheel(container, areas, areaData, onSectorClick) {
  const n = areas.length;
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const R = 118; // максимальный радиус (оценка 10)

  const pt = (angleDeg, r) => {
    const a = ((angleDeg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const fmt = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

  let svg = `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">`;

  // сетка-радар (кольца на 2.5 / 5 / 7.5 / 10)
  for (const level of [2.5, 5, 7.5, 10]) {
    const r = (level / 10) * R;
    const points = areas.map((_, i) => fmt(pt((i * 360) / n, r))).join(" ");
    svg += `<polygon points="${points}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1"/>`;
  }

  // сектора
  const CENTER_R = 26; // центральный круг с общим баллом
  areas.forEach((area, i) => {
    const a0 = (i * 360) / n;
    const a1 = ((i + 1) * 360) / n;
    const mid = (a0 + a1) / 2;
    const data = areaData[area.id];
    const value = data ? data.value : 0;

    svg +=
      `<g class="wheel-sector" data-area="${area.id}" ` +
      `style="transform-origin:${cx}px ${cy}px; animation-delay:${i * 70}ms">`;

    // Невидимая зона клика: весь сектор нажимается, даже если он пустой
    const h1 = pt(a0, R + 40);
    const h2 = pt(a1, R + 40);
    svg +=
      `<polygon points="${fmt([cx, cy])} ${fmt(h1)} ${fmt(h2)}" ` +
      `fill="transparent" pointer-events="all"/>`;

    if (value > 0) {
      // минимальный радиус, чтобы даже малый вклад был виден за центром
      const r = Math.max((value / 10) * R, 36);
      const p1 = pt(a0, r);
      const p2 = pt(a1, r);
      svg +=
        `<polygon points="${fmt([cx, cy])} ${fmt(p1)} ${fmt(p2)}" ` +
        `fill="${area.color}" fill-opacity="0.72" ` +
        `stroke="${area.color}" stroke-width="1.5" stroke-linejoin="round"/>`;

      // число: внутри большого сектора, снаружи — маленького
      const labelR = r >= 50 ? r * 0.62 : r + 14;
      const [vx, vy] = pt(mid, labelR);
      const label = Number.isInteger(value) ? value : value.toFixed(1);
      svg += `<text class="wheel-value" x="${vx}" y="${vy}" text-anchor="middle" dominant-baseline="middle">${label}</text>`;
    }

    // подпись-эмодзи снаружи
    const [lx, ly] = pt(mid, R + 22);
    svg += `<text class="wheel-label" x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle">${area.icon}</text>`;

    svg += `</g>`;
  });

  // центр с общим баллом
  const values = areas.map((a) => (areaData[a.id] ? areaData[a.id].value : 0));
  const rated = values.filter((v) => v > 0);
  const avg = rated.length ? rated.reduce((s, v) => s + v, 0) / rated.length : 0;
  const score = Math.round(avg * 10);

  svg +=
    `<circle class="wheel-center" cx="${cx}" cy="${cy}" r="${CENTER_R}" stroke="rgba(255,255,255,0.15)"/>` +
    `<text class="wheel-score" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="middle">${score}%</text>` +
    `<text class="wheel-score-caption" x="${cx}" y="${cy + 13}" text-anchor="middle">БАЛАНС</text>` +
    `</svg>`;

  container.innerHTML = svg;

  container.querySelectorAll(".wheel-sector").forEach((g) => {
    g.addEventListener("click", () => {
      const areaId = Number(g.dataset.area);
      onSectorClick(areaId);
    });
  });

  return { avg, score };
}