// 纯函数 SVG 图表：不依赖任何外部库或 CDN，返回 SVG 字符串。
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function emptyChart(text = '暂无数据', h = 220) {
  return `<svg viewBox="0 0 640 ${h}" preserveAspectRatio="xMidYMid meet" class="svg-chart" role="img" aria-label="${esc(text)}"><text x="320" y="${h / 2}" text-anchor="middle" class="svg-empty">${esc(text)}</text></svg>`;
}

export function scoreRing(score) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const has = score !== null && score !== undefined;
  const val = has ? Math.max(0, Math.min(100, Number(score))) : 0;
  const dash = (val / 100) * c;
  const cls = !has ? 'ring-none' : val >= 80 ? 'ring good' : val >= 60 ? 'ring mid' : 'ring low';
  return `<svg viewBox="0 0 120 120" class="ring-svg" role="img" aria-label="今日综合评分 ${has ? val : '暂无'}">
    <circle cx="60" cy="60" r="${r}" class="ring-track"></circle>
    <circle cx="60" cy="60" r="${r}" class="${cls}" stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"></circle>
    <text x="60" y="58" text-anchor="middle" class="ring-num">${has ? val : '—'}</text>
    <text x="60" y="77" text-anchor="middle" class="ring-unit">${has ? '分 / 100' : '待完善档案'}</text>
  </svg>`;
}

export function calorieChart(daily) {
  const W = 640;
  const H = 260;
  const padL = 46;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  if (!daily || !daily.length) return emptyChart('暂无数据', H);
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const values = daily.flatMap((d) => [d.intake_kcal, d.burn_kcal, d.target_kcal || 0]);
  const maxV = Math.max(100, ...values) * 1.15;
  const y = (v) => padT + plotH - (v / maxV) * plotH;
  const n = daily.length;
  const band = plotW / n;
  const barW = Math.max(2, Math.min(11, band / 3));
  const labelEvery = n <= 7 ? 1 : n <= 30 ? Math.ceil(n / 10) : Math.ceil(n / 12);

  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const v = Math.round((maxV * i) / 4);
    const yy = y(v);
    grid += `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" class="grid-line"></line>`;
    grid += `<text x="${padL - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end" class="axis-text">${v}</text>`;
  }

  let bars = '';
  daily.forEach((d, i) => {
    const cx = padL + band * i + band / 2;
    const hI = Math.max(0, y(0) - y(d.intake_kcal));
    const hB = Math.max(0, y(0) - y(d.burn_kcal));
    bars += `<rect x="${(cx - barW - 1.2).toFixed(1)}" y="${y(d.intake_kcal).toFixed(1)}" width="${barW.toFixed(1)}" height="${hI.toFixed(1)}" rx="2" class="bar-intake"><title>${d.date} 摄入 ${d.intake_kcal} kcal</title></rect>`;
    bars += `<rect x="${(cx + 1.2).toFixed(1)}" y="${y(d.burn_kcal).toFixed(1)}" width="${barW.toFixed(1)}" height="${hB.toFixed(1)}" rx="2" class="bar-burn"><title>${d.date} 运动消耗 ${d.burn_kcal} kcal</title></rect>`;
    if (i % labelEvery === 0 || i === n - 1) {
      bars += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" class="axis-text">${d.date.slice(5)}</text>`;
    }
  });

  const target = daily[0].target_kcal;
  const targetLine = target
    ? `<line x1="${padL}" y1="${y(target).toFixed(1)}" x2="${W - padR}" y2="${y(target).toFixed(1)}" class="target-line"><title>每日目标摄入 ${target} kcal</title></line>`
    : '';
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" class="svg-chart" role="img" aria-label="热量平衡柱状图与目标线">${grid}${bars}${targetLine}</svg>`;
}

export function macroDonut(macros, totalKcal) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const sw = 20;
  const totalPct = (macros.protein_pct || 0) + (macros.carbs_pct || 0) + (macros.fat_pct || 0);
  if (!totalKcal || totalPct <= 0) {
    return `<svg viewBox="0 0 160 160" class="svg-chart donut-svg" role="img" aria-label="暂无营养素数据">
      <circle cx="80" cy="80" r="${r}" class="donut-track" stroke-width="${sw}" fill="none"></circle>
      <text x="80" y="78" text-anchor="middle" class="donut-center">0</text>
      <text x="80" y="96" text-anchor="middle" class="donut-sub">kcal</text>
    </svg>`;
  }
  const segs = [
    { cls: 'seg-protein', pct: macros.protein_pct || 0 },
    { cls: 'seg-carbs', pct: macros.carbs_pct || 0 },
    { cls: 'seg-fat', pct: macros.fat_pct || 0 },
  ];
  let offset = 0;
  let circles = '';
  for (const s of segs) {
    if (s.pct <= 0) continue;
    const len = (s.pct / 100) * c;
    circles += `<circle cx="80" cy="80" r="${r}" fill="none" stroke-width="${sw}" class="${s.cls}" stroke-dasharray="${len.toFixed(1)} ${(c - len).toFixed(1)}" stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 80 80)"></circle>`;
    offset += len;
  }
  return `<svg viewBox="0 0 160 160" class="svg-chart donut-svg" role="img" aria-label="三大营养素供能占比">${circles}
    <text x="80" y="78" text-anchor="middle" class="donut-center">${Math.round(totalKcal)}</text>
    <text x="80" y="96" text-anchor="middle" class="donut-sub">kcal</text>
  </svg>`;
}

export function bodyChart(body, targetWeight) {
  const W = 640;
  const H = 240;
  const padL = 46;
  const padR = 46;
  const padT = 18;
  const padB = 32;
  if (!body || !body.length) return emptyChart('暂无体重记录，保存健康档案后开始积累', H);
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = body.length;
  const weights = body.map((b) => b.weight_kg);
  const fatVals = body.map((b) => b.body_fat_pct).filter((v) => v !== null && v !== undefined);
  const targets = targetWeight ? [...weights, targetWeight] : weights;
  const wMin = Math.min(...targets) - 1;
  const wMax = Math.max(...targets) + 1;
  const yW = (v) => padT + plotH - ((v - wMin) / (wMax - wMin)) * plotH;
  const xAt = (i) => (n === 1 ? padL + plotW / 2 : padL + (plotW * i) / (n - 1));

  let grid = '';
  for (let i = 0; i <= 3; i++) {
    const v = wMin + ((wMax - wMin) * i) / 3;
    const yy = yW(v);
    grid += `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" class="grid-line"></line>`;
    grid += `<text x="${padL - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end" class="axis-text">${v.toFixed(1)}</text>`;
  }
  const labelEvery = n <= 6 ? 1 : Math.ceil(n / 8);
  for (let i = 0; i < n; i++) {
    if (i % labelEvery === 0 || i === n - 1) {
      grid += `<text x="${xAt(i).toFixed(1)}" y="${H - 12}" text-anchor="middle" class="axis-text">${body[i].date.slice(5)}</text>`;
    }
  }

  const wPoints = body.map((b, i) => `${xAt(i).toFixed(1)},${yW(b.weight_kg).toFixed(1)}`).join(' ');
  const weightLine = n > 1 ? `<polyline points="${wPoints}" class="line-weight" fill="none"></polyline>` : '';
  let dots = '';
  body.forEach((b, i) => {
    dots += `<circle cx="${xAt(i).toFixed(1)}" cy="${yW(b.weight_kg).toFixed(1)}" r="3.5" class="dot-weight"><title>${b.date} 体重 ${b.weight_kg} kg</title></circle>`;
  });
  const first = body[0];
  const last = body[n - 1];
  const labels = `<text x="${xAt(n === 1 ? 0 : n - 1).toFixed(1)}" y="${(yW(last.weight_kg) - 9).toFixed(1)}" text-anchor="${n === 1 ? 'middle' : 'end'}" class="chart-label">${last.weight_kg} kg</text>`;

  const targetLine = targetWeight
    ? `<line x1="${padL}" y1="${yW(targetWeight).toFixed(1)}" x2="${W - padR}" y2="${yW(targetWeight).toFixed(1)}" class="target-line"><title>目标体重 ${targetWeight} kg</title></line>
       <text x="${W - padR}" y="${(yW(targetWeight) - 5).toFixed(1)}" text-anchor="end" class="chart-label target-label">目标 ${targetWeight} kg</text>`
    : '';

  let fatLine = '';
  if (fatVals.length >= 2 && fatVals.length === body.filter((b) => b.body_fat_pct !== null && b.body_fat_pct !== undefined).length) {
    const fMin = Math.min(...fatVals) - 1;
    const fMax = Math.max(...fatVals) + 1;
    const yF = (v) => padT + plotH - ((v - fMin) / (fMax - fMin)) * plotH;
    const fPoints = body.map((b, i) => `${xAt(i).toFixed(1)},${yF(b.body_fat_pct).toFixed(1)}`).join(' ');
    fatLine = `<polyline points="${fPoints}" class="line-fat" fill="none"></polyline>
      <text x="${W - padR + 8}" y="${(yF(fMin) + 14).toFixed(1)}" text-anchor="start" class="axis-text">${fMin.toFixed(1)}%</text>
      <text x="${W - padR + 8}" y="${(yF(fMax) + 4).toFixed(1)}" text-anchor="start" class="axis-text">${fMax.toFixed(1)}%</text>`;
  } else if (fatVals.length === 1 && body.length >= 1) {
    const only = body.find((b) => b.body_fat_pct !== null && b.body_fat_pct !== undefined);
    fatLine = `<circle cx="${xAt(0).toFixed(1)}" cy="${(padT + 10).toFixed(1)}" r="0" class="dot-fat"></circle>
      <text x="${padL + 4}" y="${(padT + 12).toFixed(1)}" class="chart-label fat-label">体脂率 ${only.body_fat_pct}%</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" class="svg-chart" role="img" aria-label="体重与体脂率趋势折线图">${grid}${targetLine}${fatLine}${weightLine}${dots}${labels}</svg>`;
}
