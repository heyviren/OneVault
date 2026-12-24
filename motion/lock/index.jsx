import {registerRoot, Composition, useCurrentFrame, useVideoConfig, interpolate, Easing} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import {useLayoutEffect, useMemo} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';

// The OneVault logo as a solid object. Sizes are those of the flat logo: circles of 34, 21 and 13.
const Studio = () => { const {gl, scene} = useThree(); useLayoutEffect(() => { const p = new THREE.PMREMGenerator(gl); scene.environment = p.fromScene(new RoomEnvironment(), 0.05, 0.1, 100, {size: 512}).texture; }, [gl, scene]); return null; };
const round = {curveSegments: 96, bevelEnabled: true, bevelSegments: 10};
const Lock = () => {
  const frame = useCurrentFrame(); const {durationInFrames: n} = useVideoConfig(); const t = frame / n;
  const {body, bow, vee} = useMemo(() => {
    // A smooth pebble: nearly flat in the middle, rounded at the rim.
    const N = 90; const edge = Array.from({length: N + 1}, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / N; const c = Math.cos(a), z = Math.sin(a); return new THREE.Vector2(34 * Math.pow(Math.max(c, 0), 0.55), 11.5 * Math.sign(z) * Math.pow(Math.abs(z), 0.9)); });
    const body = new THREE.LatheGeometry(edge, 160); body.rotateX(Math.PI / 2);
    class Bow extends THREE.Curve { getPoint(u, o = new THREE.Vector3()) { const leg = 26, arc = Math.PI * 17, s = u * (2 * leg + arc); if (s < leg) return o.set(-17, s, 0); if (s > leg + arc) return o.set(17, 2 * leg + arc - s, 0); const a = Math.PI - (s - leg) / 17; return o.set(17 * Math.cos(a), leg + 17 * Math.sin(a), 0); } }
    const bow = new THREE.TubeGeometry(new Bow(), 120, 4.6, 24);
    const v = new THREE.Shape(); v.moveTo(-15.5, 11.5); v.lineTo(-7.5, 11.5); v.lineTo(0, -3.5); v.lineTo(7.5, 11.5); v.lineTo(15.5, 11.5); v.lineTo(3.6, -13.5); v.lineTo(-3.6, -13.5); v.closePath();
    const vee = new THREE.ExtrudeGeometry(v, {...round, depth: 2, bevelThickness: 0.9, bevelSize: 1.5});
    return {body, bow, vee};
  }, []);
  // Unlock with a hop, then one full turn that settles facing forward.
  const turn = interpolate(t, [0.3, 0.88], [0, Math.PI * 2], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.6, 0, 0.15, 1)});
  const open = interpolate(t, [0.05, 0.16, 0.78, 0.9], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.3, 1.5, 0.6, 1)});
  const wave = Math.sin(t * Math.PI * 2);
  const gold = <meshStandardMaterial color="#f2ac45" metalness={1} roughness={0.3} envMapIntensity={1.25} />;
  const dark = <meshStandardMaterial color="#17130c" metalness={0.55} roughness={0.35} />;
  return (
    <group scale={0.86} position={[0, -14 + wave * 1.6, 0]} rotation={[0.1 + wave * 0.05, turn + Math.sin(t * Math.PI * 4) * 0.12, wave * 0.03]}>
      <mesh geometry={body}>{gold}</mesh>
      <mesh geometry={vee} position={[0, 0.5, 9.4]}>{dark}</mesh>
      <mesh geometry={vee} position={[0, 0.5, -9.4]} rotation={[0, Math.PI, 0]}>{dark}</mesh>
      <group position={[17, 16 + open * 9, 0]} rotation={[0, open * 0.5, 0]}><mesh geometry={bow} position={[-17, 0, 0]}><meshStandardMaterial color="#ffd893" metalness={1} roughness={0.26} envMapIntensity={1.35} /></mesh></group>
    </group>
  );
};
const Scene = () => { const {width, height} = useVideoConfig(); return (
  <ThreeCanvas width={width} height={height} camera={{fov: 28, position: [0, 6, 232]}} gl={{alpha: true, antialias: true}}>
    <Studio /><directionalLight position={[60, 90, 120]} intensity={2.4} color="#fff2d8" /><pointLight position={[-90, -20, 60]} intensity={9000} color="#8a90ff" /><Lock />
  </ThreeCanvas>); };
registerRoot(() => <Composition id="Lock" component={Scene} width={440} height={440} fps={24} durationInFrames={96} />);
