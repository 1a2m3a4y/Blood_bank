import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

export default function InventoryPage() {
  const [units, setUnits] = useState([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    blood_group: 'O-',
    component: 'WHOLE_BLOOD',
    collected_on: new Date().toISOString().slice(0, 10),
    bank_id: 'bank-central-1',
  });

  async function loadUnits() {
    try {
      const res = await api.listUnits();
      setUnits(res.data || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadUnits();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    setError('');
    try {
      await api.addUnit(form);
      await loadUnits();
    } catch (err) {
      setError(err.message);
    }
  }

  async function changeStatus(unit, status) {
    setError('');
    try {
      await api.updateUnit(unit.id, { status, version: unit.version });
      await loadUnits();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="grid">
      <div className="card">
        <h3>Add Blood Unit</h3>
        {error && <div className="alert error">{error}</div>}
        <form onSubmit={handleAdd} className="stack">
          <label>
            Blood Group
            <select
              value={form.blood_group}
              onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
            >
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg}>{bg}</option>
              ))}
            </select>
          </label>
          <label>
            Component
            <select
              value={form.component}
              onChange={(e) => setForm({ ...form, component: e.target.value })}
            >
              <option value="WHOLE_BLOOD">WHOLE_BLOOD</option>
              <option value="RED_CELLS">RED_CELLS</option>
            </select>
          </label>
          <label>
            Collected On
            <input
              type="date"
              value={form.collected_on}
              onChange={(e) => setForm({ ...form, collected_on: e.target.value })}
              required
            />
          </label>
          <label>
            Bank ID
            <input
              value={form.bank_id}
              onChange={(e) => setForm({ ...form, bank_id: e.target.value })}
              required
            />
          </label>
          <button type="submit" className="btn primary">
            Add Unit
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Blood Bank Inventory ({units.length})</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Group</th>
              <th>Status</th>
              <th>Expires</th>
              <th>Ver</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id}>
                <td>{u.blood_group}</td>
                <td>{u.status}</td>
                <td>{String(u.expires_on).slice(0, 10)}</td>
                <td>{u.version}</td>
                <td className="row">
                  {u.status === 'RESERVED' && (
                    <button className="btn" onClick={() => changeStatus(u, 'USED')}>
                      Mark Used
                    </button>
                  )}
                  {u.status === 'AVAILABLE' && (
                    <button className="btn" onClick={() => changeStatus(u, 'DISCARDED')}>
                      Discard
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
