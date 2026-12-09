import React, { useEffect, useState } from 'react';
import { api, setToken } from './api/client';
import LoginPage from './pages/LoginPage';
import DonorPage from './pages/DonorPage';
import HospitalPage from './pages/HospitalPage';
import BankPage from './pages/BankPage';
import AdminPage from './pages/AdminPage';
import NotificationsPanel from './components/NotificationsPanel';

export default function App(){
  const [user,setUser]=useState(null);const [loading,setLoading]=useState(true);const [passwordError,setPasswordError]=useState('');
  useEffect(()=>{api.me().then(r=>setUser(r.user)).catch(()=>setUser(null)).finally(()=>setLoading(false));},[]);
  function logout(){setToken(null);setUser(null);}
  async function changePassword(e){e.preventDefault();setPasswordError('');try{const fd=new FormData(e.currentTarget);const result=await api.changePassword({current_password:fd.get('current_password'),new_password:fd.get('new_password')});setToken(result.accessToken);setUser(result.user);}catch(err){setPasswordError(err.message);}}
  if(loading)return <div className="container">Loading BloodLink…</div>;
  return <div className="container"><header className="header"><div><h1>BloodLink</h1><span className="muted">Blood requests, donors, and inventory</span></div>{user&&<div className="row"><span className="badge">{user.full_name||user.email} · {user.role.replaceAll('_',' ')}</span><button className="btn" onClick={logout}>Logout</button></div>}</header>
    {!user?<LoginPage onAuth={setUser}/>:user.must_change_password?<main className="password-gate"><form className="card form-card stack" onSubmit={changePassword}><p className="eyebrow">FIRST SIGN IN</p><h2>Change your temporary password</h2><p className="muted">Choose a new password to continue to BloodLink.</p>{passwordError&&<div className="alert error">{passwordError}</div>}<label>Temporary password<input name="current_password" type="password" autoComplete="current-password" required/></label><label>New password<input name="new_password" type="password" minLength="8" autoComplete="new-password" required/></label><button className="btn primary">Save new password</button></form></main>:<main className="stack">{user.role==='DONOR'&&<DonorPage user={user} />}{user.role==='HOSPITAL'&&<HospitalPage/>}{['BLOOD_BANK','BLOOD_BANK_STAFF'].includes(user.role)&&<BankPage/>}{user.role==='ADMIN'&&<AdminPage/>}<NotificationsPanel/></main>}
  </div>;
}
