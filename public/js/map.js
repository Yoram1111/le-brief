// Carte météo de la France métropolitaine (contour simplifié, projection équirectangulaire).
const MAINLAND = [[51.09,2.54],[50.7,3.25],[50.33,4.05],[49.99,4.43],[50.15,4.83],[49.8,4.95],[49.55,5.83],[49.47,6.37],[49.11,6.73],[49.18,7.4],[48.97,8.2],[48.58,7.8],[48.1,7.57],[47.59,7.59],[47.43,6.98],[47.08,6.7],[46.45,6.1],[46.15,5.97],[46.4,6.8],[45.93,7.03],[45.82,6.86],[45.4,7.1],[45.1,6.65],[44.83,6.98],[44.37,6.9],[44.15,7.68],[43.78,7.53],[43.7,7.27],[43.42,6.75],[43.12,6.36],[43.1,5.92],[43.21,5.36],[43.4,4.85],[43.53,4.15],[43.33,3.5],[43.1,3.08],[42.52,3.15],[42.44,2.7],[42.48,1.97],[42.66,1.72],[42.7,0.7],[42.84,0.1],[42.82,-0.5],[43.05,-1.4],[43.37,-1.78],[43.48,-1.56],[44.15,-1.3],[44.65,-1.25],[45.1,-1.15],[45.6,-1.2],[46,-1.1],[46.4,-1.5],[46.8,-2.15],[47.1,-2.2],[47.28,-2.5],[47.5,-2.75],[47.7,-3.4],[47.8,-4.2],[47.97,-4.7],[48.25,-4.55],[48.38,-4.78],[48.62,-4.55],[48.7,-3.95],[48.85,-3.2],[48.62,-2.5],[48.65,-2],[48.62,-1.55],[48.85,-1.58],[49.3,-1.75],[49.7,-1.95],[49.65,-1.25],[49.4,-1.15],[49.35,-0.4],[49.45,0.1],[49.75,0.4],[49.92,1.08],[50.18,1.55],[50.72,1.6],[50.96,1.85]];
const CORSICA = [[43,9.4],[42.7,9.45],[42.2,9.55],[41.6,9.35],[41.38,9.2],[41.62,8.8],[41.95,8.6],[42.35,8.55],[42.65,8.95]];

const K = 50;
const COS = Math.cos((46.5 * Math.PI) / 180);
const proj = ([lat, lon]) => [Math.round((lon + 5.3) * COS * K * 10) / 10 + 10, Math.round((51.4 - lat) * K * 10) / 10 + 6];
const path = (pts) => `M${pts.map((p) => proj(p).join(',')).join('L')}Z`;

// Décalages d'étiquettes pour éviter les chevauchements.
const LABEL = { brest: [8, 4], ajaccio: [10, 4], strasbourg: [-6, 4, 'end'], nice: [-6, 18, 'end'], marseille: [-4, 20, 'end'], montpellier: [-8, 4, 'end'], biarritz: [8, 4], grenoble: [8, 4], lyon: [8, 4], clermont: [-8, 4, 'end'], dijon: [8, 4], tours: [8, 4], lille: [8, 4], toulouse: [8, 4], bordeaux: [8, 4], nantes: [8, 4], rennes: [8, -4], paris: [8, 4] };

export function franceMap(cities) {
  const pins = cities.map((c, i) => {
    const [x, y] = proj([c.lat, c.lon]);
    const d = c.days[0];
    const lvl = Math.max(0, ...d.risks.map((r) => r.level));
    const [dx, dy, anchor] = LABEL[c.id] || [8, 4];
    return `<g style="--i:${i}" class="pin${lvl >= 3 ? ' alert' : lvl === 2 ? ' warn' : ''}"><title>${c.name} : ${d.label}, ${d.min}° / ${d.max}°${d.risks.length ? ` — ${d.risks.map((r) => r.label).join(', ')}` : ''}</title>
      <circle cx="${x}" cy="${y}" r="4.5" stroke-width="1.5"/>
      <text x="${x + dx}" y="${y + dy}" text-anchor="${anchor || 'start'}"><tspan class="tv">${d.max}°</tspan> <tspan class="tn">${c.name}</tspan></text></g>`;
  }).join('');
  return `<svg class="wx-map" viewBox="0 0 560 540" role="img" aria-label="Carte des températures maximales prévues aujourd'hui en France">
    <path class="land" d="${path(MAINLAND)}"/><path class="land" d="${path(CORSICA)}"/>${pins}</svg>`;
}
