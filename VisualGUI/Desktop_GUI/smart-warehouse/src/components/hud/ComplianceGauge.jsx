import { useMemo } from 'react'
import useWarehouseStore from '../../store/warehouseStore'

export default function ComplianceGauge() {
  const backendConnected = useWarehouseStore((s) => s.backendConnected);
  const backendComplianceScore = useWarehouseStore((s) => s.backendComplianceScore);
  const backendStatusCounts = useWarehouseStore((s) => s.backendStatusCounts);

  // fallback (demo)
  const complianceScoreDemo = useWarehouseStore((s) => s.complianceScore);
  const detectedObjects = useWarehouseStore((s) => s.detectedObjects);

  const complianceScore = backendConnected && typeof backendComplianceScore === "number"
    ? backendComplianceScore
    : complianceScoreDemo;

  const stats = useMemo(() => {
    if (backendConnected && backendComplianceScore != null) {
      return {
        safe: backendStatusCounts.safe,
        warnings: backendStatusCounts.warnings,
        violations: backendStatusCounts.violations,
        total: backendStatusCounts.safe + backendStatusCounts.warnings + backendStatusCounts.violations,
      };
    }

    // demo fallback
    const violations = detectedObjects.filter((o) => o.status === "Violation").length;
    const warnings = detectedObjects.filter((o) => o.status === "Warning").length;
    const safe = detectedObjects.filter((o) => o.status === "Safe").length;
    return { violations, warnings, safe, total: detectedObjects.length };
  }, [backendConnected, backendComplianceScore, backendStatusCounts, detectedObjects]);


    // SVG parameters
    const size = 140
    const strokeWidth = 10
    const radius = (size - strokeWidth) / 2
    const circumference = radius * 2 * Math.PI
    const offset = circumference - (complianceScore / 100) * circumference

    // Color based on score
    const getScoreColor = () => {
        if (complianceScore >= 80) return '#00FF88' // Green
        if (complianceScore >= 50) return '#FFB000' // Amber
        return '#FF0040' // Red
    }

    const color = getScoreColor()

    return (
        <div className="glass-panel rounded-lg p-4 flex flex-col items-center">
            {/* Header */}
            <h3 className="text-sm font-display font-bold text-white tracking-wider mb-4">
                COMPLIANCE SCORE
            </h3>

            {/* Radial Gauge */}
            <div className="relative">
                <svg width={size} height={size} className="transform -rotate-90">
                    {/* Background circle */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke="rgba(255, 255, 255, 0.1)"
                        strokeWidth={strokeWidth}
                    />

                    {/* Progress circle */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke={color}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={offset}
                        style={{
                            transition: 'stroke-dashoffset 0.5s ease, stroke 0.5s ease',
                            filter: `drop-shadow(0 0 8px ${color})`
                        }}
                    />

                    {/* Tick marks */}
                    {[...Array(12)].map((_, i) => {
                        const angle = (i / 12) * 360
                        const x1 = size / 2 + (radius - 15) * Math.cos((angle - 90) * Math.PI / 180)
                        const y1 = size / 2 + (radius - 15) * Math.sin((angle - 90) * Math.PI / 180)
                        const x2 = size / 2 + (radius - 8) * Math.cos((angle - 90) * Math.PI / 180)
                        const y2 = size / 2 + (radius - 8) * Math.sin((angle - 90) * Math.PI / 180)
                        return (
                            <line
                                key={i}
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke="rgba(255, 255, 255, 0.2)"
                                strokeWidth={1}
                            />
                        )
                    })}
                </svg>

                {/* Score display */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span
                        className="text-3xl font-display font-bold"
                        style={{ color, textShadow: `0 0 10px ${color}` }}
                    >
                        {complianceScore}
                    </span>
                    <span className="text-[10px] text-gray-500 uppercase tracking-wider">
                        percent
                    </span>
                </div>
            </div>

            {/* Stats */}
            <div className="mt-4 w-full grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded bg-green-500/10">
                    <div className="text-lg font-bold text-green-400">{stats.safe}</div>
                    <div className="text-[9px] text-gray-500 uppercase">Safe</div>
                </div>
                <div className="p-2 rounded bg-yellow-500/10">
                    <div className="text-lg font-bold text-yellow-400">{stats.warnings}</div>
                    <div className="text-[9px] text-gray-500 uppercase">Warning</div>
                </div>
                <div className="p-2 rounded bg-red-500/10">
                    <div className="text-lg font-bold text-red-400">{stats.violations}</div>
                    <div className="text-[9px] text-gray-500 uppercase">Violation</div>
                </div>
            </div>

            {/* Status indicator */}
            <div className={`mt-3 px-3 py-1 rounded-full text-xs font-mono ${complianceScore >= 80
                    ? 'bg-green-500/20 text-green-400'
                    : complianceScore >= 50
                        ? 'bg-yellow-500/20 text-yellow-400'
                        : 'bg-red-500/20 text-red-400'
                }`}>
                {complianceScore >= 80 ? 'OPTIMAL' : complianceScore >= 50 ? 'CAUTION' : 'CRITICAL'}
            </div>
        </div>
    )
}
