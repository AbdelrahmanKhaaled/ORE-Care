const unsplash = (id: string, width: number) => `https://images.unsplash.com/photo-${id}?w=${width}&q=80&auto=format&fit=crop`;

/** Editorial photography for the marketing sections; product, category and brand images come from the catalog. */
export const HOME_MEDIA = {
  hero: "/images/hero-bg.webp",
  analyze: unsplash("1544005313-94ddf0286df2", 640),
  routine: unsplash("1596755389378-c31d21fd1273", 720),
  promo: unsplash("1580870069867-74c57ee1bb07", 640),
  avatars: [
    unsplash("1494790108377-be9c29b29330", 160),
    unsplash("1438761681033-6461ffad8d80", 160),
    unsplash("1508214751196-bcfd4ca60f91", 160),
  ],
} as const;
