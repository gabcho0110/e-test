import { Navigate, Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from './lib/auth'
import { Layout } from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import UsersPage from './pages/Users'
import Groups from './pages/Groups'
import Organizations from './pages/Organizations'
import SubjectsPage from './pages/Subjects'
import Exams from './pages/Exams'
import TestBuilder from './pages/TestBuilder'
import ExamAssign from './pages/ExamAssign'
import ExamEditor from './pages/ExamEditor'
import Schedule from './pages/Schedule'
import Live from './pages/Live'
import Grading from './pages/Grading'
import Results from './pages/Results'
import Security from './pages/Security'
import Certificates from './pages/Certificates'
import Billing from './pages/Billing'
import AiTools from './pages/AiTools'
import Settings from './pages/Settings'
import TakeExam from './pages/TakeExam'
import Onboarding from './pages/Onboarding'

function Splash() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
        <p className="text-sm text-slate-500">Зареждане на платформата…</p>
      </div>
    </div>
  )
}

export default function App() {
  const { ready, session, profile } = useAuth()

  if (!ready) return <Splash />
  if (!session) return <Login />
  // signed in but no profile yet → create the tenant
  if (!profile) return <Onboarding />

  return (
    <Routes>
      {/* Exam room renders outside the admin shell */}
      <Route path="/take/:attemptId" element={<TakeExam />} />
      <Route
        path="*"
        element={
          <Layout>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/groups" element={<Groups />} />
              <Route path="/organizations" element={<Organizations />} />
              <Route path="/subjects" element={<SubjectsPage />} />
              <Route path="/questions" element={<Navigate to="/exams" replace />} />
              <Route path="/exams" element={<Exams />} />
              <Route path="/tests/new" element={<TestBuilder />} />
              <Route path="/exams/new" element={<ExamAssign />} />
              <Route path="/exams/:examId" element={<ExamEditor />} />
              <Route path="/schedule" element={<Schedule />} />
              <Route path="/live" element={<Live />} />
              <Route path="/grading" element={<Grading />} />
              <Route path="/results" element={<Results />} />
              <Route path="/security" element={<Security />} />
              <Route path="/certificates" element={<Certificates />} />
              <Route path="/billing" element={<Billing />} />
              <Route path="/ai" element={<AiTools />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        }
      />
    </Routes>
  )
}
