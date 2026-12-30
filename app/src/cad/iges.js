// IGES ve BREP: OpenCascade okuyucusunun verdigi yuzey aglarini tek ucgen listesine cevirir
export function okuAg(o, ad, veri) {
  const p = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.3 }, r = /\.(brep|brp)$/i.test(ad) ? o.ReadBrepFile(veri, p) : o.ReadIgesFile(veri, p);
  if (!r?.success || !r.meshes?.length) throw new Error('Dosyada okunabilir parça bulunamadı. CAD programından STEP olarak kaydedip deneyin.');
  const n = r.meshes.reduce((s, m) => s + m.index.array.length, 0); if (n > 6e6) throw new Error('Model çok karmaşık'); const out = new Float32Array(n * 3); let k = 0;
  for (const m of r.meshes) { const P = m.attributes.position.array; for (const i of m.index.array) { out[k++] = P[i * 3]; out[k++] = P[i * 3 + 1]; out[k++] = P[i * 3 + 2]; } } return out;
}
