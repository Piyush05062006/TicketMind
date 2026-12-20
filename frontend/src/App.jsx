import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch, BACKEND_URL, setUnauthorizedHandler } from './api';
import { closeSocket } from './socket';
import LoginPage from './components/LoginPage';
import SignupPage from './components/SignupPage';
import RegisterCompanyPage from './components/RegisterCompanyPage';
import UserDashboard from './components/UserDashboard.jsx';
import AdminDashboard from './components/AdminDashboard';
import './App.css';

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = JSON.parse(localStorage.getItem('tm_user'));
    return saved?.company_id ? saved : null; // sessions from before companies existed must sign in again
  });
  const [token, setToken] = useState(() => localStorage.getItem('tm_token') || '');
  // 'login' | 'signup' | 'register'. A company's signup link (?company=code) opens signup.
  const [currentView, setCurrentView] = useState(() =>
    new URLSearchParams(window.location.search).has('company') ? 'signup' : 'login'
  );

  const handleLoginSuccess = (userData, authToken) => {
    setUser(userData);
    setToken(authToken);
    localStorage.setItem('tm_user', JSON.stringify(userData));
    localStorage.setItem('tm_token', authToken);
  };

  const clearSession = useCallback(() => {
    closeSocket();
    setUser(null);
    setToken('');
    localStorage.removeItem('tm_user');
    localStorage.removeItem('tm_token');
    setCurrentView('login');
  }, []);

  // Any 401 (expired / revoked token) drops the user back to login
  useEffect(() => setUnauthorizedHandler(clearSession), [clearSession]);

  const handleLogout = async () => {
    try {
      // Revokes the token server-side (Redis), so a stolen copy stops working too
      await apiFetch(`${BACKEND_URL}/api/auth/logout`, { method: 'POST' });
    } catch { /* already invalid: nothing to revoke */ }
    clearSession();
  };

  if (!user) {
    if (currentView === 'register') {
      return <RegisterCompanyPage navigateToLogin={() => setCurrentView('login')} />;
    }
    return currentView === 'signup' ? (
      <SignupPage navigateToLogin={() => setCurrentView('login')} />
    ) : (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        navigateToSignup={() => setCurrentView('signup')}
        navigateToRegister={() => setCurrentView('register')}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="navbar">
        <div className="nav-brand">
          <h1>TicketMind</h1>
          <span className={`role-tag ${user.role}`}>{user.role.toUpperCase()}</span>
        </div>
        <div className="nav-user">
          <span>{user.company_name} · {user.email}</span>
          <button onClick={handleLogout} className="btn-logout">Logout</button>
        </div>
      </header>

      <main className="main-content">
        {user.role === 'admin' ? (
          <AdminDashboard user={user} />
        ) : (
          <UserDashboard user={user} />
        )}
      </main>
    </div>
  );
}