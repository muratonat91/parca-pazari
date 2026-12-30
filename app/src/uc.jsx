// 3B gorunum (three.js yalnizca gerektiginde yuklenir)
import { useEffect, useRef, useState } from 'react';
import { BufferAttribute, BufferGeometry, CanvasTexture, EdgesGeometry, LineBasicMaterial, LineSegments, Mesh, MeshMatcapMaterial, OrthographicCamera, SRGBColorSpace, Scene, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
/** Metal gorunumu: yuzey yonune gore renk veren hazir doku. Isik hesabi gerektirmez, ekran karti olmayan bilgisayarda da hizlidir. */
function metal() {
  const c = document.createElement('canvas'), n = 256, x = c.getContext('2d'); c.width = c.height = n; const l = x.createLinearGradient(n * 0.2, 0, n * 0.75, n); for (const [a, b] of [[0, '#f4f6f6'], [0.3, '#ccd2d4'], [0.52, '#a3abae'], [0.72, '#798286'], [0.88, '#8b9498'], [1, '#666f73']]) l.addColorStop(a, b); x.fillStyle = l; x.fillRect(0, 0, n, n);
  for (const [a, b, r, g] of [[0.36, 0.24, 0.3, 'rgba(255,255,255,.75)'], [0.86, 0.62, 0.24, 'rgba(226,234,236,.5)']]) { const g0 = x.createRadialGradient(a * n, b * n, 0, a * n, b * n, r * n); g0.addColorStop(0, g); g0.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g0; x.fillRect(0, 0, n, n); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
export default function Uc({ mesh, resim, kenar = '#30373b', etiket = 'Parçanın 3B görünümü' }) {
  const kutu = useRef(), sifirla = useRef(() => {}), [acik, setAcik] = useState(() => !matchMedia('(pointer: coarse)').matches), [yok, setYok] = useState(false), ctl = useRef();
  useEffect(() => {
    const el = kutu.current; let r; try { r = new WebGLRenderer({ antialias: true, alpha: true }); } catch { setYok(true); return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); el.append(r.domElement); Object.assign(r.domElement.style, { width: '100%', height: '100%', display: 'block' }); r.domElement.setAttribute('role', 'img'); r.domElement.setAttribute('aria-label', etiket);
    const s = new Scene(), doku = metal(), ham = new BufferGeometry(); ham.setAttribute('position', new BufferAttribute(mesh.positions, 3)); ham.setIndex(new BufferAttribute(mesh.indices, 1)); ham.computeBoundingSphere(); const { center: c, radius: R } = ham.boundingSphere;
    const g = toCreasedNormals(ham, 0.5), m = new MeshMatcapMaterial({ matcap: doku, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), e = new EdgesGeometry(ham, 28), lm = new LineBasicMaterial({ color: kenar, transparent: true, opacity: 0.55 });
    s.add(new Mesh(g, m), new LineSegments(e, lm));
    const cam = new OrthographicCamera(-1, 1, 1, -1, -R * 20, R * 40); cam.up.set(0, 0, 1);
    const o = new OrbitControls(cam, r.domElement); o.enableDamping = false; o.enabled = !matchMedia('(pointer: coarse)').matches; ctl.current = o; if (!o.enabled) r.domElement.style.touchAction = 'pan-y'; let bekler = 0;
    const cizim = () => { bekler = 0; r.render(s, cam); }, iste = () => { bekler ||= requestAnimationFrame(cizim); }, bas = () => { o.target.copy(c); cam.position.set(c.x + R * 1.6, c.y - R * 2.2, c.z + R * 1.7); cam.zoom = 1; cam.updateProjectionMatrix(); o.update(); iste(); };
    const boy = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h, false); const k = (R * 1.08) / Math.min(1, w / h); cam.left = (-k * w) / h; cam.right = (k * w) / h; cam.top = k; cam.bottom = -k; cam.updateProjectionMatrix(); iste(); };
    o.addEventListener('change', iste); sifirla.current = bas; const ro = new ResizeObserver(boy); ro.observe(el); boy(); bas();
    return () => { ro.disconnect(); o.dispose(); cancelAnimationFrame(bekler); for (const x of [ham, g, e, m, lm, doku]) x.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); };
  }, [mesh, kenar, etiket]);
  const ac = () => { setAcik(true); if (ctl.current) { ctl.current.enabled = true; ctl.current.domElement.style.touchAction = 'none'; } };
  if (yok) return resim ? <img src={resim} alt={etiket} className="size-full object-contain" /> : <p className="p-6 text-ikincil">Tarayıcınız 3B görünümü açamıyor.</p>;
  return <div className="relative size-full"><div ref={kutu} className="absolute inset-0" />{!acik ? <button type="button" onClick={ac} className="btnk absolute bottom-3 left-3 text-murekkep">Döndür</button> : <button type="button" onClick={() => sifirla.current()} className="btnk absolute bottom-3 left-3 text-murekkep">Sıfırla</button>}</div>;
}
