import { useEffect, useRef } from 'react'
import useWarehouseStore from '../../store/warehouseStore'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'

export default function Personnel({ data }) {
    const groupRef = useRef()
    const pulseRef = useRef()
    const ringRef = useRef()
    const lightRef = useRef()
    const { id, x, y, z, status, metadata } = data
    const targetPosRef = useRef(new THREE.Vector3())
    const smoothPosRef = useRef(new THREE.Vector3())
    const selectedObject = useWarehouseStore((state) => state.selectedObject)
    const isSelected = selectedObject === id


    useEffect(() => {
        targetPosRef.current.set(x, y, z)
        if (groupRef.current && smoothPosRef.current.lengthSq() === 0) {
            smoothPosRef.current.set(x, y, z)
            groupRef.current.position.set(x, y, z)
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

    // Pulse animation
    useFrame((state, delta) => {
        const time = state.clock.elapsedTime

        // Smooth movement
        const t = Math.min(1, delta * 5.5)
        smoothPosRef.current.lerp(targetPosRef.current, t)

        if (groupRef.current) {
            groupRef.current.position.copy(smoothPosRef.current)
        }

        // Pillar pulse effect
        if (pulseRef.current) {
            const pulse = Math.sin(time * 4) * 0.3 + 0.7
            pulseRef.current.scale.y = 0.8 + pulse * 0.4
            pulseRef.current.material.emissiveIntensity = pulse
        }

        // Ring animation
        if (ringRef.current) {
            ringRef.current.rotation.z = time * 0.5
            const ringPulse = Math.sin(time * 3) * 0.2 + 0.3
            ringRef.current.material.opacity = ringPulse
            ringRef.current.scale.setScalar(isViolation ? 1.15 : isWarning ? 1.05 : 1.0)
        }

        // Light behavior
        if (lightRef.current) {
            if (isViolation) {
                const lightPulse = Math.sin(time * 8) * 0.5 + 0.5
                lightRef.current.intensity = 1 + lightPulse * 2
            } else if (isWarning) {
                lightRef.current.intensity = 0.9 + Math.sin(time * 3) * 0.2
            } else {
                lightRef.current.intensity = 0.5
            }
        }
    })

    return (
        <group ref={groupRef}>
            {/* Base platform */}
            <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[0.5, 32]} />
                <meshStandardMaterial
                    color="#1a1a2e"
                    metalness={0.8}
                    roughness={0.3}
                    emissive={color}
                    emissiveIntensity={0.1}
                />
            </mesh>

            {/* Outer ring marker */}
            <mesh
                ref={ringRef}
                position={[0, 0.03, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
            >
                <ringGeometry args={[0.55, 0.65, 6]} />
                <meshBasicMaterial
                    color={color}
                    transparent
                    opacity={0.3}
                    side={THREE.DoubleSide}
                />
            </mesh>

            {/* Main pulse pillar */}
            <mesh ref={pulseRef} position={[0, 1, 0]}>
                <cylinderGeometry args={[0.15, 0.25, 2, 8]} />
                <meshStandardMaterial
                    color={color}
                    emissive={color}
                    emissiveIntensity={0.7}
                    transparent
                    opacity={0.9}
                />
            </mesh>

            {/* Inner core */}
            <mesh position={[0, 1, 0]}>
                <cylinderGeometry args={[0.08, 0.12, 1.8, 8]} />
                <meshStandardMaterial
                    color="#ffffff"
                    emissive={color}
                    emissiveIntensity={1.5}
                    transparent
                    opacity={0.6}
                />
            </mesh>

            {/* Head indicator */}
            <mesh position={[0, 2.1, 0]}>
                <sphereGeometry args={[0.18, 16, 16]} />
                <meshStandardMaterial
                    color={color}
                    emissive={color}
                    emissiveIntensity={isViolation ? 2 : 0.8}
                />
            </mesh>

            {/* Status ring around head */}
            <mesh position={[0, 2.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.3, 0.03, 8, 24]} />
                <meshStandardMaterial
                    color={color}
                    emissive={color}
                    emissiveIntensity={1}
                    transparent
                    opacity={0.7}
                />
            </mesh>

            {/* Horizontal rings for scan effect */}
            {[0.5, 1, 1.5].map((h, i) => (
                <mesh key={i} position={[0, h, 0]} rotation={[0, 0, 0]}>
                    <torusGeometry args={[0.25 - i * 0.03, 0.015, 8, 16]} />
                    <meshBasicMaterial
                        color={color}
                        transparent
                        opacity={0.3 - i * 0.08}
                    />
                </mesh>
            ))}

            {/* Point light for floor glow */}
            <pointLight
                ref={lightRef}
                position={[0, 0.3, 0]}
                color={color}
                intensity={isViolation ? 2 : 0.5}
                distance={isViolation ? 8 : 4}
            />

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
                            className="w-2 h-2 rounded-full animate-pulse"
                            style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
                        />
                        <span className="font-bold text-white">{id}</span>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-1">
                        {metadata?.trackLabel || metadata?.name || "Unknown"}
                    </div>
                    {metadata?.area && (
                        <div className="text-[10px] text-cyan-200/75 mt-0.5">Zone: {metadata.area}</div>
                    )}
                    <div className={`text-[10px] mt-1 ${isViolation ? 'text-red-400' : isWarning ? 'text-yellow-400' : 'text-green-400'}`}>
                        {metadata?.ppe || 'PPE Status Unknown'}
                    </div>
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
