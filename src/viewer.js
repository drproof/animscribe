// Browser-Vorschau: laedt genau die erzeugte GLB mit three.js (MIT, per CDN)
export function viewerHTML(models, title = models[0].name) {
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    data = JSON.stringify(models).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="claude:search" content="3D preview of animations made from short text. Pick an example, turn the view, play clips and read the text and the feedback of the tool next to it.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;600;800&family=JetBrains+Mono&display=swap">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#15111f);--ink:light-dark(#1b1530,#f1edff);--stage:light-dark(#cfc4f5,#3a2f66);--acc:light-dark(#c93f10,#ff8a5c);--soft:light-dark(#f1edfd,#231c36)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "Schibsted Grotesk",system-ui,sans-serif;overflow-x:clip}
main{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);min-height:100vh}
#stage{position:relative;background:var(--stage);height:100vh;position:sticky;top:0}
canvas{display:block;position:absolute;inset:0;width:100%;height:100%;touch-action:none}
#bar{position:absolute;left:0;right:0;bottom:0;padding:12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
aside{padding:28px 24px;display:flex;flex-direction:column;gap:12px}
h1{font-size:clamp(28px,3vw,38px);line-height:1.05;font-weight:800;margin:0 0 4px}h2{font-size:17px;font-weight:800;margin:12px 0 0}
button,select{font:inherit;font-weight:600;color:var(--ink);background:var(--bg);border:0;border-radius:8px;min-height:44px;padding:0 14px;cursor:pointer}
button[aria-pressed=true]{background:var(--ink);color:var(--bg)}aside button{background:var(--soft)}
:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:8px}#bar button,#bar select{padding:0 10px}input[type=range]{flex:1 1 90px;height:44px;accent-color:var(--acc)}
output{font-variant-numeric:tabular-nums;font-weight:600;min-width:62px}
pre{margin:0;background:var(--soft);padding:14px;border-radius:8px;font:13px/1.55 "JetBrains Mono",ui-monospace,monospace;overflow-x:auto;max-height:46vh}
p{margin:0;max-width:62ch}#msg{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;font-weight:600}
@media(max-width:820px){main{grid-template-columns:minmax(0,1fr)}#stage{height:62vh;position:relative}}
</style></head><body><main>
<section id="stage" aria-label="3D view"><div id="msg">Loading preview …</div><div id="bar"><button id="play">Pause</button><input id="time" type="range" min="0" max="1" step="0.001" value="0" aria-label="Time"><output id="clock">0.00 s</output><select id="rate" aria-label="Speed"><option value="1">1×</option><option value="0.5">0.5×</option><option value="0.25">0.25×</option></select><button data-v="q">3/4</button><button data-v="s">Side</button><button data-v="f">Front</button><button id="bones" aria-pressed="false">Skeleton</button></div></section>
<aside><h1>${esc(title)}</h1><div class="row" id="models"></div><p id="note"></p><div class="row" id="clips"></div><h2>What the agent writes</h2><pre id="src" tabindex="0"></pre><h2>What the tool answers</h2><pre id="rep" tabindex="0"></pre></aside></main>
<script id="data" type="application/json">${data}</script>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/"}}</script>
<script type="module">
const $ = i => document.getElementById(i), models = JSON.parse($('data').textContent);
window.addEventListener('unhandledrejection', () => { $('msg').hidden = false; $('msg').style.display = 'grid'; $('msg').textContent = 'The 3D library could not be loaded. The preview needs an internet connection.'; });
const THREE = await import('three'), { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'), { OrbitControls } = await import('three/addons/controls/OrbitControls.js'), { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
const el = $('stage'), R = new THREE.WebGLRenderer({ antialias: true, alpha: true }); el.prepend(R.domElement); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, .01, 100), ctl = new OrbitControls(cam, R.domElement), pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .55;
const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .01; scene.add(sun, sun.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .28 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; const grid = new THREE.GridHelper(40, 80, 0x4b3a99, 0x4b3a99); grid.material.transparent = true; grid.material.opacity = .45; scene.add(floor, grid);
let root, mixer, act, clips = [], helper, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, box, travelled = 0, bones = false, turn = 0, hip, follow = false, went = new THREE.Vector3(); $('play').textContent = playing ? 'Pause' : 'Play';
const tick = new THREE.Clock(), fmt = t => t.toFixed(2) + ' s';
let last = 'q'; const where = () => { const p = hip.getWorldPosition(new THREE.Vector3()); p.y = 0; return p; }; // Kamera laeuft mit, wenn die Figur in einer Szene weiter kommt als sie gross ist
function frame(c) { const at = t => { act.time = t; mixer.update(0); root.updateMatrixWorld(true); }, tall = (at(0), new THREE.Box3().setFromObject(root, true)).getSize(new THREE.Vector3()).length(), p0 = hip && where(), far = hip ? Math.max(...[...Array(13)].map((_, k) => (at(c.duration * k / 12.001), where().distanceTo(p0)))) : 0; follow = far > 1.6 * tall; went.set(0, 0, 0); box = new THREE.Box3(); for (let k = 0; k <= 8; k++) { at(c.duration * k / 8.001); const b = new THREE.Box3().setFromObject(root, true); if (follow && k) box.max.y = Math.max(box.max.y, b.max.y); else box.union(b); } at(0); }
function track() { if (!follow) return; root.updateMatrixWorld(true); const d = where().sub(start0).sub(went); went.add(d); for (const p of [cam.position, ctl.target, sun.position, sun.target.position]) p.add(d); }
function view(v) { last = v; const c = box.getCenter(new THREE.Vector3()), r = box.getBoundingSphere(new THREE.Sphere()).radius, d = { q: [.62, .32, .78], s: [1, .08, 0], f: [0, .08, 1] }[v], k = Math.min(1, cam.aspect); cam.position.copy(c).addScaledVector(new THREE.Vector3(...d).normalize(), r * 4.4 / k); c.y -= r * .2; ctl.target.copy(c); ctl.update(); }
const start0 = new THREE.Vector3(), track0 = () => { for (const p of [sun.position, sun.target.position]) p.sub(went); went.set(0, 0, 0); };
function clip(i) { mixer.stopAllAction(); act = mixer.clipAction(clips[i]); act.play(); travelled = 0; track0(); frame(clips[i]); if (hip) { root.updateMatrixWorld(true); start0.copy(where()); } view(last); [...$('clips').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); }
async function show(i) {
  const syncTime = models[i].sync && act ? act.time : 0;
  const m = models[i], mine = ++turn, data = m.url ? await (await fetch(m.url)).arrayBuffer() : Uint8Array.from(atob(m.glb), c => c.charCodeAt(0)).buffer, g = await new GLTFLoader().parseAsync(data, ''); if (mine !== turn) return; /* inzwischen anderes Beispiel gewaehlt */ if (root) scene.remove(root); if (helper) scene.remove(helper);
  root = g.scene; scene.add(root); root.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } }); went.set(0, 0, 0); hip = null; root.traverse(o => { if (!hip && /(^|:|mixamorig)hips$/i.test(o.name)) hip = o; }); clips = g.animations; mixer = new THREE.AnimationMixer(root); helper = new THREE.SkeletonHelper(root); helper.material.depthTest = false; helper.visible = bones; scene.add(helper);
  box = new THREE.Box3(); if (clips[0]) { const a = mixer.clipAction(clips[0]); a.play(); for (let k = 0; k < 8; k++) { mixer.setTime(clips[0].duration * k / 8); root.updateMatrixWorld(true); box.union(new THREE.Box3().setFromObject(root, true)); } } else box.setFromObject(root, true);
  const r = box.getBoundingSphere(new THREE.Sphere()).radius, c = box.getCenter(new THREE.Vector3()), y = Math.min(0, box.min.y); floor.position.y = y; grid.position.y = y + .0005; grid.scale.setScalar(r < .4 ? .2 : 1); sun.position.copy(c).add(new THREE.Vector3(r * 1.5, r * 4, r * 2)); sun.target.position.copy(c); Object.assign(sun.shadow.camera, { left: -r * 2, right: r * 2, top: r * 2, bottom: -r * 2, near: .01, far: r * 10 }); sun.shadow.camera.updateProjectionMatrix();
  $('src').textContent = m.src.trim(); $('rep').textContent = m.report; $('note').textContent = m.note ?? ''; $('clips').replaceChildren(...(clips.length > 1 ? clips.map((k, j) => { const b = document.createElement('button'); b.textContent = k.name; b.onclick = () => clip(j); return b; }) : [])); [...$('models').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); if (!m.sync) last = 'q'; size(); if (clips[0]) clip(Math.max(0, clips.findIndex(c => c.name === m.start))); else view('q'); if (syncTime && clips[0]) { act.time = syncTime % act.getClip().duration; mixer.update(0); track(); }
}
function size() { const w = el.clientWidth, h = el.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
const ro = new ResizeObserver(size); ro.observe(el);
if (models.length > 1) $('models').append(...models.map((m, i) => { const b = document.createElement('button'); b.textContent = m.name; b.onclick = () => show(i); return b; }));
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; }; $('time').oninput = e => { if (!act) return; playing = false; $('play').textContent = 'Play'; act.time = e.target.value * act.getClip().duration; mixer.update(0); };
$('bones').onclick = () => { bones = !bones; helper.visible = bones; $('bones').setAttribute('aria-pressed', bones); }; document.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => view(b.dataset.v); });
await show(0); $('msg').style.display = 'none';
R.setAnimationLoop(() => { const dt = Math.min(tick.getDelta(), .1) * $('rate').value; if (act) { if (playing) { mixer.update(dt); travelled += dt * (act.getClip().userData?.speed ?? 0); } const d = act.getClip().duration; if (playing) $('time').value = act.time / d; $('clock').textContent = fmt(act.time); } grid.position.z = -(travelled % .5) + (follow ? Math.round(went.z / .5) * .5 : 0); grid.position.x = follow ? Math.round(went.x / .5) * .5 : 0; track(); ctl.update(); R.render(scene, cam); });
window.__view = { ready: true, step: t => { playing = false; act.time = t; mixer.update(0); track(); ctl.update(); R.render(scene, cam); }, show, view };
</script></body></html>`;
}
