import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

export default function NotificationsPanel() {
  const [items, setItems] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    try {
      setError('');
      const res = await api.listNotifications();
      setItems(res.data || []);
      setIsOpen((res.data || []).length > 0);
    } catch (err) {
      setError(err.message || 'Could not load notifications.');
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function markRead(id) {
    try {
      setError('');
      await api.markNotificationRead(id);
      await load();
    } catch (err) {
      setError(err.message || 'Could not update this notification.');
    }
  }

  const unreadCount = items.filter((item) => !item.read_at).length;

  return (
    <details className="card notifications-panel" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary className="simple-summary">
        <span><strong>Notifications</strong><span className="badge">{unreadCount} unread</span></span>
        <span className="summary-action">{isOpen ? 'Hide' : items.length ? `View ${items.length}` : 'View'}</span>
      </summary>
      <div className="notification-content">
        {error && <div className="alert error" role="alert">{error}</div>}
        <div className="row space-between"><p className="muted">Updates about requests and activity.</p><button className="btn" onClick={load}>Refresh</button></div>
        {items.length === 0 ? <p className="muted">No notifications yet.</p> : (
          <ul className="list">
            {items.map((notification) => <li key={notification.id} className="list-item">
              <div><strong>{notification.subject}</strong><div className="muted">{notification.body}</div></div>
              {!notification.read_at && <button className="btn" onClick={() => markRead(notification.id)}>Mark read</button>}
            </li>)}
          </ul>
        )}
      </div>
    </details>
  );
}
