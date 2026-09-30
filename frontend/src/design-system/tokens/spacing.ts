/**
 * ORÈ CARE — Brand Design System Spacing & Shape Tokens
 */

export const spacing = {
  container: {
    padding: '1.5rem',
    gap: '1.5rem',
  },
  card: {
    padding: '1.25rem',
    gap: '1rem',
  },
  table: {
    cellPaddingX: '1rem',
    cellPaddingY: '0.875rem',
  },
} as const;

export const radii = {
  none: '0',
  sm: '0.375rem',
  md: '0.5rem',
  lg: '0.625rem', // Default UI card radius
  xl: '0.875rem',
  '2xl': '1.125rem',
  full: '9999px',
} as const;

export const shadows = {
  subtle: '0 1px 2px 0 rgb(0 0 0 / 0.04)',
  card: '0 1px 3px 0 rgb(0 0 0 / 0.05), 0 1px 2px -1px rgb(0 0 0 / 0.05)',
  elevated: '0 4px 6px -1px rgb(0 0 0 / 0.07), 0 2px 4px -2px rgb(0 0 0 / 0.05)',
  goldGlow: '0 0 15px -3px rgba(200, 169, 81, 0.25)',
  brandGlow: '0 0 20px -4px rgba(79, 70, 229, 0.3)',
} as const;
