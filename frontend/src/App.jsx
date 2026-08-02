import React, { useState } from 'react';
import LoginPage from './components/LoginPage';
import SignupPage from './components/SignupPage';
import UserDashboard from './components/UserDashboard.jsx';
import AdminDashboard from './components/AdminDashboard';
import './App.css';

export default function App() {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('tm_user')) || null);
  const [token, setToken] = useState(() => localStorage.getItem('tm_token') || '');
  const [currentView, setCurrentView] = useState('login'); // 'login' | 'signup'

  const handleLoginSuccess = (userData, authToken) => {
    setUser(userData);
    setToken(authToken);
    localStorage.setItem('tm_user', JSON.stringify(userData));
    localStorage.setItem('tm_token', authToken);
  };

  const handleLogout = () => {
    setUser(null);
    setToken('');
    localStorage.removeItem('tm_user');
    localStorage.removeItem('tm_token');
    setCurrentView('login');
  };

  // 1. Unauthenticated Views (Login / Signup)
  if (!user) {
    return currentView === 'signup' ? (
      <SignupPage navigateToLogin={() => setCurrentView('login')} />
    ) : (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        navigateToSignup={() => setCurrentView('signup')}
      />
    );
  }

  // 2. Authenticated Views (User Dashboard vs Admin Dashboard)
  return (
    <div className="app-shell">
      <header className="navbar">
        <div className="nav-brand">
          <h1>TicketMind</h1>
          <span className={`role-tag ${user.role}`}>{user.role.toUpperCase()}</span>
        </div>
        <div className="nav-user">
          <span>{user.email}</span>
          <button onClick={handleLogout} className="btn-logout">Logout</button>
        </div>
      </header>

      <main className="main-content">
        {user.role === 'admin' ? (
          <AdminDashboard token={token} />
        ) : (
          <UserDashboard user={user} />
        )}
      </main>
    </div>
  );
}