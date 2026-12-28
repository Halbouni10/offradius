"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FALLBACK_ICON, ICONS } from "@/components/navIcons";

type Item = { label: string; href: string; divider?: boolean };

export default function NavLinks({ items }: { items: Item[] }) {
  const pathname = usePathname();

  return (
    <nav>
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Fragment key={item.href}>
          {item.divider && <div className="nav-divider" role="separator" />}
          <Link
            href={item.href}
            className={active ? "nav-link active" : "nav-link"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {ICONS[item.href] ?? FALLBACK_ICON}
            </svg>
            {item.label}
          </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
