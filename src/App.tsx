import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopNav } from './components/TopNav';
import { AuthProvider } from './contexts/AuthContext';
import { AdminPage } from './pages/AdminPage';
import { AudiencePage } from './pages/AudiencePage';
import { HomePage } from './pages/HomePage';
import { JudgePage } from './pages/JudgePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { ParticipantPage } from './pages/ParticipantPage';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-[#F5F5F7] text-[#1D1D1F]">
            <TopNav />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/judge" element={<JudgePage />} />
                <Route path="/audience" element={<AudiencePage />} />
                <Route path="/participant" element={<ParticipantPage />} />
                <Route path="/leaderboard" element={<LeaderboardPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
            <footer className="border-t border-slate-200/80 bg-white py-5 mt-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6E6E73]">
                <span>National Service Scheme School of Computer Science Engineering KIIT University</span>
                <span>NSS SCSE KIIT University</span>
              </div>
            </footer>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
