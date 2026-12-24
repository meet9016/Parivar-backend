const ActivityLog = require('../models/activityLogModel');
const { formatIST } = require('../utils/activityLogger');
const { tenantContext } = require('../utils/tenantContext');

const ALLOWED_ACTIONS = ['UPDATE', 'DELETE'];

const getLogModel = (req) => {
  const conn = req?.tenantConn || tenantContext.getStore()?.tenantConn;
  if (conn && conn.models) {
    return conn.models.ActivityLog || conn.model('ActivityLog', ActivityLog.schema);
  }
  return ActivityLog;
};

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parseISTDateBound = (dateStr, endOfDay = false) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const suffix = endOfDay ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30';
  const d = new Date(`${dateStr}${suffix}`);
  return Number.isNaN(d.getTime()) ? null : d;
};

const serializeLog = (doc) => {
  if (!doc) return null;
  const ist = doc.date && doc.time ? { date: doc.date, time: doc.time } : formatIST(doc.timestamp || doc.createdAt);
  return {
    id: String(doc._id),
    action: doc.action,
    status: doc.status,
    user_id: doc.user_id || '',
    user_name: doc.user_name || 'Unknown User',
    user_email: doc.user_email || '',
    user_number: doc.user_number || '',
    user_role: doc.user_role || '',
    user_type: doc.user_type || '',
    module: doc.module || '',
    record_id: doc.record_id || '',
    record_name: doc.record_name || '',
    description: doc.description || '',
    changed_fields: Array.isArray(doc.changed_fields) ? doc.changed_fields : [],
    date: ist.date,
    time: ist.time,
    ip_address: doc.ip_address || '',
    method: doc.method || '',
    path: doc.path || '',
    timestamp: doc.timestamp || doc.createdAt
  };
};

// GET /activity-log/data or /api/activity-log
const getActivityLogs = async (req, res) => {
  try {
    const LogModel = getLogModel(req);
    const {
      action = 'all',
      module: moduleFilter = '',
      search = '',
      from = '',
      to = '',
      page = 1,
      limit = 50
    } = req.query;

    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (safePage - 1) * safeLimit;

    // Only EDIT (UPDATE) and DELETE entries are allowed
    const baseFilter = { action: { $in: ALLOWED_ACTIONS } };
    const query = { ...baseFilter };

    const upperAction = String(action).toUpperCase();
    if (upperAction === 'UPDATE' || upperAction === 'EDIT' || upperAction === 'EDITED') {
      query.action = 'UPDATE';
    } else if (upperAction === 'DELETE' || upperAction === 'DELETED') {
      query.action = 'DELETE';
    }

    if (moduleFilter && moduleFilter !== 'all') {
      query.module = new RegExp(`^${escapeRegex(moduleFilter)}$`, 'i');
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
      query.$or = [
        { user_name: rx },
        { user_email: rx },
        { user_number: rx },
        { user_role: rx },
        { module: rx },
        { record_name: rx },
        { record_id: rx },
        { description: rx },
        { ip_address: rx }
      ];
    }

    const fromDate = parseISTDateBound(from, false);
    const toDate = parseISTDateBound(to, true);
    if (fromDate || toDate) {
      query.timestamp = {};
      if (fromDate) query.timestamp.$gte = fromDate;
      if (toDate) query.timestamp.$lte = toDate;
    }

    const [
      logs,
      filteredTotal,
      totalLogs,
      totalUpdates,
      totalDeletes,
      modules
    ] = await Promise.all([
      LogModel.find(query)
        .select('-session_id -deleted_data')
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      LogModel.countDocuments(query),
      LogModel.countDocuments(baseFilter),
      LogModel.countDocuments({ action: 'UPDATE' }),
      LogModel.countDocuments({ action: 'DELETE' }),
      LogModel.distinct('module', baseFilter)
    ]);

    return res.status(200).json({
      status: 200,
      message: 'Activity logs fetched successfully',
      data: logs.map(serializeLog),
      summary: {
        totalLogs,
        totalUpdates,
        totalDeletes,
        modules: modules.filter(Boolean).sort()
      },
      pagination: {
        total: filteredTotal,
        page: safePage,
        limit: safeLimit,
        pages: Math.max(1, Math.ceil(filteredTotal / safeLimit))
      }
    });
  } catch (error) {
    console.error('[ActivityLog] Error fetching logs:', error.message);
    return res.status(500).json({
      status: 500,
      message: 'Error fetching activity logs',
      error: error.message,
      data: []
    });
  }
};

// GET /activity-log (HTML Page)
const renderActivityLogPage = (req, res) => {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Activity Log — Parivar</title>
  <style>
    :root {
      --bg: #f4f6fb;
      --card: #ffffff;
      --text: #111827;
      --muted: #6b7280;
      --border: #e5e7eb;
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
      --red: #dc2626;
      --red-bg: #fef2f2;
      --blue-bg: #eff6ff;
      --green: #059669;
      --green-bg: #ecfdf5;
      --shadow: 0 1px 3px rgba(16, 24, 40, 0.08), 0 1px 2px rgba(16, 24, 40, 0.04);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
      min-height: 100vh;
    }

    .container { max-width: 1380px; margin: 0 auto; padding: 24px 20px 48px; }
    .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 22px; }
    .header h1 { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }
    .header p { color: var(--muted); font-size: 13.5px; margin-top: 2px; }
    .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

    .live-pill {
      display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
      color: var(--green); background: var(--green-bg); border: 1px solid #a7f3d0;
      padding: 6px 12px; border-radius: 999px; cursor: pointer; user-select: none;
    }
    .live-pill.paused { color: var(--muted); background: #f3f4f6; border-color: var(--border); }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }

    .btn {
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      font-size: 13px; font-weight: 600; padding: 8px 14px; border-radius: 8px; cursor: pointer;
    }
    .btn:hover { background: #f9fafb; border-color: #d1d5db; }
    .btn-primary { background: var(--primary); border-color: var(--primary); color: #fff; }
    .btn-primary:hover { background: var(--primary-hover); }
    .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 6px; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .stat-card {
      background: var(--card); border: 1px solid var(--border); border-radius: 12px;
      padding: 16px 18px; box-shadow: var(--shadow); cursor: pointer;
    }
    .stat-card:hover { border-color: #cbd5e1; }
    .stat-label { font-size: 12.5px; color: var(--muted); font-weight: 600; }
    .stat-value { font-size: 28px; font-weight: 700; margin-top: 6px; }
    .stat-value.blue { color: var(--primary); }
    .stat-value.red { color: var(--red); }

    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow); overflow: hidden; }
    .tabs { display: flex; gap: 4px; padding: 12px 16px 0; border-bottom: 1px solid var(--border); overflow-x: auto; }
    .tab {
      background: transparent; border: none; border-bottom: 2px solid transparent; padding: 10px 14px;
      font-size: 13.5px; font-weight: 600; color: var(--muted); cursor: pointer; white-space: nowrap;
    }
    .tab:hover { color: var(--text); }
    .tab.active { color: var(--primary); border-bottom-color: var(--primary); }

    .filters {
      display: grid; grid-template-columns: minmax(220px, 2fr) minmax(140px, 1fr) minmax(140px, 1fr) minmax(140px, 1fr) auto;
      gap: 10px; padding: 14px 16px; background: #fafbfc; border-bottom: 1px solid var(--border);
    }
    @media (max-width: 900px) { .filters { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 560px) { .filters { grid-template-columns: 1fr; } }

    .input, .select {
      width: 100%; border: 1px solid #d1d5db; background: #fff; color: var(--text);
      border-radius: 8px; padding: 8px 11px; font-size: 13px; outline: none;
    }
    .input:focus, .select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12); }

    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; min-width: 860px; }
    th {
      text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--muted); font-weight: 700; padding: 12px 14px; background: #f9fafb; border-bottom: 1px solid var(--border);
    }
    td { padding: 12px 14px; border-bottom: 1px solid var(--border); font-size: 13px; vertical-align: top; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: #f8fafc; }

    .badge {
      display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px;
      font-weight: 700; padding: 3px 9px; border-radius: 999px; white-space: nowrap;
    }
    .badge-update { background: var(--blue-bg); color: var(--primary); border: 1px solid #bfdbfe; }
    .badge-delete { background: var(--red-bg); color: var(--red); border: 1px solid #fecaca; }

    .user-name { font-weight: 600; color: var(--text); }
    .sub-text { font-size: 12px; color: var(--muted); margin-top: 2px; word-break: break-word; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; }
    .module-chip {
      display: inline-block; background: #f3f4f6; color: #374151; font-weight: 600;
      font-size: 11.5px; padding: 2px 8px; border-radius: 6px; margin-bottom: 4px;
    }

    .pagination {
      display: flex; align-items: center; justify-content: space-between; padding: 12px 16px;
      border-top: 1px solid var(--border); background: #fafbfc; font-size: 13px; color: var(--muted); flex-wrap: wrap; gap: 10px;
    }
    .page-controls { display: flex; align-items: center; gap: 8px; }
    .empty { text-align: center; padding: 48px 16px; color: var(--muted); font-size: 14px; }
    .error-banner {
      display: none; background: var(--red-bg); color: var(--red); border: 1px solid #fecaca;
      padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h1>Activity Log</h1>
        <p>Track who edited or deleted records, with date &amp; time (IST)</p>
      </div>
      <div class="header-actions">
        <span id="liveToggle" class="live-pill" title="Toggle auto-refresh every 30s">
          <span class="dot"></span>
          <span id="liveLabel">Auto Refresh: ON</span>
        </span>
        <button id="refreshBtn" class="btn btn-primary" type="button">Refresh</button>
      </div>
    </div>

    <div id="errorBanner" class="error-banner"></div>

    <div class="stats">
      <div class="stat-card" data-tab="all">
        <div class="stat-label">Total Entries</div>
        <div id="statTotal" class="stat-value">0</div>
      </div>
      <div class="stat-card" data-tab="UPDATE">
        <div class="stat-label">Edited Records</div>
        <div id="statUpdates" class="stat-value blue">0</div>
      </div>
      <div class="stat-card" data-tab="DELETE">
        <div class="stat-label">Deleted Records</div>
        <div id="statDeletes" class="stat-value red">0</div>
      </div>
    </div>

    <div class="card">
      <div class="tabs">
        <button class="tab active" data-tab="all" type="button">All Activity</button>
        <button class="tab" data-tab="UPDATE" type="button">Edited Records</button>
        <button class="tab" data-tab="DELETE" type="button">Deleted Records</button>
      </div>

      <div class="filters">
        <input id="searchInput" class="input" type="search" placeholder="Search name, email, phone, record name, ID..." />
        <select id="moduleSelect" class="select">
          <option value="all">All Modules</option>
        </select>
        <input id="fromDate" class="input" type="date" title="From date" />
        <input id="toDate" class="input" type="date" title="To date" />
        <button id="clearBtn" class="btn" type="button">Clear</button>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>User Details</th>
              <th>Date &amp; Time (IST)</th>
              <th>Module &amp; Record Details</th>
              <th>IP Address</th>
            </tr>
          </thead>
          <tbody id="tableBody">
            <tr><td colspan="5" class="empty">Loading activity logs...</td></tr>
          </tbody>
        </table>
      </div>

      <div class="pagination">
        <span id="pageInfo">Showing 0 entries</span>
        <div class="page-controls">
          <button id="prevBtn" class="btn btn-sm" type="button" disabled>Previous</button>
          <span id="pageNum">Page 1 of 1</span>
          <button id="nextBtn" class="btn btn-sm" type="button" disabled>Next</button>
        </div>
      </div>
    </div>
  </div>

  <script>
    (function () {
      const state = {
        tab: 'all',
        page: 1,
        limit: 50,
        search: '',
        module: 'all',
        from: '',
        to: '',
        autoRefresh: true
      };

      const els = {
        statTotal: document.getElementById('statTotal'),
        statUpdates: document.getElementById('statUpdates'),
        statDeletes: document.getElementById('statDeletes'),
        tableBody: document.getElementById('tableBody'),
        searchInput: document.getElementById('searchInput'),
        moduleSelect: document.getElementById('moduleSelect'),
        fromDate: document.getElementById('fromDate'),
        toDate: document.getElementById('toDate'),
        clearBtn: document.getElementById('clearBtn'),
        refreshBtn: document.getElementById('refreshBtn'),
        liveToggle: document.getElementById('liveToggle'),
        liveLabel: document.getElementById('liveLabel'),
        pageInfo: document.getElementById('pageInfo'),
        pageNum: document.getElementById('pageNum'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        errorBanner: document.getElementById('errorBanner')
      };

      function esc(val) {
        return String(val ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function getDataUrl() {
        const cleanPath = window.location.pathname.replace(/\\/+$/, '');
        if (cleanPath.endsWith('/view')) {
          return cleanPath.slice(0, -5) || '/api/activity-log';
        }
        return cleanPath + '/data';
      }

      function badgeFor(row) {
        if (row.action === 'UPDATE') {
          return '<span class="badge badge-update">EDITED</span>';
        }
        return '<span class="badge badge-delete">DELETED</span>';
      }

      function renderRows(rows) {
        if (!rows || rows.length === 0) {
          els.tableBody.innerHTML = '<tr><td colspan="5" class="empty">No edited or deleted records found.</td></tr>';
          return;
        }

        els.tableBody.innerHTML = rows.map(function (row) {
          const emailHtml = row.user_email
            ? '<div class="sub-text">' + esc(row.user_email) + '</div>'
            : '<div class="sub-text">No email</div>';
          const phoneHtml = row.user_number
            ? '<div class="sub-text">' + esc(row.user_number) + '</div>'
            : '';
          const roleHtml = row.user_role
            ? '<div class="sub-text">Role: ' + esc(row.user_role) + '</div>'
            : '';
          const recordIdHtml = row.record_id
            ? '<div class="sub-text mono">ID: ' + esc(row.record_id) + '</div>'
            : '';
          const fieldsHtml = (row.action === 'UPDATE' && Array.isArray(row.changed_fields) && row.changed_fields.length > 0)
            ? '<div class="sub-text">Fields: ' + esc(row.changed_fields.join(', ')) + '</div>'
            : '';

          return (
            '<tr>' +
              '<td>' + badgeFor(row) + '</td>' +
              '<td>' +
                '<div class="user-name">' + esc(row.user_name || 'Unknown User') + '</div>' +
                emailHtml + phoneHtml + roleHtml +
              '</td>' +
              '<td>' +
                '<div class="user-name">' + esc(row.date || '-') + '</div>' +
                '<div class="sub-text">' + esc(row.time || '-') + '</div>' +
              '</td>' +
              '<td>' +
                '<span class="module-chip">' + esc(row.module || 'General') + '</span>' +
                '<div>' + esc(row.description || row.record_name || '-') + '</div>' +
                fieldsHtml +
                recordIdHtml +
              '</td>' +
              '<td>' +
                '<div class="mono">' + esc(row.ip_address || '-') + '</div>' +
              '</td>' +
            '</tr>'
          );
        }).join('');
      }

      function populateModules(modules) {
        const current = els.moduleSelect.value;
        const list = Array.isArray(modules) ? modules : [];
        els.moduleSelect.innerHTML = '<option value="all">All Modules</option>' +
          list.map(function (m) {
            return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
          }).join('');
        els.moduleSelect.value = list.includes(current) ? current : 'all';
      }

      function setActiveTab(tab) {
        state.tab = tab;
        state.page = 1;
        document.querySelectorAll('.tab').forEach(function (btn) {
          btn.classList.toggle('active', btn.dataset.tab === tab);
        });
        fetchLogs();
      }

      async function fetchLogs() {
        try {
          els.errorBanner.style.display = 'none';
          const params = new URLSearchParams({
            action: state.tab,
            page: String(state.page),
            limit: String(state.limit)
          });
          if (state.module && state.module !== 'all') params.set('module', state.module);
          if (state.search) params.set('search', state.search);
          if (state.from) params.set('from', state.from);
          if (state.to) params.set('to', state.to);

          const res = await fetch(getDataUrl() + '?' + params.toString(), { cache: 'no-store' });
          if (!res.ok) throw new Error('Failed to load logs (HTTP ' + res.status + ')');
          const json = await res.json();

          const summary = json.summary || {};
          els.statTotal.textContent = summary.totalLogs ?? 0;
          els.statUpdates.textContent = summary.totalUpdates ?? 0;
          els.statDeletes.textContent = summary.totalDeletes ?? 0;

          populateModules(summary.modules || []);
          const rows = json.data || [];
          renderRows(rows);

          const pg = json.pagination || { total: rows.length, page: 1, pages: 1 };
          els.pageInfo.textContent = 'Showing ' + rows.length + ' of ' + pg.total + ' entries';
          els.pageNum.textContent = 'Page ' + pg.page + ' of ' + pg.pages;
          els.prevBtn.disabled = pg.page <= 1;
          els.nextBtn.disabled = pg.page >= pg.pages;
        } catch (err) {
          els.errorBanner.textContent = err.message || 'Unable to load activity logs.';
          els.errorBanner.style.display = 'block';
        }
      }

      document.querySelectorAll('.tab').forEach(function (btn) {
        btn.addEventListener('click', function () { setActiveTab(btn.dataset.tab); });
      });
      document.querySelectorAll('.stat-card').forEach(function (card) {
        card.addEventListener('click', function () { setActiveTab(card.dataset.tab); });
      });

      let searchTimer = null;
      els.searchInput.addEventListener('input', function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          state.search = els.searchInput.value.trim();
          state.page = 1;
          fetchLogs();
        }, 300);
      });

      els.moduleSelect.addEventListener('change', function () {
        state.module = els.moduleSelect.value;
        state.page = 1;
        fetchLogs();
      });

      els.fromDate.addEventListener('change', function () {
        state.from = els.fromDate.value;
        state.page = 1;
        fetchLogs();
      });

      els.toDate.addEventListener('change', function () {
        state.to = els.toDate.value;
        state.page = 1;
        fetchLogs();
      });

      els.clearBtn.addEventListener('click', function () {
        els.searchInput.value = '';
        els.moduleSelect.value = 'all';
        els.fromDate.value = '';
        els.toDate.value = '';
        state.search = '';
        state.module = 'all';
        state.from = '';
        state.to = '';
        state.page = 1;
        fetchLogs();
      });

      els.refreshBtn.addEventListener('click', fetchLogs);
      els.prevBtn.addEventListener('click', function () {
        if (state.page > 1) { state.page--; fetchLogs(); }
      });
      els.nextBtn.addEventListener('click', function () {
        state.page++; fetchLogs();
      });

      els.liveToggle.addEventListener('click', function () {
        state.autoRefresh = !state.autoRefresh;
        els.liveToggle.classList.toggle('paused', !state.autoRefresh);
        els.liveLabel.textContent = 'Auto Refresh: ' + (state.autoRefresh ? 'ON' : 'OFF');
      });

      fetchLogs();
      setInterval(function () {
        if (state.autoRefresh) fetchLogs();
      }, 30000);
    })();
  </script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(html);
};

module.exports = {
  getActivityLogs,
  renderActivityLogPage
};
