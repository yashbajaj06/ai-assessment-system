import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import Navbar from "./components/Navbar";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminRoute from "./components/AdminRoute";
import Loader from "./components/Loader";

// Landing loads eagerly (first paint for most visitors). Everything else is
// code-split per route, so a visitor who never touches /admin never
// downloads recharts, and so on - this is the biggest single win for
// initial load time given the app's actual usage pattern.
import Landing from "./pages/Landing";

const Login = lazy(() => import("./pages/Login"));
const Signup = lazy(() => import("./pages/Signup"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const GenerateAssessment = lazy(() => import("./pages/GenerateAssessment"));
const BuildOwnAssessment = lazy(() => import("./pages/BuildOwnAssessment"));
const Preview = lazy(() => import("./pages/Preview"));
const History = lazy(() => import("./pages/History"));
const AttemptAssessment = lazy(() => import("./pages/AttemptAssessment"));
const AttemptResults = lazy(() => import("./pages/AttemptResults"));
const MyAttempts = lazy(() => import("./pages/MyAttempts"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));
const Profile = lazy(() => import("./pages/Profile"));

const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminStats = lazy(() => import("./pages/admin/AdminStats"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminAssessments = lazy(() => import("./pages/admin/AdminAssessments"));
const AdminModeration = lazy(() => import("./pages/admin/AdminModeration"));
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings"));

export default function App() {
  return (
    <div className="min-h-screen bg-[#f4f6fd]">
      <Navbar />
      <Suspense fallback={<Loader label="Loading..." />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPassword />} />
          <Route path="/verify-email/:token" element={<VerifyEmail />} />
          <Route path="/generate" element={<GenerateAssessment />} />
          <Route path="/build" element={<BuildOwnAssessment />} />
          <Route path="/preview" element={<Preview />} />
          <Route path="/attempt/:slug" element={<AttemptAssessment />} />
          <Route path="/attempt/:slug/leaderboard" element={<Leaderboard />} />
          <Route
            path="/history"
            element={
              <ProtectedRoute>
                <History />
              </ProtectedRoute>
            }
          />
          <Route
            path="/history/:id/results"
            element={
              <ProtectedRoute>
                <AttemptResults />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-attempts"
            element={
              <ProtectedRoute>
                <MyAttempts />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboard />
              </AdminRoute>
            }
          >
            <Route index element={<AdminStats />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="assessments" element={<AdminAssessments />} />
            <Route path="moderation" element={<AdminModeration />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
        </Routes>
      </Suspense>
    </div>
  );
}
