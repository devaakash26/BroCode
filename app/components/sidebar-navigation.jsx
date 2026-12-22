'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Glass, { BrandTile, useGlassLight } from './boards/Glass';
import RailSlider from './RailSlider';
import { 
  Code, 
  PenTool,
  Users, 
  Trophy, 
  Home, 
  PanelLeft,
  BarChart2,
  CheckCircle,
  Clock,
  Bookmark,
  LayoutDashboard,
  Presentation
} from 'lucide-react';

// Hover intent: open a beat after the pointer arrives, close a beat after it leaves,
// so passing across the rail on the way somewhere else doesn't flash it open.
const OPEN_DELAY = 90;
const CLOSE_DELAY = 180;

// `forceOpen` renders the full sidebar (no hover rail), e.g. inside the navbar drawer.
// `mobile` renders the bottom tab bar; the layout decides, so both agree on the breakpoint.
export default function SidebarNavigation({ className = '', forceOpen = false, mobile = false }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [hoverOpen, setOpen] = useState(false);
  const open = forceOpen || hoverOpen;
  const timer = useRef(null);
  const rootRef = useRef(null);
  const dragging = useRef(false);
  useGlassLight(rootRef);

  const schedule = (next, ms) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // Fold away after navigating.
  useEffect(() => {
    clearTimeout(timer.current);
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    setMounted(true);
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Prevent hydration errors
  if (!mounted) return null;

  const navItems = [
    { name: 'Home', href: '/', icon: <Home className="h-5 w-5" /> },
    { name: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
    { name: 'Problems', href: '/problems', icon: <Code className="h-5 w-5" /> },
    { name: 'Groups', href: '/groups', icon: <Users className="h-5 w-5" /> },
    { name: 'Playground', href: '/playground', icon: <PenTool className="h-5 w-5" />, badge: 'New' },
    { name: 'Boards', href: '/boards', icon: <Presentation className="h-5 w-5" />, badge: 'New' },
    { name: 'Leaderboard', href: '/leaderboard', icon: <Trophy className="h-5 w-5" /> },
  ];

  // Lists for logged in users
  const problemLists = [
    { name: 'All Problems', href: '/problems', icon: <BarChart2 className="h-4 w-4" /> },
    { name: 'Solved', href: '/problems?status=solved', icon: <CheckCircle className="h-4 w-4" /> },
    { name: 'To Do', href: '/problems?status=todo', icon: <Clock className="h-4 w-4" /> },
    { name: 'Bookmarked', href: '/problems?bookmarked=true', icon: <Bookmark className="h-4 w-4" /> },
  ];

  // Mobile bottom navigation bar: five tabs fit; the rest live in the navbar drawer.
  if (mobile || (isMobile && !forceOpen)) {
    const tabs = navItems.filter((item) => item.name !== 'Leaderboard');
    return (
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-white/95 dark:bg-gray-900/95 backdrop-blur border-t border-gray-200 dark:border-gray-800 shadow-lg pb-[env(safe-area-inset-bottom)]">
        <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((item) => {
            const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.name}
                href={item.href}
                className="flex flex-col items-center justify-center relative"
              >
                {isActive && (
                  <div className="absolute top-0 left-1/2 transform -translate-x-1/2 w-12 h-1 bg-indigo-600 dark:bg-indigo-400 rounded-b-full" />
                )}
                <div className={`flex flex-col items-center justify-center ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-600 dark:text-gray-400'
                }`}>
                  <span className={`relative ${isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400'}`}>
                    {item.icon}
                    {item.badge && (
                      <span className="absolute -top-1.5 -right-4 px-1 rounded-full text-[8px] leading-[14px] font-bold uppercase tracking-wide text-white bg-gradient-to-r from-indigo-500 to-pink-500">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] mt-1 font-medium truncate max-w-full px-1">{item.name}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  const groups = [{ title: 'Navigation', items: navItems }];
  if (session) groups.push({ title: 'Problem lists', items: problemLists, small: true });
  if (['PLATFORM_ADMIN', 'TEMP_ADMIN'].includes(session?.user?.role)) {
    groups.push({ title: 'Admin', items: [{ name: 'Admin Dashboard', href: '/admin', icon: <PanelLeft className="h-4 w-4" /> }], small: true });
  }
  // One highlight, so one active link: a matching problem list wins over "Problems".
  const query = searchParams.toString();
  const activeList = session && query && problemLists.find((item) => item.href === `${pathname}?${query}`);
  const activeName = (activeList || navItems.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)))?.name;

  const onDragChange = (on, e) => {
    dragging.current = on;
    if (forceOpen) return;
    if (on) return schedule(true, 0);
    const box = rootRef.current.querySelector('nav').getBoundingClientRect();
    const inside = e && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    if (!inside) schedule(false, CLOSE_DELAY);
  };

  // Desktop sidebar: a floating glass rail that expands over the page on hover/focus.
  return (
    <div ref={rootRef} className={`lg-ui relative z-40 h-full flex-shrink-0 ${forceOpen ? 'w-[17.5rem]' : 'w-[5.25rem]'} ${className}`}>
      <Glass
        as="nav"
        aria-label="Main"
        onMouseEnter={forceOpen ? undefined : () => schedule(true, OPEN_DELAY)}
        onMouseLeave={forceOpen ? undefined : () => !dragging.current && schedule(false, CLOSE_DELAY)}
        onFocus={forceOpen ? undefined : () => schedule(true, 0)}
        onBlur={forceOpen ? undefined : (e) => !dragging.current && !e.currentTarget.contains(e.relatedTarget) && schedule(false, 0)}
        lens="settled"
        className={`rail-glass flex flex-col overflow-hidden rounded-[26px] transition-[width] duration-300 ease-[cubic-bezier(0.2,1.1,0.3,1)] ${open ? 'lg-deep w-64' : 'w-16'}`}
        style={{ position: 'absolute', top: 12, bottom: 12, left: 12 }}
      >
        <span aria-hidden="true" className="rail-liquid"><i /><i /><i /></span>
        <Link href="/" className="mx-4 mb-4 mt-4 flex flex-none items-center rounded-[10px]" aria-label="BroCode home">
          <BrandTile />
          <span className={`ml-3 text-lg font-semibold tracking-tight lg-ink transition-opacity duration-150 ${open ? 'opacity-100 delay-75' : 'opacity-0'}`}>BroCode</span>
        </Link>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
          <RailSlider groups={groups} activeName={activeName} open={open} onDragChange={onDragChange} />
        </div>
      </Glass>
    </div>
  );
}
