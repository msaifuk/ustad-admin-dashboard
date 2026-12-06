import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid,
} from 'recharts';
import api from '../utils/api';

// Colours checked with the data-viz validator (light surface): series 1 / 2 + neutral "other".
const C = { primary: '#6353f7', second: '#e8730c', neutral: '#c9ccd6', grid: '#eef0f3', text: '#666', ink: '#1a1a2e' };
const pkr = (n) => 'PKR ' + Math.round(Number(n || 0)).toLocaleString();
const shortDay = (d) => { const x = new Date(`${d}T00:00:00`); return `${x.getDate()} ${x.toLocaleString('en', { month: 'short' })}`; };

function Tile({ label, value, note }) {
  return (
    <div style={s.tile}>
      <div style={s.tileValue}>{value}</div>
      <div style={s.tileLabel}>{label}</div>
      {note ? <div style={s.tileNote}>{note}</div> : null}
    </div>
  );
}

function Card({ title, children, table }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div style={s.card}>
      <div style={s.cardHead}>
        <h3 style={s.cardTitle}>{title}</h3>
        {table ? <button style={s.linkBtn} onClick={() => setShowTable((v) => !v)}>{showTable ? 'Show chart' : 'Show table'}</button> : null}
      </div>
      {showTable && table ? table : children}
    </div>
  );
}

const Tip = ({ active, payload, label, money }) => {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={s.tip}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: p.color, display: 'inline-block' }} />
          <span style={{ color: C.text }}>{p.name}</span>
          <span style={{ marginLeft: 'auto', fontWeight: 600 }}>{money ? pkr(p.value) : p.value}</span>
        </div>
      ))}
    </div>
  );
};

const simpleTable = (cols, rows) => (
  <table style={s.table}>
    <thead><tr>{cols.map(([k, l]) => <th key={k} style={s.th}>{l}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(([k, , f]) => <td key={k} style={s.td}>{f ? f(r[k]) : r[k]}</td>)}</tr>)}</tbody>
  </table>
);

export default function StatsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    api.get('/admin/stats', { params: { days } })
      .then((r) => { if (alive) setData(r.data); })
      .catch((e) => { if (alive && e.response?.status !== 401) setError('Could not load the charts. Press Refresh or try again.'); });
    return () => { alive = false; };
  }, [days]);

  if (error) return <div style={s.error}>{error}</div>;
  if (!data) return <div style={s.muted}>Loading charts…</div>;

  const f = data.funnel;
  const daily = data.daily.map((d) => ({ ...d, label: shortDay(d.day), open: Math.max(0, d.bookings - d.completed - d.cancelled) }));
  const revenue = daily.reduce((a, d) => a + d.revenue, 0);
  const income = daily.reduce((a, d) => a + d.ustad_income, 0);
  const rate = f.booked ? Math.round((f.completed / f.booked) * 100) : 0;

  return (
    <div>
      <div style={s.filterRow}>
        {[7, 30, 90].map((d) => (
          <button key={d} onClick={() => setDays(d)} style={days === d ? s.chipOn : s.chip}>Last {d} days</button>
        ))}
      </div>

      <div style={s.tiles}>
        <Tile label="Bookings" value={f.booked} />
        <Tile label="Completed" value={f.completed} note={`${rate}% of bookings`} />
        <Tile label="Cancelled" value={f.cancelled} note={`${f.cancelled_by_customer} by customer · ${f.no_worker} no worker`} />
        <Tile label="Job value (completed)" value={pkr(revenue)} />
        <Tile label="Ustad income" value={pkr(income)} note="commission minus promo discounts" />
        <Tile label="New customers" value={data.people.new_customers} />
        <Tile label="New workers" value={data.people.new_workers} />
        <Tile label="Workers online now" value={data.people.online_now} />
      </div>

      <Card title="Bookings per day" table={simpleTable([['day', 'Day'], ['bookings', 'Bookings'], ['completed', 'Completed'], ['cancelled', 'Cancelled']], data.daily)}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={daily} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="20%" maxBarSize={36}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.text }} tickLine={false} axisLine={{ stroke: C.grid }} interval="preserveStartEnd" minTickGap={16} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.text }} tickLine={false} axisLine={false} />
            <Tooltip content={<Tip />} cursor={{ fill: 'rgba(99,83,247,0.06)' }} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 12, color: C.text }} />
            <Bar dataKey="completed" name="Completed" stackId="b" fill={C.primary} stroke="#fff" strokeWidth={1} />
            <Bar dataKey="cancelled" name="Cancelled" stackId="b" fill={C.second} stroke="#fff" strokeWidth={1} />
            <Bar dataKey="open" name="Still open" stackId="b" fill={C.neutral} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card title="Ustad income per day (PKR)" table={simpleTable([['day', 'Day'], ['ustad_income', 'Ustad income', pkr], ['revenue', 'Job value', pkr]], data.daily)}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={daily} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barCategoryGap="20%" maxBarSize={36}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.text }} tickLine={false} axisLine={{ stroke: C.grid }} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tick={{ fontSize: 11, fill: C.text }} tickLine={false} axisLine={false} />
            <Tooltip content={<Tip money />} cursor={{ fill: 'rgba(99,83,247,0.06)' }} />
            <Bar dataKey="ustad_income" name="Ustad income" fill={C.primary} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <div style={s.twoCol}>
        <Card title="Bookings by trade" table={simpleTable([['trade', 'Trade'], ['bookings', 'Bookings'], ['completed', 'Completed']], data.by_trade)}>
          {data.by_trade.length === 0 ? <div style={s.muted}>No bookings in this period.</div> : (
            <ResponsiveContainer width="100%" height={Math.max(120, data.by_trade.length * 36 + 30)}>
              <BarChart data={data.by_trade} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }} barCategoryGap="25%" maxBarSize={28}>
                <CartesianGrid stroke={C.grid} horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: C.text }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="trade" width={110} tick={{ fontSize: 12, fill: C.ink }} tickLine={false} axisLine={false} />
                <Tooltip content={<Tip />} cursor={{ fill: 'rgba(99,83,247,0.06)' }} />
                <Bar dataKey="bookings" name="Bookings" fill={C.primary} radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, fill: C.text }} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="Top workers (completed jobs)">
          {data.top_workers.length === 0 ? <div style={s.muted}>No completed jobs in this period.</div>
            : simpleTable([['name', 'Worker'], ['trade', 'Trade'], ['completed', 'Jobs'], ['revenue', 'Job value', pkr], ['rating', 'Rating', (v) => (Number(v) > 0 ? Number(v).toFixed(1) : '-')]], data.top_workers)}
        </Card>
      </div>
    </div>
  );
}

const s = {
  filterRow: { display: 'flex', gap: 8, marginBottom: 16 },
  chip: { padding: '6px 14px', borderRadius: 16, border: '1px solid #d9d5fb', background: '#fff', color: '#6353f7', cursor: 'pointer', fontSize: 13 },
  chipOn: { padding: '6px 14px', borderRadius: 16, border: '1px solid #6353f7', background: '#6353f7', color: '#fff', cursor: 'pointer', fontSize: 13 },
  tiles: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 },
  tile: { background: '#fff', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' },
  tileValue: { fontSize: 24, fontWeight: 700, color: '#1a1a2e' },
  tileLabel: { fontSize: 13, color: '#666', marginTop: 2 },
  tileNote: { fontSize: 11, color: '#999', marginTop: 4 },
  card: { background: '#fff', borderRadius: 12, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 },
  cardHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardTitle: { fontSize: 15, margin: 0, color: '#1a1a2e' },
  linkBtn: { background: 'none', border: 'none', color: '#6353f7', cursor: 'pointer', fontSize: 12 },
  twoCol: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16 },
  tip: { background: '#fff', border: '1px solid #eee', borderRadius: 8, padding: '8px 10px', fontSize: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.08)', minWidth: 150 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { textAlign: 'left', padding: '8px', color: '#888', fontWeight: 600, borderBottom: '1px solid #eee' },
  td: { padding: '8px', borderBottom: '1px solid #f3f3f3', color: '#1a1a2e' },
  muted: { color: '#888', fontSize: 13, padding: 12 },
  error: { background: '#fef2f2', color: '#b91c1c', padding: 12, borderRadius: 8 },
};
