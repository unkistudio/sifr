import type { AiDetection } from '../core/audio/ai/detect'

export function AiChip({ ai }: { ai: AiDetection | null }): React.JSX.Element | null {
  if (!ai) return null

  if (ai.verdict === 'short') {
    return (
      <span
        className="ai-chip ai-chip--neutral"
        title="Tracks shorter than ten seconds are too short to judge."
      >
        Too short
      </span>
    )
  }

  const percent = Math.round((ai.probability ?? 0) * 100)
  if (ai.verdict === 'ai') {
    return (
      <span
        className="ai-chip ai-chip--ai"
        title="Likely AI-generated. Statistical estimate, not proof."
      >
        AI {percent}%
      </span>
    )
  }
  if (ai.verdict === 'possible') {
    return (
      <span
        className="ai-chip ai-chip--possible"
        title="Possible AI-generated, but inconclusive. Statistical estimate, not proof."
      >
        AI? {percent}%
      </span>
    )
  }
  return (
    <span className="ai-chip ai-chip--neutral" title="The detector found no AI signal.">
      No signal
    </span>
  )
}
