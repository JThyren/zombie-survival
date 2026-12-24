import { LinearSRGBColorSpace, PCFShadowMap, PerspectiveCamera, WebGLRenderer } from 'three';
import { Pilot } from '../../motion/pilot';
import { Rig } from '../../motion/rig';
import { Runner, STEP } from '../../motion/runner';
import { Body } from '../body';
import { Lens } from './lens';
import { twoRoofs } from '../../motion/rooftops';
import { Rooftops } from './rooftops';
import { surfacesReady } from './surfaces';

/**
 * Development page (npm run dev, then /rooftop.html): one still picture of the
 * runner between two rooftops, to judge the look before the course is rebuilt.
 *
 *   t     seconds into the run        az, d, cy   camera angle, distance, height
 *   fov   lens                        lx, ly, lz  what it looks at, from the feet
 */
const query = new URLSearchParams(location.search);
const num = (key: string, or: number): number => Number(query.get(key) ?? or);
const width = num('w', innerWidth);
const height = num('h', innerHeight);

await document.fonts.load("700 100px 'Chakra Petch'");
const gl = new WebGLRenderer({ canvas: document.querySelector<HTMLCanvasElement>('#view')!, antialias: false, preserveDrawingBuffer: true });
gl.setSize(width, height);
gl.shadowMap.enabled = true;
gl.shadowMap.type = PCFShadowMap;
// The lens does its own developing, so nothing else may touch the colours.
gl.outputColorSpace = LinearSRGBColorSpace;

const runner = new Runner(twoRoofs());
const rig = new Rig(runner);
const pilot = new Pilot(runner, [
  { x: 0, z: -0.5, do: 'jump' },
  { x: 0.6, z: 14 },
  { x: 0.6, z: 30 },
]);
const night = new Rooftops(gl);
const body = new Body(rig);
night.scene.add(body.mesh);
await Promise.all([body.ready, surfacesReady()]);

for (let t = 0; t < num('t', 2.55); t += STEP) {
  runner.step(pilot.steer());
  rig.update();
  runner.events.length = 0;
}
rig.solve(runner.x, runner.y, runner.z);
body.update();

const camera = new PerspectiveCamera(num('fov', 66), width / height, 0.1, 1500);
const turn = (num('az', 180) * Math.PI) / 180;
camera.position.set(runner.x + Math.sin(turn) * num('d', 4.6), runner.y + num('cy', 2.1), runner.z + Math.cos(turn) * num('d', 4.6));
camera.lookAt(runner.x + num('lx', -0.5), runner.y + num('ly', 0.95), runner.z + num('lz', 3));

const lens = new Lens(gl);
lens.setSize(width, height);
night.update(22);
lens.render(night.scene, camera, 0, 22);
document.title = 'done';
