import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface HelixGroupProps {
  turns?: number;
  pointsPerTurn?: number;
  radius?: number;
  pitch?: number;
}

function HelixGroup({
  turns = 6,
  pointsPerTurn = 28,
  radius = 1.6,
  pitch = 0.55,
}: HelixGroupProps) {
  const groupRef = useRef<THREE.Group>(null);

  const { strandA, strandB, rungs } = useMemo(() => {
    const total = turns * pointsPerTurn;
    const a: THREE.Vector3[] = [];
    const b: THREE.Vector3[] = [];
    const r: Array<[THREE.Vector3, THREE.Vector3]> = [];
    const halfHeight = (turns * pitch * Math.PI * 2) / (Math.PI * 2) * 0.5;
    for (let i = 0; i <= total; i++) {
      const t = (i / pointsPerTurn) * Math.PI * 2;
      const y = (i / total) * (turns * pitch * 2 * Math.PI) - halfHeight * 2;
      const ax = Math.cos(t) * radius;
      const az = Math.sin(t) * radius;
      const bx = Math.cos(t + Math.PI) * radius;
      const bz = Math.sin(t + Math.PI) * radius;
      a.push(new THREE.Vector3(ax, y, az));
      b.push(new THREE.Vector3(bx, y, bz));
      if (i % 3 === 0) {
        r.push([new THREE.Vector3(ax, y, az), new THREE.Vector3(bx, y, bz)]);
      }
    }
    return { strandA: a, strandB: b, rungs: r };
  }, [turns, pointsPerTurn, radius, pitch]);

  const strandAGeom = useMemo(() => new THREE.BufferGeometry().setFromPoints(strandA), [strandA]);
  const strandBGeom = useMemo(() => new THREE.BufferGeometry().setFromPoints(strandB), [strandB]);

  useFrame((_state, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.35;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.18, 0, 0]}>
      <primitive object={new THREE.Line(strandAGeom, new THREE.LineBasicMaterial({ color: '#00D4AA', transparent: true, opacity: 0.85 }))} />
      <primitive object={new THREE.Line(strandBGeom, new THREE.LineBasicMaterial({ color: '#FFD700', transparent: true, opacity: 0.75 }))} />
      {strandA.map((p, i) =>
        i % 2 === 0 ? (
          <mesh key={`a-${i}`} position={p}>
            <sphereGeometry args={[0.05, 12, 12]} />
            <meshBasicMaterial color="#00D4AA" />
          </mesh>
        ) : null,
      )}
      {strandB.map((p, i) =>
        i % 2 === 0 ? (
          <mesh key={`b-${i}`} position={p}>
            <sphereGeometry args={[0.05, 12, 12]} />
            <meshBasicMaterial color="#FFD700" />
          </mesh>
        ) : null,
      )}
      {rungs.map(([p1, p2], i) => {
        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        const dir = new THREE.Vector3().subVectors(p2, p1);
        const length = dir.length();
        const quaternion = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          dir.clone().normalize(),
        );
        return (
          <mesh key={`r-${i}`} position={mid} quaternion={quaternion}>
            <cylinderGeometry args={[0.015, 0.015, length, 6]} />
            <meshBasicMaterial color="#1E3A5F" transparent opacity={0.6} />
          </mesh>
        );
      })}
    </group>
  );
}

export function DNAHelix3D() {
  return (
    <Canvas
      camera={{ position: [0, 0, 7], fov: 45 }}
      gl={{ antialias: true, alpha: true }}
      style={{ width: '100%', height: '100%', background: 'transparent' }}
    >
      <ambientLight intensity={0.6} />
      <pointLight position={[5, 5, 5]} intensity={0.8} color="#00D4AA" />
      <pointLight position={[-5, -5, 5]} intensity={0.6} color="#FFD700" />
      <HelixGroup />
    </Canvas>
  );
}
