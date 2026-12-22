'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import useLiquidSlider from './boards/useLiquidSlider';

/** The sidebar's links, with the liquid drop sliding between them. */
export default function RailSlider({ groups, activeName, open, onDragChange }) {
  const [pending, setPending] = useState(null); // chosen, page still loading
  const activeHref = groups.flatMap((g) => g.items).find((i) => i.name === activeName)?.href;
  const { listRef, listProps, itemProps, drop } = useLiquidSlider({ active: pending ?? activeName, onDragChange });

  useEffect(() => setPending(null), [activeName]);
  useEffect(() => {
    if (!pending) return undefined;
    // The page never opened (offline, say): go back to where we really are.
    const t = setTimeout(() => setPending(null), 8000);
    return () => clearTimeout(t);
  }, [pending]);

  const fade = `whitespace-nowrap transition-opacity duration-150 ${open ? 'opacity-100 delay-75' : 'opacity-0'}`;

  return (
    <div ref={listRef} data-testid="rail-slider" className="liquid-list relative px-2 pb-3" {...listProps}>
      {groups.map((group, i) => (
        <div key={group.title}>
          {i > 0 && <div className="mx-2 my-3 h-px lg-line" />}
          <h3 className={`h-4 overflow-hidden px-3 text-xs font-medium leading-4 lg-soft ${fade}`}>{group.title}</h3>
          <ul className="mt-1.5 space-y-1">
            {group.items.map((item) => (
              <li key={item.name}>
                <Link
                  href={item.href}
                  draggable={false}
                  title={open ? undefined : item.name}
                  aria-current={item.name === activeName ? 'page' : undefined}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && item.href !== activeHref) setPending(item.name);
                  }}
                  className={`liquid-item flex items-center rounded-[18px] px-3.5 ${group.small ? 'h-10' : 'h-11'}`}
                  {...itemProps(item.name)}
                >
                  <span className="liquid-icon relative grid h-5 w-5 flex-none place-items-center">
                    {item.icon}
                    {item.badge && <span aria-hidden="true" className={`absolute -right-1 -top-1 h-2 w-2 rounded-full bg-rose-500 transition-opacity ${open ? 'opacity-0' : 'opacity-100'}`} />}
                  </span>
                  <span className={`ml-3.5 text-sm font-medium ${fade}`}>{item.name}</span>
                  {item.badge && <span className={`ml-auto rounded-full border border-current px-2 text-[11px] font-medium leading-[18px] ${fade}`}>{item.badge}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {drop}
    </div>
  );
}
