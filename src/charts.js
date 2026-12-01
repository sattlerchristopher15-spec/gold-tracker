// Inline SVG line chart / sparkline.
export function lineChart(values, { w = 320, h = 140, spark = false, label = 'Kursverlauf' } = {}) {
  if (values.length < 2) {
    return spark ? '<div class="spark"></div>'
      : '<p class="muted small chart-empty">Noch zu wenig Kursdaten. Der Verlauf wächst mit jedem Tag, an dem die App einen Preis lädt.</p>';
  }
  const min = Math.min(...values), max = Math.max(...values), pad = 4;
  const x = (i) => ((i / (values.length - 1)) * w).toFixed(1);
  const y = (v) => (max === min ? h / 2 : pad + (1 - (v - min) / (max - min)) * (h - 2 * pad)).toFixed(1);
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return `<svg class="${spark ? 'spark' : 'chart'}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${label}">
<polygon points="0,${h} ${line} ${w},${h}" fill="rgba(212,168,69,.12)"/>
<polyline points="${line}" fill="none" stroke="#D4A845" stroke-width="${spark ? 1.5 : 2}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
