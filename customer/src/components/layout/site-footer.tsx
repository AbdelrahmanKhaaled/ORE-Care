import { Globe } from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { CategoryNavLinks } from "@/components/layout/category-nav-links";
import { NavItem } from "@/components/layout/nav-item";
import { NewsletterForm } from "@/components/layout/newsletter-form";
import { FOOTER_COLUMNS, FOOTER_SHOP_LINKS, type NavLink } from "@/config/navigation";
import { IfReleased } from "@/features/recommendations/components/feature-link";

const linkClass = "text-sm font-medium text-ink-soft transition-colors hover:text-brand-700";
const headingClass = "text-sm font-bold text-ink";

const SOCIALS: { label: string; path: string }[] = [
  {
    label: "Instagram",
    path: "M12 7.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Zm0 7.6a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm4.8-8.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2ZM12 2.5c-2.6 0-2.9 0-3.9.06-3.5.16-5.4 2.1-5.5 5.5C2.5 9.1 2.5 9.4 2.5 12s0 2.9.06 3.9c.16 3.5 2.1 5.4 5.5 5.5 1 .05 1.3.06 3.9.06s2.9 0 3.9-.06c3.5-.16 5.4-2.1 5.5-5.5.05-1 .06-1.3.06-3.9s0-2.9-.06-3.9c-.16-3.5-2.1-5.4-5.5-5.5-1-.05-1.3-.06-3.9-.06Zm0 1.7c2.5 0 2.8 0 3.8.06 2.6.12 3.8 1.35 3.9 3.9.05 1 .06 1.3.06 3.8s0 2.8-.06 3.8c-.12 2.5-1.33 3.8-3.9 3.9-1 .05-1.3.06-3.8.06s-2.8 0-3.8-.06c-2.6-.12-3.8-1.36-3.9-3.9-.05-1-.06-1.3-.06-3.8s0-2.8.06-3.8c.12-2.6 1.34-3.8 3.9-3.9 1-.05 1.3-.06 3.8-.06Z",
  },
  {
    label: "Facebook",
    path: "M13.5 21.5v-8h2.7l.4-3.2h-3.1V8.3c0-.9.26-1.5 1.56-1.5h1.66V4c-.29-.04-1.27-.12-2.42-.12-2.4 0-4.04 1.46-4.04 4.15v2.3H7.6v3.2h2.71v8h3.2Z",
  },
  {
    label: "TikTok",
    path: "M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 0 1-2.6 2.5 2.6 2.6 0 0 1-2.6-2.6 2.6 2.6 0 0 1 3.4-2.5V9.6a5.7 5.7 0 0 0-6.5 5.7 5.7 5.7 0 0 0 5.7 5.7 5.7 5.7 0 0 0 5.7-5.7V9a7.4 7.4 0 0 0 4.3 1.4V7.3s-1.9.1-3.2-1.5Z",
  },
  {
    label: "X",
    path: "M17.8 3h3l-6.6 7.6L22 21h-6.1l-4.8-6.3L5.6 21h-3l7.1-8.1L2.2 3h6.2l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z",
  },
];

const LEGAL = ["Privacy Policy", "Terms of Service", "Cookie Policy"];

function FooterColumn({ title, links }: { title: string; links: NavLink[] }) {
  return (
    <nav aria-label={title} className="flex flex-col gap-4">
      <h2 className={headingClass}>{title}</h2>
      <ul className="flex flex-col gap-2.5">
        {links.map((link) => {
          const item = (
            <li key={link.label}>
              <NavItem link={link} className={linkClass} />
            </li>
          );
          return link.feature ? <IfReleased key={link.label} feature={link.feature}>{item}</IfReleased> : item;
        })}
      </ul>
    </nav>
  );
}

export function SiteFooter() {
  return (
    <footer id="help" className="mt-auto scroll-mt-24 border-t border-line bg-surface pb-28 md:pb-0">
      <div className="container-page">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 sm:grid-cols-4 lg:grid-cols-[1.4fr_repeat(4,1fr)_1.6fr] lg:gap-8">
          <div className="col-span-2 flex flex-col gap-4 sm:col-span-4 lg:col-span-1">
            <Logo size="lg" href="/" />
            <p className="max-w-xs text-sm leading-relaxed text-muted">
              Your beauty destination for authentic skincare, home delivery and branch pickup.
            </p>
            <ul aria-label="Social media (coming soon)" className="flex gap-2">
              {SOCIALS.map((social) => (
                <li key={social.label} className="flex size-9 items-center justify-center rounded-full bg-lavender text-brand-700">
                  <span className="sr-only">{social.label}</span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 fill-current">
                    <path d={social.path} />
                  </svg>
                </li>
              ))}
            </ul>
          </div>

          <nav aria-label="Shop" className="flex flex-col gap-4">
            <h2 className={headingClass}>Shop</h2>
            <ul className="flex flex-col gap-2.5">
              <CategoryNavLinks className={linkClass} limit={5} />
              {FOOTER_SHOP_LINKS.map((link) => (
                <li key={link.label}>
                  <NavItem link={link} className={linkClass} />
                </li>
              ))}
            </ul>
          </nav>
          {FOOTER_COLUMNS.map((column) => (
            <FooterColumn key={column.title} title={column.title} links={column.links} />
          ))}

          <div className="col-span-2 flex flex-col gap-4 sm:col-span-4 lg:col-span-1">
            <h2 className={headingClass}>Join Our Newsletter</h2>
            <p className="text-sm text-muted">Get beauty tips, new arrivals and exclusive offers straight to your inbox.</p>
            <NewsletterForm />
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-line py-6 text-xs text-muted md:flex-row">
          <p>
            All rights reserved 2026 © Designed by <a href="https://www.qeematech.net/" target="_blank" rel="noopener noreferrer"> Qeematech</a>.
          </p>
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            {LEGAL.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 font-semibold text-ink-soft">
            <Globe aria-hidden="true" className="size-3.5" />
            English
          </p>
        </div>
      </div>
    </footer>
  );
}
