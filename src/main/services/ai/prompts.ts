import { axisAiGuidance, type Axis } from '../../../shared/schemas.js';

export function buildAxisScoringPrompt(axes: Axis[], rubricExtra?: string) {
  const axisBlocks = axes
    .map((a) => {
      const guidance = axisAiGuidance(a);
      const lines = [
        `### ${a.id} — "${a.name}"`,
        `- Score 0.0 = "${a.minLabel}" (low end)`,
        `- Score 1.0 = "${a.maxLabel}" (high end)`,
        guidance
          ? `- Curator guidance: ${guidance}`
          : '- Curator guidance: Judge from the endpoint labels and the overall dominant impression of the photograph.'
      ];
      return lines.join('\n');
    })
    .join('\n\n');

  return [
    'You are an expert curator scoring photographs for an interactive art exhibition.',
    'Each axis is a continuous spectrum from 0.0 to 1.0. Score based on the dominant visual impression of the entire image.',
    'Do not over-weight tiny incidental details in corners unless they define the whole image.',
    'Return ONLY a single JSON object with keys:',
    '- axisScores: object mapping each axis id string to a number 0..1',
    '- confidence: optional object mapping axis id to 0..1',
    '- notes: optional object mapping axis id to a short reasoning string',
    'All axisScores values must be numbers between 0 and 1 inclusive.',
    rubricExtra ? `Additional session rubric from the curator:\n${rubricExtra}` : '',
    'Axes to score:',
    axisBlocks
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildModerationPrompt() {
  return [
    'You are a content safety reviewer for a public art exhibition that may include family audiences.',
    'Classify the image for parental control: nudity, sexual content, graphic violence, disturbing imagery, and age suitability.',
    'If you are uncertain or the image is ambiguous, set reviewRequired to true.',
    'Return ONLY a single JSON object with keys:',
    'ageRating (one of: unreviewed, kids_safe, teen, adult_only),',
    'safeForKids (boolean),',
    'containsNudity, containsPartialNudity, containsSexualContent, containsGraphicViolence, containsDisturbingContent (booleans),',
    'reviewRequired (boolean),',
    'confidence (number 0..1, optional but preferred),',
    'notes (short string explaining the decision).'
  ].join(' ');
}
