/**
 * ORÈ CARE — Brand Design System Color Tokens
 * Extracted from brand identity and mobile application design references.
 */

export const colors = {
  // Primary brand palette (Logo Indigo)
  primary: {
    50: '#EEF0FF',
    100: '#E0E3FF',
    200: '#C7D2FE',
    300: '#A5B4FC',
    400: '#818CF8',
    500: '#4F46E5', // Main brand indigo
    600: '#4338CA',
    700: '#3730A3',
    800: '#312E81',
    900: '#1E1B4B',
    950: '#15123A',
  },

  // Accent palette (Logo Violet)
  violet: {
    50: '#F5F3FF',
    100: '#EDE9FE',
    200: '#DDD6FE',
    300: '#C4B5FD',
    400: '#A78BFA',
    500: '#8B5CF6', // Accent violet
    600: '#7C3AED',
    700: '#6D28D9',
    800: '#5B21B6',
    900: '#4C1D95',
  },

  // Background and Canvas (Splash lavender)
  canvas: {
    background: '#F7F6FE',
    card: '#FFFFFF',
    elevated: '#FFFFFF',
    subtle: '#F1EFFB',
    border: '#E6E3F5',
    borderMuted: '#F1EFFB',
  },

  // Neutrals
  slate: {
    50: '#F8FAFC',
    100: '#F1F5F9',
    200: '#E2E8F0',
    300: '#CBD5E1',
    400: '#94A3B8',
    500: '#64748B',
    600: '#475569',
    700: '#334155',
    800: '#1E293B',
    900: '#0F172A',
    950: '#020617',
  },

  // Dark Theme Palette
  dark: {
    background: '#0E0C1F',
    card: '#17152E',
    elevated: '#211E40',
    border: '#24214A',
    borderSubtle: '#2E2A5C',
  },
  // Semantic Status Tokens
  status: {
    // Orders
    pending: {
      bg: '#FEF3C7',
      text: '#92400E',
      border: '#FDE68A',
      dot: '#F59E0B',
    },
    confirmed: {
      bg: '#E0F2FE',
      text: '#0369A1',
      border: '#BAE6FD',
      dot: '#0284C7',
    },
    preparing: {
      bg: '#EDE9FE',
      text: '#5B21B6',
      border: '#DDD6FE',
      dot: '#8B5CF6',
    },
    outForDelivery: {
      bg: '#FEF08A',
      text: '#854D0E',
      border: '#FDE047',
      dot: '#EAB308',
    },
    delivered: {
      bg: '#DCFCE7',
      text: '#15803D',
      border: '#BBF7D0',
      dot: '#16A34A',
    },
    cancelled: {
      bg: '#FEE2E2',
      text: '#B91C1C',
      border: '#FECACA',
      dot: '#EF4444',
    },

    // Entity State (Active, Suspended, Archived, Draft)
    active: {
      bg: '#F0FDF4',
      text: '#166534',
      border: '#DCFCE7',
      dot: '#22C55E',
    },
    suspended: {
      bg: '#FEF2F2',
      text: '#991B1B',
      border: '#FEE2E2',
      dot: '#EF4444',
    },
    draft: {
      bg: '#F8FAFC',
      text: '#475569',
      border: '#E2E8F0',
      dot: '#94A3B8',
    },
    archived: {
      bg: '#F1F5F9',
      text: '#64748B',
      border: '#E2E8F0',
      dot: '#94A3B8',
    },

    // Stock
    inStock: {
      bg: '#F0FDF4',
      text: '#166534',
      border: '#BBF7D0',
      dot: '#22C55E',
    },
    lowStock: {
      bg: '#FFFBEB',
      text: '#B45309',
      border: '#FDE68A',
      dot: '#F59E0B',
    },
    outOfStock: {
      bg: '#FEF2F2',
      text: '#B91C1C',
      border: '#FECACA',
      dot: '#EF4444',
    },
  },
} as const;

export type ColorTokens = typeof colors;
