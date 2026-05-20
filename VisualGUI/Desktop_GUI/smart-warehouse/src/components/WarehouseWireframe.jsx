import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import useWarehouseStore from "../store/warehouseStore";
import { extentCenterXZ, extentSizeXZ, mergedMapExtent } from "../utils/twinMapCoords";

export default function WarehouseWireframe() {
  const wireframeRef = useRef();
  const scanRef = useRef();
  const rawExtent = useWarehouseStore((s) => s.twinMapExtent);

  const { cx, cz, width, depth, height, pillarCount } = useMemo(() => {
    const e = mergedMapExtent(rawExtent);
    const s = extentSizeXZ(rawExtent);
    const c = extentCenterXZ(rawExtent);
    const w = Math.max(10, s.width);
    const d = Math.max(10, s.depth);
    const pillars = Math.min(8, Math.max(4, Math.round(w / 12)));
    return {
      cx: c.x,
      cz: c.z,
      width: w,
      depth: d,
      height: 12,
      pillarCount: pillars,
    };
  }, [rawExtent]);

  const pillars = useMemo(() => {
    const positions = [];
    const hw = width / 2 - Math.min(2, width * 0.04);
    const hd = depth / 2 - Math.min(2, depth * 0.04);
    const n = Math.max(2, pillarCount);
    for (let i = 0; i < n; i++) {
      const x = -hw + (i / (n - 1)) * (hw * 2);
      positions.push([x, 0, -hd]);
      positions.push([x, 0, hd]);
    }
    return positions;
  }, [width, depth, pillarCount]);

  useFrame((state) => {
    if (scanRef.current) {
      const t = (state.clock.elapsedTime * 0.3) % 1;
      scanRef.current.position.y = t * height;
      scanRef.current.material.opacity = 0.3 * Math.sin(t * Math.PI);
    }
  });

  const hw = width / 2;
  const hd = depth / 2;

  return (
    <group position={[cx, 0, cz]}>
      <group ref={wireframeRef}>
        <line>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              count={5}
              array={
                new Float32Array([-hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, -hw, 0, -hd])
              }
              itemSize={3}
            />
          </bufferGeometry>
          <lineBasicMaterial color="#00FFFF" opacity={0.4} transparent />
        </line>

        <line position={[0, height, 0]}>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              count={5}
              array={
                new Float32Array([-hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, -hw, 0, -hd])
              }
              itemSize={3}
            />
          </bufferGeometry>
          <lineBasicMaterial color="#00FFFF" opacity={0.6} transparent />
        </line>

        {[
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ].map(([x, z], i) => (
          <line key={`corner-${i}`}>
            <bufferGeometry>
              <bufferAttribute
                attach="attributes-position"
                count={2}
                array={new Float32Array([x, 0, z, x, height, z])}
                itemSize={3}
              />
            </bufferGeometry>
            <lineBasicMaterial color="#00FFFF" opacity={0.5} transparent />
          </line>
        ))}

        {pillars.map((pos, i) => (
          <group key={`pillar-${i}`} position={pos}>
            <line>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  count={2}
                  array={new Float32Array([0, 0, 0, 0, height, 0])}
                  itemSize={3}
                />
              </bufferGeometry>
              <lineBasicMaterial color="#00FFFF" opacity={0.25} transparent />
            </line>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
              <ringGeometry args={[0.3, 0.5, 8]} />
              <meshBasicMaterial color="#00FFFF" opacity={0.3} transparent />
            </mesh>
          </group>
        ))}

        {[-hd / 2, 0, hd / 2].map((z, i) => (
          <line key={`beam-${i}`} position={[0, height, z]}>
            <bufferGeometry>
              <bufferAttribute
                attach="attributes-position"
                count={2}
                array={new Float32Array([-hw, 0, 0, hw, 0, 0])}
                itemSize={3}
              />
            </bufferGeometry>
            <lineBasicMaterial color="#00FFFF" opacity={0.2} transparent />
          </line>
        ))}
      </group>

      <mesh position={[0, height / 2, -hd]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.03} transparent side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, height / 2, hd]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.03} transparent side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[-hw, height / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[depth, height]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.03} transparent side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[hw, height / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[depth, height]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.03} transparent side={THREE.DoubleSide} />
      </mesh>

      <mesh ref={scanRef} position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width - 1, depth - 1]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.1} transparent side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
