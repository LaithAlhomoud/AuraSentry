import { useMemo } from "react";
import { Line, Text } from "@react-three/drei";
import * as THREE from "three";
import useWarehouseStore from "../store/warehouseStore";
import { extentCenterXZ, extentSizeXZ, mergedMapExtent } from "../utils/twinMapCoords";

function boundsRectPoints(b, y) {
  const x1 = Number(b.x_min);
  const x2 = Number(b.x_max);
  const z1 = Number(b.z_min);
  const z2 = Number(b.z_max);
  if (![x1, x2, z1, z2].every(Number.isFinite) || x2 <= x1 || z2 <= z1) return null;
  const yy = y;
  return [
    [x1, yy, z1],
    [x2, yy, z1],
    [x2, yy, z2],
    [x1, yy, z2],
    [x1, yy, z1],
  ];
}

/** Semi-transparent floor quads + outlines + labels for each Django twin floor area (matches 2D map rectangles). */
export default function TwinFloorZones() {
  const areas = useWarehouseStore((s) => s.twinFloorAreas || []);
  const rawExtent = useWarehouseStore((s) => s.twinMapExtent);

  const extentOutline = useMemo(() => {
    const e = mergedMapExtent(rawExtent);
    return boundsRectPoints(e, 0.04);
  }, [rawExtent]);

  const validAreas = useMemo(
    () =>
      areas.filter((a) => {
        const b = a?.twin_bounds;
        return b && boundsRectPoints(b, 0);
      }),
    [areas]
  );

  const { cx, cz, w, d } = useMemo(() => {
    const c = extentCenterXZ(rawExtent);
    const s = extentSizeXZ(rawExtent);
    return { cx: c.x, cz: c.z, w: s.width, d: s.depth };
  }, [rawExtent]);

  return (
    <group name="twin-floor-zones">
      {extentOutline && (
        <Line
          points={extentOutline}
          color="#00ffff"
          lineWidth={1}
          opacity={0.22}
          transparent
          depthWrite={false}
        />
      )}

      <Text
        position={[cx, 0.35, cz - d * 0.48]}
        fontSize={Math.min(1.2, Math.max(0.45, Math.min(w, d) * 0.04))}
        color="#5a7a88"
        anchorX="center"
        anchorY="middle"
        fillOpacity={0.85}
      >
        Warehouse floor (twin map)
      </Text>

      {validAreas.map((area) => {
        const b = area.twin_bounds;
        const pts = boundsRectPoints(b, 0.055);
        if (!pts) return null;
        const acx = (Number(b.x_min) + Number(b.x_max)) / 2;
        const acz = (Number(b.z_min) + Number(b.z_max)) / 2;
        const bw = Number(b.x_max) - Number(b.x_min);
        const bd = Number(b.z_max) - Number(b.z_min);
        const labelSize = Math.min(1.1, Math.max(0.42, Math.min(bw, bd) * 0.12));

        return (
          <group key={area.id}>
            <mesh position={[acx, 0.025, acz]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[bw, bd]} />
              <meshBasicMaterial
                color="#00ffc8"
                opacity={0.07}
                transparent
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
            <Line
              points={pts}
              color="#40ffd0"
              lineWidth={1.5}
              opacity={0.55}
              transparent
              depthWrite={false}
            />
            <Text
              position={[acx, 0.28, acz]}
              fontSize={labelSize}
              color="#b8fff0"
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.02}
              outlineColor="#000000"
            >
              {String(area.name || "Area")}
            </Text>
          </group>
        );
      })}
    </group>
  );
}
