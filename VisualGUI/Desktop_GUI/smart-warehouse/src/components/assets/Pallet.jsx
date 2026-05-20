import { useEffect, useRef } from 'react'
import useWarehouseStore from '../../store/warehouseStore'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'

export default function Pallet({ data }) {
    const groupRef = useRef()
    const glowRef = useRef()
    const { id, x, y, z, status, metadata } = data
    const targetPosRef = useRef({ x, y, z })
    const smoothPosRef = useRef({ x, y, z })
    const selectedObject = useWarehouseStore((state) => state.selectedObject)
    const isSelected = selectedObject === id


    useEffect(() => {
        targetPosRef.current = { x, y, z }
        if (groupRef.current && !groupRef.current.userData.__initPos) {
            smoothPosRef.current = { x, y, z }
            groupRef.current.position.set(x, y, z)
            groupRef.current.userData.__initPos = true
        }
    }, [x, y, z])

    // Status colors
    const colors = {
        Safe: '#00FF88',      // Green
        Warning: '#FFB000',   // Amber
        Violation: '#FF0040'  // Red
    }

    const color = colors[status] || colors.Safe
    const isViolation = status === 'Violation'
    const isWarning = status === 'Warning'

    // Subtle floating animation
    useFrame((state, delta) => {
        // Smooth movement
        const lerpT = Math.min(1, delta * 4)

        smoothPosRef.current.x += (targetPosRef.current.x - smoothPosRef.current.x) * lerpT
        smoothPosRef.current.y += (targetPosRef.current.y - smoothPosRef.current.y) * lerpT
        smoothPosRef.current.z += (targetPosRef.current.z - smoothPosRef.current.z) * lerpT

        if (groupRef.current) {
            groupRef.current.position.set(
                smoothPosRef.current.x,
                smoothPosRef.current.y,
                smoothPosRef.current.z
            )
        }

        // Glow behavior based on severity
        if (glowRef.current) {
            const basePulse = Math.sin(state.clock.elapsedTime * (isViolation ? 5 : isWarning ? 3 : 2)) * 0.1

            glowRef.current.material.opacity = isViolation
                ? 0.28 + basePulse
                : isWarning
                    ? 0.18 + basePulse
                    : 0.12 + basePulse * 0.5
        }
    })

    return (
        <group ref={groupRef}>
            {/* Pallet base - low poly wooden pallet style */}
            <group>
                {/* Top boards */}
                {[-0.6, -0.3, 0, 0.3, 0.6].map((xOff, i) => (
                    <mesh key={`top-${i}`} position={[xOff, 0.15, 0]} castShadow>
                        <boxGeometry args={[0.18, 0.04, 1.2]} />
                        <meshStandardMaterial
                            color="#3a3a4a"
                            metalness={0.3}
                            roughness={0.8}
                            emissive={color}
                            emissiveIntensity={0.05}
                        />
                    </mesh>
                ))}

                {/* Support blocks */}
                {[-0.5, 0, 0.5].map((zOff, i) => (
                    <mesh key={`block-${i}`} position={[0, 0.07, zOff]} castShadow>
                        <boxGeometry args={[1.4, 0.12, 0.15]} />
                        <meshStandardMaterial
                            color="#2a2a3a"
                            metalness={0.4}
                            roughness={0.7}
                        />
                    </mesh>
                ))}

                {/* Bottom boards */}
                {[-0.5, 0, 0.5].map((xOff, i) => (
                    <mesh key={`bottom-${i}`} position={[xOff, 0.01, 0]} castShadow>
                        <boxGeometry args={[0.18, 0.02, 1.2]} />
                        <meshStandardMaterial
                            color="#2a2a3a"
                            metalness={0.3}
                            roughness={0.8}
                        />
                    </mesh>
                ))}
            </group>

            {/* Cargo box on pallet */}
            <mesh position={[0, 0.55, 0]} castShadow>
                <boxGeometry args={[1.2, 0.7, 1]} />
                <meshStandardMaterial
                    color="#1a1a2e"
                    metalness={0.6}
                    roughness={0.4}
                    emissive={color}
                    emissiveIntensity={0.08}
                />
            </mesh>

            {/* Edge glow lines */}
            <mesh ref={glowRef} position={[0, 0.55, 0]}>
                <boxGeometry args={[1.25, 0.75, 1.05]} />
                <meshBasicMaterial
                    color={color}
                    transparent
                    opacity={0.2}
                    wireframe
                />
            </mesh>

            {/* Corner accent markers */}
            {[
                [0.6, 0.2, 0.5],
                [-0.6, 0.2, 0.5],
                [0.6, 0.2, -0.5],
                [-0.6, 0.2, -0.5],
            ].map((pos, i) => (
                <mesh key={i} position={pos}>
                    <boxGeometry args={[0.05, 0.1, 0.05]} />
                    <meshStandardMaterial
                        color={color}
                        emissive={color}
                        emissiveIntensity={0.8}
                    />
                </mesh>
            ))}

            {/* Ground marker */}
            <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.9, 1, 4]} />
                <meshBasicMaterial
                    color={color}
                    transparent
                    opacity={isViolation ? 0.4 : isWarning ? 0.28 : 0.16}
                />
            </mesh>

            {/* World-space label */}
            <Html
                position={[0, 1.3, 0]}
                center
                distanceFactor={15}
                occlude
                style={{ pointerEvents: 'none' }}
            >
                <div className="world-label">
                    <div className="flex items-center gap-2 text-xs">
                        <span
                            className="w-2 h-2 rounded-sm"
                            style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
                        />
                        <span className="font-bold text-white">{id}</span>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-1">
                        {metadata?.contents || 'Unknown'} | {metadata?.weight || 'N/A'}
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
