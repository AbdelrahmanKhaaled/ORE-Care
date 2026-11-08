import { HeroSlider } from "@/features/home/components/hero-slider";
import { DEFAULT_HOME_BANNER } from "@/features/home/lib/home-banners";
import { fetchHomeBanners } from "@/lib/banners-server";

/** Banners managed from the dashboard; the brand's default slide fills in until one is published. */
export async function HomeHero() {
  const banners = await fetchHomeBanners();
  return <HeroSlider slides={banners.length > 0 ? banners : [DEFAULT_HOME_BANNER]} />;
}
