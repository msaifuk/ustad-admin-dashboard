import React, { useState, useEffect } from 'react';
import api from '../utils/api';
import BookingsPanel from './BookingsPanel';
import StatsPanel from './StatsPanel';

export default function Dashboard({ onLogout }) {
  const [stats, setStats] = useState({
    totalWorkers: 0,
    totalCustomers: 0,
    totalBookings: 0,
    completedBookings: 0,
    pendingBookings: 0,
    totalRevenue: 0,
    awaitingApproval: 0,
  });
  const [bookings, setBookings] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [commissions, setCommissions] = useState(null); // null = server has no commission data
  const [historyFor, setHistoryFor] = useState(null);   // the worker whose payments are open
  const [history, setHistory] = useState([]);
  const [resetRole, setResetRole] = useState('worker');
  const [resetPhone, setResetPhone] = useState('');
  const [resetResult, setResetResult] = useState(null); // { code, name, role, expiresInMinutes }
  const [resetBusy, setResetBusy] = useState(false);
  const [services, setServices] = useState(null); // null = server has no services admin yet
  const [docsFor, setDocsFor] = useState(null);     // worker whose ID photos are open
  const [docImages, setDocImages] = useState([]);   // [{ kind, url, uploaded_at }]
  const [docsLoading, setDocsLoading] = useState(false);
  const [trades, setTrades] = useState([]);
  const [tab, setTab] = useState('overview'); // overview | bookings | charts
  const [crashes, setCrashes] = useState(null); // null = server has no error reports yet
  const [crashFilter, setCrashFilter] = useState('open');
  const [promos, setPromos] = useState(null); // null = server has no promo admin yet
  const [promoScope, setPromoScope] = useState('public');
  const [newPromo, setNewPromo] = useState({ code: '', kind: 'percent', value: '', max_discount: '', min_amount: '', per_customer_limit: '1', total_limit: '', ends_at: '', first_booking_only: false, description: '' });
  const [reviews, setReviews] = useState(null); // null = server has no reviews admin yet
  const [reviewFilter, setReviewFilter] = useState('written');
  const [newService, setNewService] = useState({ name: '', category: '', fixed_price: '', duration_minutes: '60', description: '' });

  useEffect(() => { loadCrashes(crashFilter); }, [crashFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadPromos(promoScope); }, [promoScope]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadReviews(reviewFilter); }, [reviewFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchData();
  }, []);

  // A worker asked to change trades: approve or reject.
  const decideTrades = async (worker, decision) => {
    if (!window.confirm(`${decision === 'approve' ? 'Approve' : 'Reject'} ${worker.name}: ${worker.requested_trades.join(', ')}?`)) return;
    try {
      await api.post(`/admin/trade-requests/${worker.request_id}/${decision}`);
      fetchData();
    } catch (e) {
      alert(e.response?.data?.message || 'Could not save');
    }
  };

  const fetchData = async () => {
    setError('');
    try {
      const [bookingsRes, workersRes, customersRes, commissionsRes, servicesRes] = await Promise.all([
        api.get('/admin/bookings'),
        api.get('/admin/workers'),
        api.get('/admin/customers'),
        // Commissions are extra: if they fail, the rest of the dashboard still loads.
        api.get('/admin/commissions').catch(() => null),
        api.get('/admin/services').catch(() => null),
      ]);

      const allBookings = bookingsRes.data.bookings;
      const allWorkers = workersRes.data.workers;
      const allCustomers = customersRes.data.customers;

      const completed = allBookings.filter(b => b.status === 'completed');
      const pending = allBookings.filter(b => b.status === 'pending');
      const revenue = completed.reduce((sum, b) => sum + parseFloat(b.amount || 0), 0);

      setStats({
        totalWorkers: allWorkers.length,
        totalCustomers: allCustomers.length,
        totalBookings: allBookings.length,
        completedBookings: completed.length,
        pendingBookings: pending.length,
        totalRevenue: revenue,
        awaitingApproval: allWorkers.filter(
          w => !w.is_verified && (w.account_status || 'active') === 'active'
        ).length,
      });

      loadReviews(reviewFilter);
      loadPromos(promoScope);
      loadCrashes(crashFilter);
      setBookings(allBookings.slice(0, 10));
      setWorkers(allWorkers);
      const cd = commissionsRes && commissionsRes.data;
      setCommissions(cd && cd.totals && Array.isArray(cd.workers) ? cd : null);
      const sd = servicesRes && servicesRes.data;
      if (sd && Array.isArray(sd.services)) {
        setServices(sd.services);
        setTrades(sd.trades || []);
      } else {
        setServices(null);
      }
    } catch (error) {
      // A 401 is handled globally in api.js (sends the user back to login).
      if (error.response?.status !== 401) {
        setError('Could not load data. Check your connection and press Refresh.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Verify / suspend / ban / reinstate a worker. Each one asks first,
  // suspend and ban also ask for a reason the worker will see.
  const act = async (worker, kind) => {
    let url, body, question;
    if (kind === 'verify') {
      url = `/admin/workers/${worker.id}/verify`; body = { verified: true };
      question = `Verify ${worker.name}? They will be able to go online and get jobs.`;
    } else if (kind === 'unverify') {
      url = `/admin/workers/${worker.id}/verify`; body = { verified: false };
      question = `Remove verification from ${worker.name}? They will be taken offline.`;
    } else if (kind === 'reinstate') {
      url = `/admin/workers/${worker.id}/status`; body = { status: 'active' };
      question = `Reinstate ${worker.name}?`;
    } else {
      const status = kind === 'ban' ? 'banned' : 'suspended';
      const reason = window.prompt(
        `${kind === 'ban' ? 'Ban' : 'Suspend'} ${worker.name}.\n` +
        `Reason (the worker will see it, max 200 characters):`
      );
      if (reason === null) return; // cancelled
      url = `/admin/workers/${worker.id}/status`; body = { status, reason };
      question = null;
    }
    if (question && !window.confirm(question)) return;

    setBusyId(worker.id); setError(''); setNotice('');
    try {
      const res = await api.put(url, body);
      if (res.data.activeJobs > 0) {
        setNotice(
          `${worker.name} still has ${res.data.activeJobs} active job(s). ` +
          `Check Recent Bookings and sort them out.`
        );
      }
      await fetchData();
    } catch (err) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Action failed. Check your connection and try again.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const pkr = (n) => 'PKR ' + Number(n || 0).toLocaleString();

  const loadHistory = async (worker) => {
    try {
      const res = await api.get(`/admin/workers/${worker.id}/settlements`);
      setHistoryFor(worker);
      setHistory(res.data.payments);
    } catch (err) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Could not load payments.');
      }
    }
  };

  // Record money a worker handed over (their commission on cash jobs).
  // Ustad sends money to a worker (promo discounts made Ustad owe them).
  const payWorker = async (w) => {
    const amountText = window.prompt(`Ustad owes ${w.name} ${pkr(-w.owed)}.\nHow much did you send? (PKR)`, String(-w.owed));
    if (amountText === null) return;
    const amount = amountText.trim();
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setNotice(''); setError('Enter the amount as a number, for example 500.'); return;
    }
    const method = window.prompt('How did you send it? Type one: cash, jazzcash, easypaisa, bank or other', 'jazzcash');
    if (method === null) return;
    const note = window.prompt('Note (optional, for example a transaction number):', '');
    if (note === null) return;
    setBusyId(w.id); setError(''); setNotice('');
    try {
      await api.post(`/admin/workers/${w.id}/settlements`, { amount, method: method.trim().toLowerCase() || 'cash', note, direction: 'out' });
      setNotice(`Recorded ${pkr(amount)} paid to ${w.name}.`);
      await fetchData();
      if (historyFor && historyFor.id === w.id) await loadHistory(w);
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not record the payout. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const recordPayment = async (w) => {
    const amountText = window.prompt(
      `${w.name} owes ${pkr(w.owed)}.\nHow much did they pay? (PKR)`,
      String(w.owed)
    );
    if (amountText === null) return;
    const amount = amountText.trim();
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setNotice('');
      setError('Enter the amount as a number, for example 500.');
      return;
    }
    const method = window.prompt(
      'How did they pay? Type one: cash, jazzcash, easypaisa, bank or other', 'cash'
    );
    if (method === null) return;
    const note = window.prompt('Note (optional, for example a transaction number):', '');
    if (note === null) return;

    setBusyId(w.id); setError(''); setNotice('');
    try {
      await api.post(`/admin/workers/${w.id}/settlements`, {
        amount, method: method.trim().toLowerCase() || 'cash', note,
      });
      setNotice(`Recorded ${pkr(amount)} from ${w.name}.`);
      await fetchData();
      if (historyFor && historyFor.id === w.id) await loadHistory(w);
    } catch (err) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Could not record the payment. Try again.');
      }
    } finally {
      setBusyId(null);
    }
  };

  // Undo a payment entered by mistake. The record stays, marked as voided.
  const voidPayment = async (payment) => {
    const reason = window.prompt(
      `Void the ${pkr(payment.amount)} payment?\nThe worker will owe it again. Reason:`
    );
    if (reason === null) return;
    if (!reason.trim()) { setNotice(''); setError('Please give a reason to void a payment.'); return; }
    setBusyId(historyFor.id); setError(''); setNotice('');
    try {
      await api.post(`/admin/settlements/${payment.id}/void`, { reason });
      setNotice('Payment voided.');
      await fetchData();
      await loadHistory(historyFor);
    } catch (err) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Could not void the payment. Try again.');
      }
    } finally {
      setBusyId(null);
    }
  };

  // Support-assisted password reset: check the caller's identity first, then read them the code.
  const createResetCode = async (e) => {
    e.preventDefault();
    setError(''); setNotice(''); setResetResult(null);
    if (!resetPhone.trim()) { setError('Enter the phone number of the account.'); return; }
    setResetBusy(true);
    try {
      const res = await api.post('/admin/password-reset', { role: resetRole, phone: resetPhone.trim() });
      setResetResult(res.data);
    } catch (err) {
      if (err.response?.status !== 401) {
        setError(err.response?.data?.message || 'Could not create a reset code.');
      }
    } finally {
      setResetBusy(false);
    }
  };

  // ---- Worker ID photos (admin-only; fetched with the admin token, shown as local blob URLs) ----
  const DOC_LABELS = { cnic_front: 'CNIC front', cnic_back: 'CNIC back', selfie: 'Selfie' };
  const closeDocs = () => {
    docImages.forEach((d) => d.url && URL.revokeObjectURL(d.url));
    setDocImages([]);
    setDocsFor(null);
  };
  const openDocs = async (worker) => {
    closeDocs();
    setDocsFor(worker);
    setError('');
    setDocsLoading(true);
    try {
      const list = await api.get(`/admin/workers/${worker.id}/documents`);
      const images = await Promise.all(list.data.documents.map(async (d) => {
        const img = await api.get(`/admin/documents/${d.id}`, { responseType: 'blob', timeout: 30000 });
        return { kind: d.kind, uploaded_at: d.uploaded_at, url: URL.createObjectURL(img.data) };
      }));
      setDocImages(images);
    } catch (err) {
      if (err.response?.status !== 401) setError('Could not load the ID photos.');
    } finally {
      setDocsLoading(false);
    }
  };

  // ---- Services and prices ----
  // Crash and error reports from the apps and the server.
  const loadCrashes = async (status) => {
    try {
      const res = await api.get('/admin/errors', { params: { status } });
      setCrashes(Array.isArray(res.data.errors) ? res.data : null);
    } catch (err) {
      if (err.response?.status === 404) setCrashes(null);
    }
  };

  const toggleCrash = async (c) => {
    setBusyId('err' + c.id); setError(''); setNotice('');
    try {
      await api.put(`/admin/errors/${c.id}`, { resolved: !c.resolved });
      setNotice(c.resolved ? 'Reopened.' : 'Marked as fixed. It reopens by itself if it happens again.');
      await loadCrashes(crashFilter);
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not update.');
    } finally {
      setBusyId(null);
    }
  };

  // Promo codes (public ones you create, and personal welcome/referral codes).
  const loadPromos = async (scope) => {
    try {
      const res = await api.get('/admin/promos', { params: { scope } });
      setPromos(Array.isArray(res.data.promos) ? res.data : null);
    } catch (err) {
      if (err.response?.status === 404) setPromos(null);
    }
  };

  const createPromo = async (e) => {
    e.preventDefault();
    const p = newPromo;
    const body = {
      code: p.code, kind: p.kind, value: p.value,
      max_discount: p.max_discount || null, min_amount: p.min_amount || 0,
      per_customer_limit: p.per_customer_limit || 1, total_limit: p.total_limit || null,
      first_booking_only: !!p.first_booking_only, description: p.description || null,
      ends_at: p.ends_at ? new Date(`${p.ends_at}T23:59:59+05:00`).toISOString() : null,
    };
    setBusyId('promo-new'); setError(''); setNotice('');
    try {
      const res = await api.post('/admin/promos', body);
      setNotice(`Promo code ${res.data.promo.code} created.`);
      setNewPromo({ code: '', kind: 'percent', value: '', max_discount: '', min_amount: '', per_customer_limit: '1', total_limit: '', ends_at: '', first_booking_only: false, description: '' });
      await loadPromos(promoScope);
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not create the promo code.');
    } finally {
      setBusyId(null);
    }
  };

  const togglePromo = async (p) => {
    if (p.is_active && !window.confirm(`Turn off ${p.code}? Customers will not be able to use it any more.`)) return;
    setBusyId('promo' + p.id); setError(''); setNotice('');
    try {
      await api.put(`/admin/promos/${p.id}`, { is_active: !p.is_active });
      setNotice(p.is_active ? `${p.code} turned off.` : `${p.code} turned on.`);
      await loadPromos(promoScope);
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not change the promo code.');
    } finally {
      setBusyId(null);
    }
  };

  const promoValue = (p) => (p.kind === 'percent'
    ? `${Number(p.value)}%${p.max_discount ? ` (max ${pkr(p.max_discount)})` : ''}`
    : pkr(p.value));

  // Reviews customers wrote. Hiding removes the text from the apps; the stars still count.
  const loadReviews = async (filter) => {
    try {
      const res = await api.get('/admin/reviews', { params: { filter } });
      setReviews(Array.isArray(res.data.reviews) ? res.data.reviews : null);
    } catch (err) {
      if (err.response?.status === 404) setReviews(null);
    }
  };

  const toggleReview = async (r) => {
    const hide = !r.hidden;
    if (hide && !window.confirm(`Hide this review of ${r.worker_name}? The stars still count, but nobody will see the text.`)) return;
    setBusyId('rev' + r.id); setError(''); setNotice('');
    try {
      await api.put(`/admin/reviews/${r.id}`, { hidden: hide });
      setNotice(hide ? 'Review hidden.' : 'Review visible again.');
      await loadReviews(reviewFilter);
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not change the review.');
    } finally {
      setBusyId(null);
    }
  };

  const saveService = async (s, changes, doneMsg) => {
    setBusyId('svc' + s.id); setError(''); setNotice('');
    try {
      await api.put(`/admin/services/${s.id}`, changes);
      setNotice(doneMsg);
      await fetchData();
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not save the service.');
    } finally {
      setBusyId(null);
    }
  };

  const changePrice = (s) => {
    const v = window.prompt(`New price for "${s.name}" (PKR). Bookings already made keep their old price.`, String(Number(s.fixed_price)));
    if (v === null) return;
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(v.trim()) || Number(v) <= 0) { setNotice(''); setError('Enter the price as a number, for example 1500.'); return; }
    saveService(s, { fixed_price: v.trim() }, `${s.name}: price is now PKR ${Number(v).toLocaleString()}.`);
  };

  const editService = (s) => {
    const name = window.prompt('Service name:', s.name);
    if (name === null) return;
    const description = window.prompt('Short description (optional):', s.description || '');
    if (description === null) return;
    const minutes = window.prompt('How long it usually takes (minutes):', String(s.duration_minutes || 60));
    if (minutes === null) return;
    if (!/^\d{1,4}$/.test(minutes.trim())) { setNotice(''); setError('Minutes must be a whole number, for example 60.'); return; }
    saveService(s, { name, description, duration_minutes: Number(minutes) }, `${name.trim()} updated.`);
  };

  const toggleService = (s) => {
    if (s.is_active && !window.confirm(`Hide "${s.name}"? Customers will no longer see or book it. Past bookings are kept.`)) return;
    saveService(s, { is_active: !s.is_active }, s.is_active ? `${s.name} is hidden.` : `${s.name} is visible again.`);
  };

  const addService = async (e) => {
    e.preventDefault();
    setError(''); setNotice('');
    const n = newService;
    if (!n.name.trim() || !n.category || !n.fixed_price) { setError('Fill in name, category and price.'); return; }
    setBusyId('svc-new');
    try {
      await api.post('/admin/services', {
        name: n.name, category: n.category, fixed_price: String(n.fixed_price).trim(),
        duration_minutes: Number(n.duration_minutes), description: n.description,
      });
      setNotice(`${n.name.trim()} added.`);
      setNewService({ name: '', category: '', fixed_price: '', duration_minutes: '60', description: '' });
      await fetchData();
    } catch (err) {
      if (err.response?.status !== 401) setError(err.response?.data?.message || 'Could not add the service.');
    } finally {
      setBusyId(null);
    }
  };

  const commissionBadge = (w) => {
    if (w.blocked) return { text: 'Over limit: no new jobs', bg: '#ef444420', color: '#ef4444' };
    if (w.owed > 0) return { text: 'Owes', bg: '#f59e0b20', color: '#b45309' };
    if (w.owed < 0) return { text: 'Ustad owes worker', bg: '#6353f720', color: '#6353f7' };
    return { text: 'Settled', bg: '#10b98120', color: '#10b981' };
  };

  const accountBadge = (w) => {
    const st = w.account_status || 'active';
    if (st === 'banned') return { text: 'Banned', bg: '#ef444420', color: '#ef4444' };
    if (st === 'suspended') return { text: 'Suspended', bg: '#f9731620', color: '#f97316' };
    if (!w.is_verified) return { text: 'Pending approval', bg: '#f59e0b20', color: '#b45309' };
    return { text: 'Verified', bg: '#10b98120', color: '#10b981' };
  };

  const STATUS_COLORS = {
    pending: '#f59e0b',
    accepted: '#3b82f6',
    on_the_way: '#8b5cf6',
    arrived: '#06b6d4',
    in_progress: '#f97316',
    completed: '#10b981',
    cancelled: '#ef4444',
  };

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <div style={styles.spinner}></div>
        <p>Loading Ustad Dashboard...</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>

      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.logo}>اُستاد</h1>
          <p style={styles.subtitle}>Admin Dashboard</p>
        </div>
        <div style={styles.headerRight}>
          <span style={styles.liveIndicator}>🟢 Live</span>
          <button style={styles.refreshBtn} onClick={fetchData}>
            🔄 Refresh
          </button>
          <button style={styles.logoutBtn} onClick={onLogout}>
            Logout
          </button>
        </div>
      </div>

      {error && <div style={styles.errorBox}>{error}</div>}
      {notice && <div style={styles.noticeBox}>{notice}</div>}

      {/* Tabs */}
      <div style={styles.tabBar}>
        {[['overview', '📊 Overview'], ['bookings', '📋 Bookings'], ['charts', '📈 Charts']].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} style={tab === k ? styles.tabOn : styles.tab}>{label}</button>
        ))}
      </div>
      {tab === 'bookings' && <BookingsPanel onNotice={setNotice} onError={setError} />}
      {tab === 'charts' && <StatsPanel />}

      <div style={{ display: tab === 'overview' ? 'block' : 'none' }}>

      {/* Stats Grid */}
      <div style={styles.statsGrid}>
        <div style={styles.statCard}>
          <div style={styles.statIcon}>👷</div>
          <div style={styles.statNumber}>{stats.totalWorkers}</div>
          <div style={styles.statLabel}>Total Workers</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statIcon}>👥</div>
          <div style={styles.statNumber}>{stats.totalCustomers}</div>
          <div style={styles.statLabel}>Total Customers</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statIcon}>📋</div>
          <div style={styles.statNumber}>{stats.totalBookings}</div>
          <div style={styles.statLabel}>Total Bookings</div>
        </div>
        <div style={{ ...styles.statCard, borderTop: '4px solid #10b981' }}>
          <div style={styles.statIcon}>✅</div>
          <div style={{ ...styles.statNumber, color: '#10b981' }}>
            {stats.completedBookings}
          </div>
          <div style={styles.statLabel}>Completed</div>
        </div>
        <div style={{ ...styles.statCard, borderTop: '4px solid #b45309' }}>
          <div style={styles.statIcon}>📝</div>
          <div style={{ ...styles.statNumber, color: '#b45309' }}>
            {stats.awaitingApproval}
          </div>
          <div style={styles.statLabel}>Awaiting approval</div>
        </div>
        <div style={{ ...styles.statCard, borderTop: '4px solid #f59e0b' }}>
          <div style={styles.statIcon}>⏳</div>
          <div style={{ ...styles.statNumber, color: '#f59e0b' }}>
            {stats.pendingBookings}
          </div>
          <div style={styles.statLabel}>Pending</div>
        </div>
        <div style={{ ...styles.statCard, borderTop: '4px solid #6353f7' }}>
          <div style={styles.statIcon}>💰</div>
          <div style={{ ...styles.statNumber, color: '#6353f7' }}>
            PKR {Math.round(stats.totalRevenue).toLocaleString()}
          </div>
          <div style={styles.statLabel}>Total Revenue</div>
        </div>
        {commissions && (
          <div style={{ ...styles.statCard, borderTop: '4px solid #ef4444' }}>
            <div style={styles.statIcon}>💵</div>
            <div style={{ ...styles.statNumber, color: '#ef4444' }}>
              {pkr(Math.round(commissions.totals.owed))}
            </div>
            <div style={styles.statLabel}>Owed to Ustad</div>
          </div>
        )}
        {commissions && (
          <div style={{ ...styles.statCard, borderTop: '4px solid #10b981' }}>
            <div style={styles.statIcon}>🏦</div>
            <div style={{ ...styles.statNumber, color: '#10b981' }}>
              {pkr(Math.round(commissions.totals.collected))}
            </div>
            <div style={styles.statLabel}>Collected</div>
          </div>
        )}
      </div>

      <div style={styles.mainGrid}>

        {/* Workers: approvals and account control */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>👷 Workers</h2>
          <table style={styles.table}>
            <thead>
              <tr style={styles.tableHeader}>
                <th style={styles.th}>Name</th>
                <th style={styles.th}>Trade</th>
                <th style={styles.th}>Level</th>
                <th style={styles.th}>Jobs</th>
                <th style={styles.th}>Rating</th>
                <th style={styles.th}>Online</th>
                <th style={styles.th}>Account</th>
                <th style={styles.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((worker) => {
                const badge = accountBadge(worker);
                const st = worker.account_status || 'active';
                const busy = busyId === worker.id;
                return (
                  <tr key={worker.id} style={styles.tableRow}>
                    <td style={styles.td}>
                      <div>{worker.name}</div>
                      <div style={styles.muted}>
                        {worker.phone}
                        {worker.cnic_last4 ? ` · CNIC ending ${worker.cnic_last4}` : ''}
                      </div>
                      {worker.documents !== undefined && (
                        <button style={styles.linkBtn} onClick={() => openDocs(worker)}>
                          🪪 ID photos {worker.documents}/3
                        </button>
                      )}
                    </td>
                    <td style={styles.td}>
                      <div>{(worker.trades || [worker.trade]).join(', ')}</div>
                      {worker.chosen_services > 0 && <div style={styles.muted}>{worker.chosen_services} chosen services</div>}
                      {worker.requested_trades && (
                        <div style={{ marginTop: 6, padding: 6, background: '#fffbeb', borderRadius: 6 }}>
                          <div style={styles.muted}>Wants: <b>{worker.requested_trades.join(', ')}</b></div>
                          <button disabled={busy} style={styles.verifyBtn} onClick={() => decideTrades(worker, 'approve')}>Approve</button>{' '}
                          <button disabled={busy} style={styles.ghostBtn} onClick={() => decideTrades(worker, 'reject')}>Reject</button>
                        </div>
                      )}
                    </td>
                    <td style={styles.td}>
                      <span style={styles.levelBadge}>{worker.level}</span>
                    </td>
                    <td style={styles.td}>{worker.total_jobs}</td>
                    <td style={styles.td}>⭐ {parseFloat(worker.rating || 0).toFixed(1)}</td>
                    <td style={styles.td}>
                      <span style={{
                        ...styles.badge,
                        backgroundColor: worker.is_online ? '#10b98120' : '#6b728020',
                        color: worker.is_online ? '#10b981' : '#6b7280',
                      }}>
                        {worker.is_online ? '🟢 Online' : '🔴 Offline'}
                      </span>
                    </td>
                    <td style={styles.td}>
                      <span
                        title={worker.status_reason || ''}
                        style={{ ...styles.badge, backgroundColor: badge.bg, color: badge.color }}
                      >
                        {badge.text}
                      </span>
                      {worker.active_jobs > 0 && (
                        <div style={styles.muted}>{worker.active_jobs} active job(s)</div>
                      )}
                    </td>
                    <td style={styles.td}>
                      <div style={styles.actionRow}>
                        {!worker.is_verified && st === 'active' && (
                          <button disabled={busy} style={styles.verifyBtn}
                            onClick={() => act(worker, 'verify')}>Verify</button>
                        )}
                        {worker.is_verified && st === 'active' && (
                          <button disabled={busy} style={styles.ghostBtn}
                            onClick={() => act(worker, 'unverify')}>Unverify</button>
                        )}
                        {st === 'active' && (
                          <button disabled={busy} style={styles.warnBtn}
                            onClick={() => act(worker, 'suspend')}>Suspend</button>
                        )}
                        {st === 'active' && (
                          <button disabled={busy} style={styles.dangerBtn}
                            onClick={() => act(worker, 'ban')}>Ban</button>
                        )}
                        {st !== 'active' && (
                          <button disabled={busy} style={styles.verifyBtn}
                            onClick={() => act(worker, 'reinstate')}>Reinstate</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* ID photos of one worker */}
        {docsFor && (
          <div style={styles.card}>
            <div style={styles.historyHead}>
              <h2 style={{ ...styles.cardTitle, marginBottom: 0 }}>ID photos: {docsFor.name}</h2>
              <button style={styles.ghostBtn} onClick={closeDocs}>Close</button>
            </div>
            <p style={styles.subNote}>
              Check the CNIC photos are clear and the selfie matches the CNIC photo
              {docsFor.cnic_last4 ? ` and the number ends in ${docsFor.cnic_last4}` : ''}. Then use Verify in the Workers table.
              These photos are private: never download or share them.
            </p>
            {!docsLoading && docImages.length === 0 ? (
              <p style={styles.subNote}>This worker has not uploaded any photos yet.</p>
            ) : (
              <div style={styles.docGrid}>
                {['cnic_front', 'cnic_back', 'selfie'].map((k) => {
                  const d = docImages.find((x) => x.kind === k);
                  return (
                    <div key={k} style={styles.docCell}>
                      <div style={styles.docLabel}>{DOC_LABELS[k]}</div>
                      {d ? (
                        <a href={d.url} target="_blank" rel="noreferrer">
                          <img src={d.url} alt={DOC_LABELS[k]} style={styles.docImg} />
                        </a>
                      ) : (
                        <div style={styles.docMissing}>{docsLoading ? 'Loading…' : 'Not uploaded'}</div>
                      )}
                      {d && <div style={styles.muted}>{new Date(d.uploaded_at).toLocaleString()}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Commissions: what workers owe Ustad on cash jobs */}
        {commissions && (
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>💵 Commissions</h2>
            <p style={styles.subNote}>
              Workers keep the cash and owe Ustad a commission on every job. Promo discounts are paid by
              Ustad, so they are credited to the worker; when credits are bigger than the commission,
              Ustad owes the worker (use "Pay worker" after sending the money).
              {commissions.limit > 0
                ? ` New jobs pause when a worker owes ${pkr(commissions.limit)} or more.`
                : ' There is no limit set, so workers are never paused for unpaid commission.'}
            </p>
            <table style={styles.table}>
              <thead>
                <tr style={styles.tableHeader}>
                  <th style={styles.th}>Worker</th>
                  <th style={styles.th}>Earned</th>
                  <th style={styles.th}>Promo credit</th>
                  <th style={styles.th}>Paid</th>
                  <th style={styles.th}>Owes</th>
                  <th style={styles.th}>Status</th>
                  <th style={styles.th}>Last payment</th>
                  <th style={styles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {commissions.workers.map((w) => {
                  const badge = commissionBadge(w);
                  const busy = busyId === w.id;
                  return (
                    <tr key={w.id} style={styles.tableRow}>
                      <td style={styles.td}>
                        <div>{w.name}</div>
                        <div style={styles.muted}>{w.phone} · {w.trade}</div>
                      </td>
                      <td style={styles.td}>{pkr(w.earned)}</td>
                      <td style={styles.td}>{w.credits ? pkr(w.credits) : '-'}</td>
                      <td style={styles.td}>{pkr(w.paid)}{w.paid_out ? <div style={styles.muted}>paid out {pkr(w.paid_out)}</div> : null}</td>
                      <td style={{ ...styles.td, fontWeight: 'bold', color: w.blocked ? '#ef4444' : w.owed < 0 ? '#6353f7' : '#1a1a2e' }}>
                        {w.owed < 0 ? `Ustad owes ${pkr(-w.owed)}` : pkr(w.owed)}
                      </td>
                      <td style={styles.td}>
                        <span style={{ ...styles.badge, backgroundColor: badge.bg, color: badge.color }}>
                          {badge.text}
                        </span>
                      </td>
                      <td style={styles.td}>
                        {w.last_payment_at ? new Date(w.last_payment_at).toLocaleDateString() : '-'}
                      </td>
                      <td style={styles.td}>
                        <div style={styles.actionRow}>
                          {w.owed > 0 && (
                            <button disabled={busy} style={styles.verifyBtn}
                              onClick={() => recordPayment(w)}>Record payment</button>
                          )}
                          {w.owed < 0 && (
                            <button disabled={busy} style={styles.verifyBtn}
                              onClick={() => payWorker(w)}>Pay worker</button>
                          )}
                          <button disabled={busy} style={styles.ghostBtn}
                            onClick={() => loadHistory(w)}>History</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Payment history for the worker picked above */}
        {commissions && historyFor && (
          <div style={styles.card}>
            <div style={styles.historyHead}>
              <h2 style={{ ...styles.cardTitle, marginBottom: 0 }}>
                Payments from {historyFor.name}
              </h2>
              <button style={styles.ghostBtn} onClick={() => setHistoryFor(null)}>Close</button>
            </div>
            {history.length === 0 ? (
              <p style={styles.subNote}>No payments recorded yet.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.tableHeader}>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Amount</th>
                    <th style={styles.th}>Method</th>
                    <th style={styles.th}>Note</th>
                    <th style={styles.th}>Recorded by</th>
                    <th style={styles.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((p) => (
                    <tr key={p.id} style={{ ...styles.tableRow, opacity: p.voided_at ? 0.55 : 1 }}>
                      <td style={styles.td}>{new Date(p.created_at).toLocaleString()}</td>
                      <td style={{ ...styles.td, textDecoration: p.voided_at ? 'line-through' : 'none' }}>
                        {p.direction === 'out' ? `Paid to worker ${pkr(p.amount)}` : pkr(p.amount)}
                      </td>
                      <td style={styles.td}>{p.method}</td>
                      <td style={styles.td}>{p.note || '-'}</td>
                      <td style={styles.td}>{p.recorded_by}</td>
                      <td style={styles.td}>
                        {p.voided_at ? (
                          <span style={styles.muted}>Voided: {p.void_reason}</span>
                        ) : (
                          <button disabled={busyId === historyFor.id} style={styles.dangerBtn}
                            onClick={() => voidPayment(p)}>Void</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Services and prices customers can book */}
        {services && (
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>🧰 Services and prices</h2>
            <p style={styles.subNote}>
              Customers see these in the app. Jobs go to workers whose trade matches the category.
              Changing a price only affects new bookings. Hide a service instead of deleting it.
            </p>
            <table style={styles.table}>
              <thead>
                <tr style={styles.tableHeader}>
                  <th style={styles.th}>Service</th>
                  <th style={styles.th}>Category</th>
                  <th style={styles.th}>Price</th>
                  <th style={styles.th}>Time</th>
                  <th style={styles.th}>Bookings</th>
                  <th style={styles.th}>Status</th>
                  <th style={styles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {services.map((s) => {
                  const busy = busyId === 'svc' + s.id;
                  return (
                    <tr key={s.id} style={{ ...styles.tableRow, opacity: s.is_active ? 1 : 0.55 }}>
                      <td style={styles.td}>
                        <div>{s.name}</div>
                        {s.description && <div style={styles.muted}>{s.description}</div>}
                      </td>
                      <td style={styles.td}>{s.category}</td>
                      <td style={styles.td}>{pkr(s.fixed_price)}</td>
                      <td style={styles.td}>{s.duration_minutes} min</td>
                      <td style={styles.td}>{s.bookings}</td>
                      <td style={styles.td}>
                        <span style={{ ...styles.badge,
                          backgroundColor: s.is_active ? '#10b98120' : '#9ca3af30',
                          color: s.is_active ? '#10b981' : '#6b7280' }}>
                          {s.is_active ? 'Visible' : 'Hidden'}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <div style={styles.actionRow}>
                          <button disabled={busy} style={styles.verifyBtn} onClick={() => changePrice(s)}>Price</button>
                          <button disabled={busy} style={styles.ghostBtn} onClick={() => editService(s)}>Edit</button>
                          <button disabled={busy} style={s.is_active ? styles.dangerBtn : styles.ghostBtn}
                            onClick={() => toggleService(s)}>{s.is_active ? 'Hide' : 'Show'}</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <form onSubmit={addService} style={{ ...styles.resetForm, marginTop: '16px' }}>
              <input placeholder="New service name" value={newService.name} style={{ ...styles.resetInput, flex: 2 }}
                onChange={(e) => setNewService({ ...newService, name: e.target.value })} />
              <select value={newService.category} style={styles.resetInput}
                onChange={(e) => setNewService({ ...newService, category: e.target.value })}>
                <option value="">Category…</option>
                {trades.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input placeholder="Price PKR" value={newService.fixed_price} style={{ ...styles.resetInput, width: '100px' }}
                onChange={(e) => setNewService({ ...newService, fixed_price: e.target.value })} />
              <input placeholder="Minutes" value={newService.duration_minutes} style={{ ...styles.resetInput, width: '80px' }}
                onChange={(e) => setNewService({ ...newService, duration_minutes: e.target.value })} />
              <input placeholder="Description (optional)" value={newService.description} style={{ ...styles.resetInput, flex: 2 }}
                onChange={(e) => setNewService({ ...newService, description: e.target.value })} />
              <button type="submit" disabled={busyId === 'svc-new'} style={styles.verifyBtn}>Add service</button>
            </form>
          </div>
        )}

        {/* Crashes and errors */}
        {crashes && (
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>
              🐞 Crashes and errors
              {crashes.summary.open > 0 && (
                <span style={{ ...styles.badge, marginLeft: '8px', backgroundColor: '#ef444420', color: '#ef4444' }}>
                  {crashes.summary.open} open
                </span>
              )}
            </h2>
            <p style={styles.subNote}>
              Sent automatically by the apps when something breaks, and by the server. The same problem is grouped
              into one row. {crashes.summary.last_24h} reports in the last 24 hours. Mark a row fixed after an update;
              it reopens by itself if it happens again.
            </p>
            <div style={{ ...styles.actionRow, marginBottom: '12px' }}>
              {[['open', 'Open'], ['resolved', 'Fixed'], ['all', 'All']].map(([k, label]) => (
                <button key={k} onClick={() => setCrashFilter(k)} style={crashFilter === k ? styles.verifyBtn : styles.ghostBtn}>{label}</button>
              ))}
            </div>
            {crashes.errors.length === 0 ? (
              <p style={styles.muted}>{crashFilter === 'open' ? 'No open problems. 🎉' : 'Nothing here.'}</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.tableHeader}>
                    <th style={styles.th}>Where</th>
                    <th style={styles.th}>Problem</th>
                    <th style={styles.th}>Times</th>
                    <th style={styles.th}>Users</th>
                    <th style={styles.th}>Version / phone</th>
                    <th style={styles.th}>Last seen</th>
                    <th style={styles.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {crashes.errors.map((c) => (
                    <tr key={c.id} style={{ ...styles.tableRow, opacity: c.resolved ? 0.55 : 1 }}>
                      <td style={styles.td}>
                        <span style={{ ...styles.badge,
                          backgroundColor: c.source === 'server' ? '#0f346020' : c.source === 'worker' ? '#1a1a2e20' : '#6353f720',
                          color: c.source === 'server' ? '#0f3460' : c.source === 'worker' ? '#1a1a2e' : '#6353f7' }}>
                          {c.source === 'customer' ? 'Customer app' : c.source === 'worker' ? 'Worker app' : 'Server'}
                        </span>
                        {c.fatal && <div style={{ ...styles.muted, color: '#ef4444' }}>crash</div>}
                      </td>
                      <td style={{ ...styles.td, maxWidth: '420px' }}>
                        <div style={{ wordBreak: 'break-word' }}>{c.message}</div>
                        {c.screen && <div style={styles.muted}>screen: {c.screen}</div>}
                        {c.stack && (
                          <details>
                            <summary style={{ ...styles.muted, cursor: 'pointer' }}>details</summary>
                            <pre style={{ fontSize: '11px', whiteSpace: 'pre-wrap', maxHeight: '200px', overflow: 'auto' }}>{c.stack}</pre>
                          </details>
                        )}
                      </td>
                      <td style={styles.td}>{c.count}</td>
                      <td style={styles.td}>{c.users || '-'}</td>
                      <td style={styles.td}>
                        <div>{c.app_version || '-'}</div>
                        <div style={styles.muted}>{[c.platform, c.device].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td style={styles.td}>{new Date(c.last_seen).toLocaleString()}</td>
                      <td style={styles.td}>
                        <button disabled={busyId === 'err' + c.id} style={c.resolved ? styles.ghostBtn : styles.verifyBtn}
                          onClick={() => toggleCrash(c)}>{c.resolved ? 'Reopen' : 'Mark fixed'}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Promo codes and referrals */}
        {promos && (
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>🎁 Promo codes and referrals</h2>
            <p style={styles.subNote}>
              Discounts are paid by Ustad: the customer pays the worker less in cash and the worker gets the
              difference back as a credit in Commissions. So far: {pkr(promos.totals.spent)} on {promos.totals.bookings} completed
              bookings. Referrals: {promos.totals.invited} friends joined, {promos.totals.rewarded} rewards given.
            </p>
            <div style={{ ...styles.actionRow, marginBottom: '12px' }}>
              {[['public', 'Your codes'], ['personal', 'Welcome and referral codes']].map(([k, label]) => (
                <button key={k} onClick={() => setPromoScope(k)} style={promoScope === k ? styles.verifyBtn : styles.ghostBtn}>{label}</button>
              ))}
            </div>
            {promos.promos.length === 0 ? (
              <p style={styles.muted}>No codes here yet.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.tableHeader}>
                    <th style={styles.th}>Code</th>
                    <th style={styles.th}>Discount</th>
                    <th style={styles.th}>Rules</th>
                    <th style={styles.th}>Used</th>
                    <th style={styles.th}>Spent</th>
                    <th style={styles.th}>Ends</th>
                    <th style={styles.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {promos.promos.map((p) => (
                    <tr key={p.id} style={{ ...styles.tableRow, opacity: p.is_active ? 1 : 0.55 }}>
                      <td style={styles.td}>
                        <strong>{p.code}</strong>
                        {p.customer_name ? <div style={styles.muted}>for {p.customer_name}</div> : null}
                        {p.description ? <div style={styles.muted}>{p.description}</div> : null}
                      </td>
                      <td style={styles.td}>{promoValue(p)}</td>
                      <td style={styles.td}>
                        <div style={styles.muted}>
                          {p.first_booking_only ? 'First booking only · ' : ''}
                          {Number(p.min_amount) > 0 ? `Min ${pkr(p.min_amount)} · ` : ''}
                          {p.per_customer_limit}x per customer{p.total_limit ? ` · ${p.total_limit} total` : ''}
                        </div>
                      </td>
                      <td style={styles.td}>{p.uses}</td>
                      <td style={styles.td}>{pkr(p.spent)}</td>
                      <td style={styles.td}>{p.ends_at ? new Date(p.ends_at).toLocaleDateString() : '-'}</td>
                      <td style={styles.td}>
                        <button disabled={busyId === 'promo' + p.id} style={p.is_active ? styles.dangerBtn : styles.ghostBtn}
                          onClick={() => togglePromo(p)}>{p.is_active ? 'Turn off' : 'Turn on'}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {promoScope === 'public' && (
              <form onSubmit={createPromo} style={{ ...styles.resetForm, marginTop: '16px', flexWrap: 'wrap' }}>
                <input placeholder="CODE e.g. EID200" value={newPromo.code} style={{ ...styles.resetInput, width: '140px', textTransform: 'uppercase' }}
                  onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value })} />
                <select value={newPromo.kind} style={styles.resetInput} onChange={(e) => setNewPromo({ ...newPromo, kind: e.target.value })}>
                  <option value="percent">% off</option>
                  <option value="flat">PKR off</option>
                </select>
                <input placeholder={newPromo.kind === 'percent' ? '% e.g. 20' : 'PKR e.g. 200'} value={newPromo.value} style={{ ...styles.resetInput, width: '100px' }}
                  onChange={(e) => setNewPromo({ ...newPromo, value: e.target.value })} />
                {newPromo.kind === 'percent' && (
                  <input placeholder="Max PKR (optional)" value={newPromo.max_discount} style={{ ...styles.resetInput, width: '130px' }}
                    onChange={(e) => setNewPromo({ ...newPromo, max_discount: e.target.value })} />
                )}
                <input placeholder="Min booking PKR" value={newPromo.min_amount} style={{ ...styles.resetInput, width: '130px' }}
                  onChange={(e) => setNewPromo({ ...newPromo, min_amount: e.target.value })} />
                <input placeholder="Uses per customer" value={newPromo.per_customer_limit} style={{ ...styles.resetInput, width: '130px' }}
                  onChange={(e) => setNewPromo({ ...newPromo, per_customer_limit: e.target.value })} />
                <input placeholder="Total uses (optional)" value={newPromo.total_limit} style={{ ...styles.resetInput, width: '140px' }}
                  onChange={(e) => setNewPromo({ ...newPromo, total_limit: e.target.value })} />
                <label style={{ ...styles.muted, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  Ends <input type="date" value={newPromo.ends_at} style={styles.resetInput}
                    onChange={(e) => setNewPromo({ ...newPromo, ends_at: e.target.value })} />
                </label>
                <label style={{ ...styles.muted, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <input type="checkbox" checked={newPromo.first_booking_only}
                    onChange={(e) => setNewPromo({ ...newPromo, first_booking_only: e.target.checked })} /> First booking only
                </label>
                <input placeholder="Description (optional)" value={newPromo.description} style={{ ...styles.resetInput, flex: 1, minWidth: '180px' }}
                  onChange={(e) => setNewPromo({ ...newPromo, description: e.target.value })} />
                <button type="submit" disabled={busyId === 'promo-new'} style={styles.verifyBtn}>Create code</button>
              </form>
            )}
          </div>
        )}

        {/* Customer reviews */}
        {reviews && (
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>⭐ Reviews</h2>
            <p style={styles.subNote}>
              What customers wrote after a job. Hide abusive or personal text (phone numbers, insults):
              the stars still count towards the worker's rating, only the words disappear from the apps.
            </p>
            <div style={{ ...styles.actionRow, marginBottom: '12px' }}>
              {[['written', 'With text'], ['low', '1–2 stars'], ['hidden', 'Hidden'], ['all', 'All']].map(([k, label]) => (
                <button key={k} onClick={() => setReviewFilter(k)}
                  style={reviewFilter === k ? styles.verifyBtn : styles.ghostBtn}>{label}</button>
              ))}
            </div>
            {reviews.length === 0 ? (
              <p style={styles.muted}>No reviews here yet.</p>
            ) : (
              <table style={styles.table}>
                <thead>
                  <tr style={styles.tableHeader}>
                    <th style={styles.th}>Stars</th>
                    <th style={styles.th}>Review</th>
                    <th style={styles.th}>Worker</th>
                    <th style={styles.th}>Customer</th>
                    <th style={styles.th}>Booking</th>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.map((r) => (
                    <tr key={r.id} style={{ ...styles.tableRow, opacity: r.hidden ? 0.55 : 1 }}>
                      <td style={{ ...styles.td, color: '#f59e0b', whiteSpace: 'nowrap' }}>{'★'.repeat(r.rating)}<span style={{ color: '#ddd' }}>{'★'.repeat(5 - r.rating)}</span></td>
                      <td style={{ ...styles.td, maxWidth: '360px' }}>
                        {r.review ? <span style={r.hidden ? { textDecoration: 'line-through' } : null}>{r.review}</span> : <span style={styles.muted}>(no text)</span>}
                        {r.hidden && <div style={styles.muted}>Hidden from the apps</div>}
                      </td>
                      <td style={styles.td}>{r.worker_name}<div style={styles.muted}>{r.worker_trade}</div></td>
                      <td style={styles.td}>{r.customer_name || '-'}</td>
                      <td style={styles.td}>#{r.booking_id}</td>
                      <td style={styles.td}>{new Date(r.created_at).toLocaleDateString()}</td>
                      <td style={styles.td}>
                        {r.review && (
                          <button disabled={busyId === 'rev' + r.id} style={r.hidden ? styles.ghostBtn : styles.dangerBtn}
                            onClick={() => toggleReview(r)}>{r.hidden ? 'Show' : 'Hide'}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Password reset for users who call support */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>🔑 Password reset</h2>
          <p style={styles.subNote}>
            When someone calls because they forgot their password, first make sure it is really them
            (name, what they booked, CNIC last 4 for workers). Then create a code and read it out.
            They enter it in the app under "Password bhool gaye?". The code works once, for 30 minutes.
          </p>
          <form onSubmit={createResetCode} style={styles.resetForm}>
            <select value={resetRole} onChange={(e) => setResetRole(e.target.value)} style={styles.resetInput}>
              <option value="worker">Worker</option>
              <option value="customer">Customer</option>
            </select>
            <input
              value={resetPhone}
              onChange={(e) => setResetPhone(e.target.value)}
              placeholder="Phone, e.g. 03111234567"
              style={{ ...styles.resetInput, flex: 1 }}
            />
            <button type="submit" disabled={resetBusy} style={styles.verifyBtn}>
              {resetBusy ? 'Creating…' : 'Create code'}
            </button>
          </form>
          {resetResult && (
            <div style={styles.resetCodeBox}>
              Code for {resetResult.name} ({resetResult.role}):{' '}
              <span style={styles.resetCode}>{resetResult.code}</span>
              <div style={styles.muted}>Valid for {resetResult.expiresInMinutes} minutes, one use only.</div>
            </div>
          )}
        </div>

        {/* Recent Bookings */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>📋 Recent Bookings</h2>
          <table style={styles.table}>
            <thead>
              <tr style={styles.tableHeader}>
                <th style={styles.th}>ID</th>
                <th style={styles.th}>Customer</th>
                <th style={styles.th}>Service</th>
                <th style={styles.th}>Worker</th>
                <th style={styles.th}>Amount</th>
                <th style={styles.th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((booking) => (
                <tr key={booking.id} style={styles.tableRow}>
                  <td style={styles.td}>#{booking.id}</td>
                  <td style={styles.td}>{booking.customer_name || 'N/A'}</td>
                  <td style={styles.td}>{booking.service_name || 'N/A'}</td>
                  <td style={styles.td}>{booking.worker_name || 'Unassigned'}</td>
                  <td style={styles.td}>PKR {booking.amount}</td>
                  <td style={styles.td}>
                    <span style={{
                      ...styles.badge,
                      backgroundColor: STATUS_COLORS[booking.status] + '20',
                      color: STATUS_COLORS[booking.status],
                    }}>
                      {booking.status?.toUpperCase()}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>
      </div>
    </div>
  );
}

const styles = {
  tabBar: {
    display: 'flex',
    gap: '8px',
    marginBottom: '20px',
  },
  tab: {
    padding: '10px 18px',
    borderRadius: '10px',
    border: '1px solid #e5e3fd',
    background: '#fff',
    color: '#6353f7',
    cursor: 'pointer',
    fontWeight: '600',
  },
  tabOn: {
    padding: '10px 18px',
    borderRadius: '10px',
    border: '1px solid #6353f7',
    background: '#6353f7',
    color: '#fff',
    cursor: 'pointer',
    fontWeight: '600',
  },
  container: {
    minHeight: '100vh',
    backgroundColor: '#f8f9fa',
    padding: '24px',
    fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
    backgroundColor: '#f8f9fa',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#1a1a2e',
    borderRadius: '16px',
    padding: '24px',
    marginBottom: '24px',
  },
  logo: {
    fontSize: '36px',
    color: '#fff',
    margin: 0,
    fontWeight: 'bold',
  },
  subtitle: {
    color: '#9b93ff',
    margin: '4px 0 0',
    fontSize: '14px',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  liveIndicator: {
    color: '#fff',
    fontSize: '14px',
  },
  refreshBtn: {
    backgroundColor: '#6353f7',
    color: '#fff',
    border: 'none',
    padding: '10px 20px',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: '600',
  },
  logoutBtn: {
    backgroundColor: 'transparent',
    color: '#fff',
    border: '1px solid #9b93ff',
    padding: '10px 20px',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: '600',
  },
  errorBox: {
    backgroundColor: '#fee2e2',
    color: '#b91c1c',
    padding: '12px 16px',
    borderRadius: '8px',
    marginBottom: '16px',
    fontSize: '14px',
  },
  linkBtn: {
    background: 'none',
    border: 'none',
    padding: 0,
    marginTop: '4px',
    color: '#6353f7',
    cursor: 'pointer',
    fontSize: '12px',
  },
  docGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '16px',
  },
  docCell: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  docLabel: {
    fontWeight: 600,
    fontSize: '14px',
  },
  docImg: {
    display: 'block',
    width: '100%',
    height: '220px',
    objectFit: 'contain',
    backgroundColor: '#f3f4f6',
    borderRadius: '8px',
  },
  docMissing: {
    height: '220px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: '8px',
    color: '#9ca3af',
  },
  resetForm: {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  resetInput: {
    padding: '8px 10px',
    borderRadius: '8px',
    border: '1px solid #ddd',
    fontSize: '14px',
  },
  resetCodeBox: {
    marginTop: '14px',
    padding: '14px',
    borderRadius: '10px',
    backgroundColor: '#f0eeff',
    color: '#1a1a2e',
  },
  resetCode: {
    fontSize: '26px',
    fontWeight: 'bold',
    letterSpacing: '4px',
    color: '#6353f7',
  },
  noticeBox: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    padding: '12px 16px',
    borderRadius: '8px',
    marginBottom: '16px',
    fontSize: '14px',
  },
  muted: {
    color: '#999',
    fontSize: '11px',
    marginTop: '2px',
  },
  subNote: {
    color: '#777',
    fontSize: '13px',
    margin: '0 0 12px',
  },
  historyHead: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '12px',
  },
  actionRow: {
    display: 'flex',
    gap: '6px',
    flexWrap: 'wrap',
  },
  verifyBtn: {
    backgroundColor: '#10b981', color: '#fff', border: 'none', padding: '6px 12px',
    borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
  },
  ghostBtn: {
    backgroundColor: 'transparent', color: '#6b7280', border: '1px solid #d1d5db', padding: '6px 12px',
    borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
  },
  warnBtn: {
    backgroundColor: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74', padding: '6px 12px',
    borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
  },
  dangerBtn: {
    backgroundColor: '#fef2f2', color: '#b91c1c', border: '1px solid #fca5a5', padding: '6px 12px',
    borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: '16px',
    marginBottom: '24px',
  },
  statCard: {
    backgroundColor: '#fff',
    borderRadius: '12px',
    padding: '20px',
    textAlign: 'center',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
    borderTop: '4px solid #6353f7',
  },
  statIcon: {
    fontSize: '28px',
    marginBottom: '8px',
  },
  statNumber: {
    fontSize: '28px',
    fontWeight: 'bold',
    color: '#1a1a2e',
    marginBottom: '4px',
  },
  statLabel: {
    fontSize: '13px',
    color: '#888',
  },
  mainGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr',
    gap: '24px',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: '12px',
    padding: '20px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
    overflowX: 'auto',
  },
  cardTitle: {
    fontSize: '18px',
    fontWeight: 'bold',
    color: '#1a1a2e',
    marginBottom: '16px',
    marginTop: 0,
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
  },
  tableHeader: {
    backgroundColor: '#f8f9fa',
  },
  th: {
    padding: '10px 12px',
    textAlign: 'left',
    fontSize: '12px',
    fontWeight: '600',
    color: '#888',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  tableRow: {
    borderBottom: '1px solid #f0f0f0',
  },
  td: {
    padding: '12px',
    fontSize: '13px',
    color: '#444',
  },
  badge: {
    padding: '4px 10px',
    borderRadius: '20px',
    fontSize: '11px',
    fontWeight: '600',
  },
  levelBadge: {
    padding: '4px 10px',
    borderRadius: '20px',
    fontSize: '11px',
    fontWeight: '600',
    backgroundColor: '#f0eeff',
    color: '#6353f7',
  },
};