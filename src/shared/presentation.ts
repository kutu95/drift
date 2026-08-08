import type { Presentation, Theme } from './schemas.js';

/**
 * Map presentation to the legacy Theme shape for callers that still expect Theme.
 * Axes are unused stubs — layout is driven by placements.
 */
export function presentationAsTheme(presentation: Presentation): Theme {
  return {
    id: presentation.id,
    name: presentation.theme.name,
    axisXId: '_unused_x',
    axisYId: '_unused_y',
    enabled: true,
    defaultTransitionPresetId: presentation.transitionPresetId,
    createdAt: presentation.createdAt,
    updatedAt: presentation.updatedAt
  };
}

export function presentationAssetsPath(presentation: Presentation): string {
  return presentation.imageAssetsPath;
}
