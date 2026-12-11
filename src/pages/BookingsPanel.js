import React, { useEffect, useState, useCallback } from 'react';
import api from '../utils/api';

const STATUS = {
  bidding: ['Waiting for offers', '#e8730c'],
  scheduled: ['Scheduled', '#6353f7'], pending: ['Waiting for worker', '#b45309'], accepted: ['Accepted', '#2563eb'],
  on_the_way: ['On the way', '#7c3aed'], arrived: ['Arrived', '#0e7490'], in_progress: ['In progress', '#c2410c'],
  completed: ['Completed', '#047857'], cancelled: ['Cancelled', '#b91c1c'],
};
const STEP = {
  booked: 'Booked', assigned: 'Worker assigned', reassigned: 'Passed to another worker', waiting: 'Waiting for a new worker',
  accepted: 'Accepted', on_the_way: 'On the way', arrived: 'Arrived', in_progress: 'Work started', completed: 'Completed', cancelled: 'Cancelled',
};
const TRADES = ['Electrician', 'Plumber', 'Painter', 'Carpenter', 'AC Technician', 'Welder', 'Mechanic', 'General Labor'];
const pkr = (n) => 'PKR ' + Math.round(Number(n || 0)).toLocaleString();
const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '-');

const Badge = ({ status }) => {
  const [label, color] = STATUS[status] || [status, '#666'];
  return <span style={{ ...s.badge, color, backgroundColor: color + '18' }}>{label}</span>;
};

function toCsv(rows) {
  const cols = ['id', 'status', 'kind', 'description', 'budget', 'created_at', 'customer_name', 'customer_phone', 'worker_name', 'service_name', 'trade', 'amount', 'discount', 'promo_code', 'address', 'cancel_reason', 'rating'];
  const esc = (v) => { const x = v == null ? '' : String(v); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

export default function BookingsPanel({ onNotice, onError }) {
  const [filters, setFilters] = useState({ q: '', status: 'all', trade: '', from: '', to: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(null);     // booking id shown in the side panel
  const [detail, setDetail] = useState(null);
  const [chat, setChat] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page };
      Object.entries(applied).forEach(([k, v]) => { if (v) params[k] = v; });
      const res = await api.get('/admin/bookings/search', { params });
      setData(res.data);
    } catch (e) {
      if (e.response?.status !== 401) onError(e.response?.data?.message || 'Could not load bookings.');
    } finally {
      setLoading(false);
    }
  }, [applied, page, onError]);

  useEffect(() => { load(); }, [load]);

  const openBooking = async (id) => {
    setOpen(id); setDetail(null); setChat([]);
    try {
      const [d, m] = await Promise.all([
        api.get(`/admin/bookings/${id}`),
        api.get(`/admin/bookings/${id}/messages`).catch(() => ({ data: { messages: [] } })),
      ]);
      setDetail(d.data); setChat(m.data.messages || []);
    } catch (e) {
      if (e.response?.status !== 401) onError('Could not load this booking.');
    }
  };

  const cancel = async () => {
    const reason = window.prompt(`Cancel booking #${open}? Both the customer and the worker will be told.\nReason:`);
    if (reason === null) return;
    if (!reason.trim()) { onError('Please give a reason.'); return; }
    try {
      await api.post(`/admin/bookings/${open}/cancel`, { reason: reason.trim() });
      onNotice(`Booking #${open} cancelled.`);
      await openBooking(open); await load();
    } catch (e) {
      if (e.response?.status !== 401) onError(e.response?.data?.message || 'Could not cancel.');
    }
  };

  const download = () => {
    const blob = new Blob([toCsv(data.bookings)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `ustad-bookings-page-${data.page}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const search = (e) => { e.preventDefault(); setPage(1); setApplied(filters); };
  const b = detail && detail.booking;

  return (
    <div style={s.wrap}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <form onSubmit={search} style={s.filters}>
          <input style={{ ...s.input, flex: 2, minWidth: 220 }} placeholder="Search: #id, name, phone, address, promo code"
            value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          <select style={s.input} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="all">All statuses</option>
            <option value="active">Active now</option>
            {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select style={s.input} value={filters.trade} onChange={(e) => setFilters({ ...filters, trade: e.target.value })}>
            <option value="">All trades</option>
            {TRADES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <label style={s.dateLbl}>From <input type="date" style={s.input} value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
          <label style={s.dateLbl}>To <input type="date" style={s.input} value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
          <button type="submit" style={s.primary}>Search</button>
          <button type="button" style={s.ghost} onClick={() => { const f = { q: '', status: 'all', trade: '', from: '', to: '' }; setFilters(f); setApplied(f); setPage(1); }}>Clear</button>
        </form>

        {!data ? <div style={s.muted}>Loading…</div> : (
          <div style={s.card}>
            <div style={s.listHead}>
              <span style={s.muted}>{data.total} booking{data.total === 1 ? '' : 's'}{loading ? ' · loading…' : ''}</span>
              {data.bookings.length > 0 && <button style={s.linkBtn} onClick={download}>Download this page (CSV)</button>}
            </div>
            {data.bookings.length === 0 ? <div style={s.muted}>No bookings match.</div> : (
              <table style={s.table}>
                <thead><tr>{['#', 'When', 'Customer', 'Service', 'Worker', 'Amount', 'Status', ''].map((h) => <th key={h} style={s.th}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.bookings.map((r) => (
                    <tr key={r.id} style={{ ...s.tr, background: open === r.id ? '#f5f3ff' : undefined }} onClick={() => openBooking(r.id)}>
                      <td style={s.td}>#{r.id}</td>
                      <td style={s.td}>{when(r.created_at)}{r.scheduled_for ? <div style={s.small}>for {when(r.scheduled_for)}</div> : null}</td>
                      <td style={s.td}>{r.customer_name}<div style={s.small}>{r.customer_phone}</div></td>
                      <td style={s.td}>{r.kind === 'custom' ? 'Custom job' : r.service_name}<div style={s.small}>{r.trade}</div>{r.kind === 'custom' && r.description ? <div style={s.small} title={r.description}>{String(r.description).slice(0, 60)}</div> : null}</td>
                      <td style={s.td}>{r.worker_name || <span style={s.small}>none</span>}</td>
                      <td style={s.td}>{pkr(r.amount - (r.discount || 0))}{Number(r.discount) > 0 ? <div style={s.small}>{r.promo_code} −{pkr(r.discount)}</div> : null}</td>
                      <td style={s.td}><Badge status={r.status} />{r.rating ? <div style={s.small}>{'★'.repeat(r.rating)}</div> : null}</td>
                      <td style={s.td}>{r.messages > 0 ? <span title="chat messages">💬 {r.messages}</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.pages > 1 && (
              <div style={s.pager}>
                <button style={s.ghost} disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
                <span style={s.muted}>Page {data.page} of {data.pages}</span>
                <button style={s.ghost} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Older ›</button>
              </div>
            )}
          </div>
        )}
      </div>

      {open && (
        <div style={s.side}>
          <div style={s.sideHead}>
            <h3 style={{ margin: 0 }}>Booking #{open}</h3>
            <button style={s.linkBtn} onClick={() => setOpen(null)}>Close ✕</button>
          </div>
          {!b ? <div style={s.muted}>Loading…</div> : (
            <>
              <div style={{ marginBottom: 10 }}><Badge status={b.status} /> {b.cancelled_by ? <span style={s.small}>by {b.cancelled_by}{b.cancel_reason ? `: ${b.cancel_reason}` : ''}</span> : null}</div>
              <Row k="Service" v={`${b.kind === 'custom' ? 'Custom job' : b.service_name} (${b.trade})`} />
              {b.kind === 'custom' && <Row k="Customer's description" v={b.description} />}
              {b.kind === 'custom' && <Row k="Budget" v={`Rs ${Number(b.budget || 0).toLocaleString()}`} />}
              <Row k="Customer" v={`${b.customer_name} · ${b.customer_phone}`} />
              <Row k="Worker" v={b.worker_name ? `${b.worker_name} · ${b.worker_phone}` : 'none'} />
              {detail.declined_by.length > 0 && <Row k="Declined by" v={detail.declined_by.join(', ')} />}
              <Row k="Address" v={b.address} />
              {b.notes && <Row k="Notes" v={b.notes} />}
              {b.scheduled_for && <Row k="Booked for" v={when(b.scheduled_for)} />}
              <Row k="Price" v={pkr(b.amount)} />
              {Number(b.discount) > 0 && <Row k="Promo" v={`${b.promo_code || ''} −${pkr(b.discount)} (Ustad pays)`} />}
              {b.commission != null && <Row k="Commission" v={`${pkr(b.commission)} · worker keeps ${pkr(b.net_amount)}`} />}
              {b.rating && <Row k="Rating" v={`${'★'.repeat(b.rating)}${b.review ? ` "${b.review}"` : ''}${b.review_hidden ? ' (hidden)' : ''}`} />}

              <h4 style={s.h4}>Timeline</h4>
              {detail.timeline.map((x, i) => (
                <div key={i} style={s.step}><span style={s.dot} /><span>{STEP[x.type] || x.type}{x.by ? ` (${x.by})` : ''}</span><span style={s.small}>{when(x.at)}</span></div>
              ))}

              <h4 style={s.h4}>Chat ({chat.length})</h4>
              {chat.length === 0 ? <div style={s.small}>No messages.</div> : (
                <div style={s.chat}>
                  {chat.map((m) => (
                    <div key={m.id} style={{ ...s.msg, alignSelf: m.sender_role === 'customer' ? 'flex-start' : 'flex-end', background: m.sender_role === 'customer' ? '#f3f4f6' : '#ede9fe' }}>
                      <div style={s.small}>{m.sender_name || m.sender_role} · {when(m.created_at)}</div>
                      <div>{m.body}</div>
                    </div>
                  ))}
                </div>
              )}
              {['bidding', 'scheduled', 'pending', 'accepted', 'on_the_way', 'arrived', 'in_progress'].includes(b.status) && (
                <button style={{ ...s.danger, marginTop: 16 }} onClick={cancel}>Cancel this booking</button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const Row = ({ k, v }) => (
  <div style={{ display: 'flex', gap: 8, padding: '4px 0', fontSize: 13 }}>
    <span style={{ width: 100, color: '#888', flexShrink: 0 }}>{k}</span><span style={{ color: '#1a1a2e', wordBreak: 'break-word' }}>{v}</span>
  </div>
);

const s = {
  wrap: { display: 'flex', gap: 16, alignItems: 'flex-start' },
  filters: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' },
  input: { padding: '8px 10px', borderRadius: 8, border: '1px solid #ddd', fontSize: 13, background: '#fff' },
  dateLbl: { fontSize: 12, color: '#666', display: 'flex', alignItems: 'center', gap: 4 },
  primary: { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#6353f7', color: '#fff', cursor: 'pointer', fontWeight: 600 },
  ghost: { padding: '8px 14px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', cursor: 'pointer' },
  danger: { padding: '8px 14px', borderRadius: 8, border: '1px solid #ef4444', background: '#fff', color: '#ef4444', cursor: 'pointer', fontWeight: 600 },
  linkBtn: { background: 'none', border: 'none', color: '#6353f7', cursor: 'pointer', fontSize: 13 },
  card: { background: '#fff', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' },
  listHead: { display: 'flex', justifyContent: 'space-between', marginBottom: 8 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { textAlign: 'left', padding: 8, color: '#888', fontWeight: 600, borderBottom: '1px solid #eee' },
  tr: { cursor: 'pointer' },
  td: { padding: 8, borderBottom: '1px solid #f3f3f3', verticalAlign: 'top' },
  small: { fontSize: 11, color: '#888' },
  badge: { padding: '3px 8px', borderRadius: 12, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' },
  pager: { display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 12 },
  muted: { color: '#888', fontSize: 13, padding: 8 },
  side: { width: 380, flexShrink: 0, background: '#fff', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', position: 'sticky', top: 16, maxHeight: '90vh', overflow: 'auto' },
  sideHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  h4: { margin: '16px 0 6px', fontSize: 13, color: '#888', textTransform: 'uppercase' },
  step: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '3px 0' },
  dot: { width: 8, height: 8, borderRadius: 4, background: '#c7c2fb', flexShrink: 0 },
  chat: { display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflow: 'auto' },
  msg: { borderRadius: 10, padding: '6px 10px', fontSize: 13, maxWidth: '85%' },
};
