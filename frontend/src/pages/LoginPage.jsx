import React, { useState } from 'react';
import { api, setToken } from '../api/client';

export default function LoginPage({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      const data =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.register({ email, password, full_name: fullName.trim() });
      setToken(data.accessToken);
      onAuth(data.user);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="card auth-card">
      <h2>{mode === 'login' ? 'Sign In to BloodLink' : 'Create BloodLink Account'}</h2>
      {error && <div className="alert error">{error}</div>}
      <form onSubmit={handleSubmit} className="stack">
        {mode === 'register' && (
          <label>
            Full name
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              minLength={2}
              autoComplete="name"
              required
            />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </label>
        <button type="submit" className="btn primary">
          {mode === 'login' ? 'Sign In' : 'Register'}
        </button>
      </form>
      <button
        type="button"
        className="btn link"
        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
      >
        {mode === 'login' ? 'Need an account? Register' : 'Already registered? Sign In'}
      </button>
    </div>
  );
}
