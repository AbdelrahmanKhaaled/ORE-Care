import { HomeBrands } from "@/features/home/components/home-brands";
import { HomeCategories } from "@/features/home/components/home-categories";
import { HomeFeatured } from "@/features/home/components/home-featured";
import { HomeHero } from "@/features/home/components/home-hero";
import { HomeJourney } from "@/features/home/components/home-journey";
import { HomeOffer } from "@/features/home/components/home-offer";
import { HomeRoutine } from "@/features/home/components/home-routine";
import { HomeSteps } from "@/features/home/components/home-steps";

export default function HomePage() {
  return (
    <>
      <HomeHero />
      <div className="flex flex-col gap-14 pt-12 sm:gap-20 sm:pt-16">
        <HomeCategories />
        <HomeOffer />
        <HomeFeatured />
      </div>
      <HomeSteps />
      <HomeRoutine />
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeBrands />
      </div>
      <HomeJourney />
    </>
  );
}
