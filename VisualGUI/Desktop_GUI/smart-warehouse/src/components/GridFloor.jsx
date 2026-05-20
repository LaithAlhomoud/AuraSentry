import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import useWarehouseStore from "../store/warehouseStore";
import { extentCenterXZ, extentSizeXZ } from "../utils/twinMapCoords";

export default function GridFloor() {
  const glowRef = useRef();
  const rawExtent = useWarehouseStore((s) => s.twinMapExtent);

  const { cx, cz, planeSize, divisions, majorDivs } = useMemo(() => {
    const { width, depth } = extentSizeXZ(rawExtent);
    const c = extentCenterXZ(rawExtent);
    const base = Math.max(width, depth);
    const plane = Math.max(20, base * 1.15);
    const divs = Math.min(80, Math.max(20, Math.round(plane / 2)));
    const major = Math.max(6, Math.round(plane / 10));
    return { cx: c.x, cz: c.z, planeSize: plane, divisions: divs, majorDivs: major };
  }, [rawExtent]);

  const gridGeometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const vertices = [];
    const halfSize = planeSize / 2;
    const step = planeSize / divisions;

    for (let i = 0; i <= divisions; i++) {
      const pos = -halfSize + i * step;
      vertices.push(-halfSize, 0, pos, halfSize, 0, pos);
      vertices.push(pos, 0, -halfSize, pos, 0, halfSize);
    }

    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    return geometry;
  }, [planeSize, divisions]);

  useFrame((state) => {
    if (glowRef.current) {
      const pulse = Math.sin(state.clock.elapsedTime * 0.5) * 0.1 + 0.3;
      glowRef.current.opacity = pulse;
    }
  });

  return (
    <group position={[cx, 0, cz]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[planeSize, planeSize]} />
        <meshStandardMaterial
          color="#0a0a0f"
          metalness={0.8}
          roughness={0.4}
          envMapIntensity={0.5}
        />
      </mesh>

      <lineSegments geometry={gridGeometry} position={[0, 0, 0]}>
        <lineBasicMaterial color="#00FFFF" opacity={0.12} transparent linewidth={1} />
      </lineSegments>

      <gridHelper args={[planeSize, majorDivs, "#00FFFF", "#00FFFF"]} position={[0, 0.01, 0]}>
        <lineBasicMaterial ref={glowRef} color="#00FFFF" opacity={0.28} transparent />
      </gridHelper>

      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.8, 1.2, 32]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.45} transparent />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.8, 2, 32]} />
        <meshBasicMaterial color="#00FFFF" opacity={0.15} transparent />
      </mesh>
    </group>
  );
}
