import React, { useEffect, useState } from 'react';

export default function ActionDialog({ dialog, onClose }) {
  const [values, setValues] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setValues(dialog?.initialValues || {});
    setError('');
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, busy, onClose]);

  if (!dialog) return null;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await dialog.onConfirm(values);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not complete this action. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="action-dialog" role="dialog" aria-modal="true" aria-labelledby="action-dialog-title">
        <div className="section-heading">
          <div><p className="eyebrow">{dialog.eyebrow || 'CONFIRM ACTION'}</p><h2 id="action-dialog-title">{dialog.title}</h2></div>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Close</button>
        </div>
        {dialog.description && <p className="muted">{dialog.description}</p>}
        <form className="form-grid" onSubmit={submit}>
          {(dialog.fields || []).map((field) => (
            <label className={field.wide ? 'form-wide' : ''} key={field.name}>
              {field.label}
              {field.type === 'textarea' ? (
                <textarea required={field.required} maxLength={field.maxLength} value={values[field.name] ?? ''} placeholder={field.placeholder || ''} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />
              ) : field.type === 'select' ? (
                <select required={field.required} value={values[field.name] ?? ''} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}>
                  {(field.options || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              ) : (
                <input type={field.type || 'text'} required={field.required} minLength={field.minLength} maxLength={field.maxLength} min={field.min} value={values[field.name] ?? ''} placeholder={field.placeholder || ''} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />
              )}
            </label>
          ))}
          {error && <div className="alert error form-wide" role="alert">{error}</div>}
          <div className="row form-wide dialog-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className={`btn ${dialog.danger ? 'danger' : 'primary'}`} disabled={busy}>{busy ? 'Saving…' : dialog.confirmLabel || 'Save'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
