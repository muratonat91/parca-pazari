// Acinimi lazer programinin actigi DXF olarak yazar: KESIM ve BUKUM katmanlari, birim mm
const n = (v) => String(Math.round(v * 1e4) / 1e4);
export function acinimDxf({ hat, bukum }) {
  const o = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '2', '0', 'LAYER', '2', 'KESIM', '70', '0', '62', '7', '6', 'CONTINUOUS', '0', 'LAYER', '2', 'BUKUM', '70', '0', '62', '1', '6', 'CONTINUOUS', '0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const h of hat) { o.push('0', 'POLYLINE', '8', 'KESIM', '66', '1', '70', '1', '10', '0', '20', '0', '30', '0'); for (let i = 0; i < h.length; i += 2) o.push('0', 'VERTEX', '8', 'KESIM', '10', n(h[i]), '20', n(h[i + 1]), '30', '0'); o.push('0', 'SEQEND', '8', 'KESIM'); }
  for (const [p, q] of bukum || []) o.push('0', 'LINE', '8', 'BUKUM', '10', n(p[0]), '20', n(p[1]), '30', '0', '11', n(q[0]), '21', n(q[1]), '31', '0'); return [...o, '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');
}
