import { useRef, useMemo, useEffect } from 'react'
import useWarehouseStore from '../../store/warehouseStore'
import { useFrame } from '@react-three/fiber'
import { Html, Trail } from '@react-three/drei'
import * as THREE from 'three'

export default function Forklift({ data }) {
    const groupRef = useRef()
    const lightRef = useRef()
    const pulseRef = useRef()
    const { id, x, y, z, status, metadata, trail = [] } = data
    const targetPosRef = useRef(new THREE.Vector3(x, y, z))
    const smoothPosRef = useRef(new THREE.Vector3(x, y, z))
    const lastPosRef = useRef(new THREE.Vector3(x, y, z))
    const selectedObject = useWarehouseStore((state) => state.selectedObject)
    const isSelected = selectedObject === id



    useEffect(() => {
        targetPosRef.current.set(x, y, z)
    }, [x, y, z])

    // Status colors
    const colors = {
        Safe: '#FFB000',      // Amber
        Warning: '#FFFF00',   // Yellow
        Violation: '#FF0040'  // Red
    }

    const color = colors[status] || colors.Safe
    const isViolation = status === 'Violation'

    // Animation for pulse effect
    useFrame((state, delta) => {
        const t = Math.min(1, delta * 4.5)

        // Smooth movement
        smoothPosRef.current.lerp(targetPosRef.current, t)

        if (groupRef.current) {
            groupRef.current.position.copy(smoothPosRef.current)

            // Auto face movement direction
            const moveDir = new THREE.Vector3().subVectors(
                smoothPosRef.current,
                lastPosRef.current
            )

            if (moveDir.lengthSq() > 0.0001) {
                const yaw = Math.atan2(moveDir.x, moveDir.z)
                groupRef.current.rotation.y = yaw
            }

            lastPosRef.current.copy(smoothPosRef.current)
        }

        // Violation pulse
        if (pulseRef.current && isViolation) {
            const pulse = Math.sin(state.clock.elapsedTime * 8) * 0.5 + 0.5
            pulseRef.current.intensity = 2 + pulse * 3
            pulseRef.current.distance = 8 + pulse * 4
        }

        if (lightRef.current) {
            lightRef.current.intensity = isViolation
                ? 1.5 + Math.sin(state.clock.elapsedTime * 8) * 0.5
                : isSelected ? 1.4 : 0.8
        }
    })

    // Trail points for ghost effect
    const trailPoints = useMemo(() => {
        if (!trail || trail.length < 2) return null
        return trail.map(p => new THREE.Vector3(p.x, 0.5, p.z))
    }, [trail])

    return (
        <group ref={groupRef}>
            {/* Main forklift body - stylized low-poly */}
            <Trail
                width={1.5}
                length={8}
                color={color}
                attenuation={(t) => t * t}
                decay={1}
            >
                <group>
                    {/* Body */}
                    <mesh position={[0, 0.6, 0]} castShadow>
                        <boxGeometry args={[1.2, 1, 2]} />
                        <meshStandardMaterial
                            color="#1a1a2e"
                            metalness={0.9}
                            roughness={0.3}
                            emissive={color}
                            emissiveIntensity={0.1}
                        />
                    </mesh>

                    {/* Cabin */}
                    <mesh position={[0, 1.3, -0.3]} castShadow>
                        <boxGeometry args={[1, 0.8, 1]} />
                        <meshStandardMaterial
                            color="#0d0d15"
                            metalness={0.8}
                            roughness={0.2}
                            transparent
                            opacity={0.9}
                        />
                    </mesh>

                    {/* Mast */}
                    <mesh position={[0, 1.2, 1]} castShadow>
                        <boxGeometry args={[0.15, 2, 0.15]} />
                        <meshStandardMaterial
                            color="#2a2a3a"
                            metalness={0.9}
                            roughness={0.2}
                            emissive={color}
                            emissiveIntensity={0.2}
                        />
                    </mesh>
                    <mesh position={[0.4, 1.2, 1]} castShadow>
                        <boxGeometry args={[0.15, 2, 0.15]} />
                        <meshStandardMaterial
                            color="#2a2a3a"
                            metalness={0.9}
                            roughness={0.2}
                            emissive={color}
                            emissiveIntensity={0.2}
                        />
                    </mesh>
                    <mesh position={[-0.4, 1.2, 1]} castShadow>
                        <boxGeometry args={[0.15, 2, 0.15]} />
                        <meshStandardMaterial
                            color="#2a2a3a"
                            metalness={0.9}
                            roughness={0.2}
                            emissive={color}
                            emissiveIntensity={0.2}
                        />
                    </mesh>

                    {/* Forks */}
                    <mesh position={[0.3, 0.15, 1.8]} castShadow>
                        <boxGeometry args={[0.1, 0.08, 1.2]} />
                        <meshStandardMaterial
                            color={color}
                            metalness={0.95}
                            roughness={0.1}
                            emissive={color}
                            emissiveIntensity={0.5}
                        />
                    </mesh>
                    <mesh position={[-0.3, 0.15, 1.8]} castShadow>
                        <boxGeometry args={[0.1, 0.08, 1.2]} />
                        <meshStandardMaterial
                            color={color}
                            metalness={0.95}
                            roughness={0.1}
                            emissive={color}
                            emissiveIntensity={0.5}
                        />
                    </mesh>

                    {/* Wheels */}
                    {[
                        [0.5, 0.25, 0.6],
                        [-0.5, 0.25, 0.6],
                        [0.4, 0.2, -0.7],
                        [-0.4, 0.2, -0.7],
                    ].map((pos, i) => (
                        <mesh key={i} position={pos} rotation={[0, 0, Math.PI / 2]} castShadow>
                            <cylinderGeometry args={[0.25, 0.25, 0.15, 16]} />
                            <meshStandardMaterial color="#1a1a2e" metalness={0.7} roughness={0.5} />
                        </mesh>
                    ))}

                    {/* Status indicator light on top */}
                    <mesh position={[0, 1.8, -0.3]}>
                        <sphereGeometry args={[0.12, 16, 16]} />
                        <meshStandardMaterial
                            color={color}
                            emissive={color}
                            emissiveIntensity={isViolation ? 2 : 1}
                        />
                    </mesh>
                </group>
            </Trail>

            {/* Glowing outline effect */}
            <mesh position={[0, 0.6, 0]}>
                <boxGeometry args={[1.4, 1.2, 2.2]} />
                <meshBasicMaterial
                    color={color}
                    transparent
                    opacity={isSelected ? 0.22 : 0.1}
                    wireframe
                />
            </mesh>

            {/* Point light for floor glow */}
            <pointLight
                ref={lightRef}
                position={[0, 0.5, 0]}
                color={color}
                intensity={0.8}
                distance={6}
                castShadow={isViolation}
            />

            {/* Additional pulse light for violations */}
            {isViolation && (
                <pointLight
                    ref={pulseRef}
                    position={[0, 0.3, 0]}
                    color="#FF0040"
                    intensity={3}
                    distance={10}
                />
            )}

            {/* World-space label */}
            <Html
                position={[0, 2.8, 0]}
                center
                distanceFactor={15}
                occlude
                style={{ pointerEvents: 'none' }}
            >
                <div className={`world-label ${isViolation ? 'violation' : ''}`}>
                    <div className="flex items-center gap-2 text-xs">
                        <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
                        />
                        <span className="font-bold text-white">{id}</span>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-1">
                        Speed: {metadata?.speed || 'N/A'}
                    </div>
                    {metadata?.area && (
                        <div className="text-[10px] text-cyan-200/75 mt-0.5">Zone: {metadata.area}</div>
                    )}
                    {metadata?.alert && (
                        <div className="text-[10px] text-red-400 font-bold mt-1 animate-pulse">
                            ⚠ {metadata.alert}
                        </div>
                    )}
                </div>
            </Html>
        </group>
    )
}
