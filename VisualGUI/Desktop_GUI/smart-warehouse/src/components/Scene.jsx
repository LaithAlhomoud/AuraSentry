import { useEffect, useMemo, useRef } from 'react'
import { OrbitControls } from '@react-three/drei'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import GridFloor from './GridFloor'
import WarehouseWireframe from './WarehouseWireframe'
import TwinFloorZones from './TwinFloorZones'
import Forklift from './assets/Forklift'
import Pallet from './assets/Pallet'
import Personnel from './assets/Personnel'
import useWarehouseStore from '../store/warehouseStore'
import { extentCenterXZ, extentSizeXZ } from '../utils/twinMapCoords'

export default function Scene() {
    const controlsRef = useRef()
    const detectedObjects = useWarehouseStore((state) => state.detectedObjects)
    const selectedObject = useWarehouseStore((state) => state.selectedObject)
    const rawExtent = useWarehouseStore((state) => state.twinMapExtent)

    const orbitTarget = useMemo(() => {
        const c = extentCenterXZ(rawExtent)
        return [c.x, 0, c.z]
    }, [rawExtent])

    const shadowSpan = useMemo(() => {
        const { width, depth } = extentSizeXZ(rawExtent)
        return Math.max(width, depth) * 0.55 + 10
    }, [rawExtent])

    const lightOffset = useMemo(() => {
        const c = extentCenterXZ(rawExtent)
        return { x: c.x, z: c.z }
    }, [rawExtent])

    useEffect(() => {
        const controls = controlsRef.current
        if (!controls) return

        if (selectedObject) {
            const selected = detectedObjects.find((obj) => obj.id === selectedObject)
            if (selected) {
                controls.target.set(selected.x, selected.y || 0.8, selected.z)
                controls.object.position.set(
                    selected.x + 8,
                    (selected.y || 0) + 6,
                    selected.z + 8
                )
                controls.update()
                return
            }
        }

        const c = extentCenterXZ(rawExtent)
        controls.target.set(c.x, 0, c.z)
        controls.update()
    }, [selectedObject, detectedObjects, rawExtent])

    return (
        <>
            {/* Controls */}
            <OrbitControls
                ref={controlsRef}
                enablePan={true}
                enableZoom={true}
                enableRotate={true}
                minPolarAngle={Math.PI / 6}     // 30 degrees from top
                maxPolarAngle={Math.PI / 2.2}   // Restrict to ~82 degrees (command center view)
                minDistance={15}
                maxDistance={60}
                target={orbitTarget}
                dampingFactor={0.05}
                enableDamping={true}
            />

            {/* Lighting */}
            <ambientLight intensity={0.15} color="#4466aa" />
            <directionalLight
                position={[lightOffset.x + 20, 30, lightOffset.z + 10]}
                intensity={0.5}
                color="#88aaff"
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-camera-far={100}
                shadow-camera-left={-shadowSpan}
                shadow-camera-right={shadowSpan}
                shadow-camera-top={shadowSpan}
                shadow-camera-bottom={-shadowSpan}
            />

            {/* Accent lights for cyber effect */}
            <pointLight position={[lightOffset.x - 15, 10, lightOffset.z - 15]} intensity={0.5} color="#00FFFF" distance={80} />
            <pointLight position={[lightOffset.x + 15, 10, lightOffset.z + 15]} intensity={0.3} color="#FFB000" distance={80} />

            <GridFloor />
            <TwinFloorZones />
            <WarehouseWireframe />

            {/* Render detected objects */}
            {detectedObjects.map((obj) => {
                switch (obj.type) {
                    case 'Forklift':
                        return <Forklift key={obj.id} data={obj} />
                    case 'Pallet':
                        return <Pallet key={obj.id} data={obj} />
                    case 'Personnel':
                        return <Personnel key={obj.id} data={obj} />
                    default:
                        return null
                }
            })}

            {/* Post-processing effects */}
            <EffectComposer>
                <Bloom
                    intensity={0.8}
                    luminanceThreshold={0.6}
                    luminanceSmoothing={0.9}
                    mipmapBlur
                />
                <Vignette
                    offset={0.3}
                    darkness={0.7}
                />
            </EffectComposer>
        </>
    )
}
