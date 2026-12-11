import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const NSS_LOGO_SRC = '/assets/aistudio/bg_1d839959.png';

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/judge', label: 'Judge' },
  { to: '/audience', label: 'Audience' },
  { to: '/participant', label: 'Participant' },
  { to: '/leaderboard', label: 'Leaderboard' },
];

export function TopNav() {
  const { pathname } = useLocation();
  const { firebaseUser, me, signOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-white/95 border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Title with NSS Logo */}
        <Link
          to="/"
          className="flex items-center gap-3 whitespace-nowrap shrink-0 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#282D78] rounded-lg"
        >
          <span className="size-9 rounded-full overflow-hidden border border-slate-200 bg-[#282D78] flex items-center justify-center shrink-0">
            <img
              src={NSS_LOGO_SRC}
              alt="NSS SCSE KIIT University Emblem"
              referrerPolicy="no-referrer"
              className="size-full object-cover"
            />
          </span>
          <span className="font-display font-bold text-base sm:text-lg tracking-tight text-[#1D1D1F] whitespace-nowrap shrink-0">
            NSS SCSE KIIT University
          </span>
        </Link>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#282D78] ${
                  active
                    ? 'text-[#282D78] border-[#282D78] font-semibold'
                    : 'text-[#6E6E73] border-transparent hover:text-[#1D1D1F]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Sign Out when authenticated + mobile menu button */}
        <div className="flex items-center gap-3 shrink-0">
          {firebaseUser && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="hidden md:inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-[#1D1D1F] bg-[#F5F5F7] hover:bg-slate-200/80 border border-slate-200/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#282D78]"
              title={me?.email || firebaseUser.email || undefined}
            >
              <LogOut className="size-3.5" />
              Sign Out
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center size-11 rounded-xl border border-slate-200 text-[#1D1D1F] bg-white hover:bg-[#F5F5F7] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`block px-3 py-3 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#282D78]/10 text-[#282D78] font-semibold'
                    : 'text-[#1D1D1F] hover:bg-[#F5F5F7]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {firebaseUser && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                void signOut();
              }}
              className="w-full flex items-center gap-2 px-3 py-3 rounded-xl text-sm font-semibold text-[#D92B2B] hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut className="size-4" />
              Sign Out ({me?.displayName || firebaseUser.displayName || 'Account'})
            </button>
          )}
        </div>
      )}
    </header>
  );
}
