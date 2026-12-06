import { supabase } from './supabase.js';
import { businessDateKey, formatPeso } from './dateRanges.js';

const ORDER_COLUMNS = 'id, order_number, branch_id, customer_name, customer_phone, created_at, created_by, created_by_email, subtotal, total, payment_status, status, order_items!order_items_order_fk(service_name, quantity, price, pricing), order_addons!order_addons_order_fk(addon_name, quantity, total)';
const PAYMENT_COLUMNS = 'id, order_id, amount, method, recorded_at, recorded_by, recorded_by_email, orders!order_payments_order_fk(order_number, customer_name, branch_id)';
const PAGE_SIZE = 500;

async function fetchInRange(table, columns, timestamp, start, end, client) {
  const rows = [];
  let cursor;
  for (;;) {
    let query = client.from(table)
      .select(columns)
      .gte(timestamp, start.toISOString())
      .lt(timestamp, end.toISOString())
      .order(timestamp, { ascending: false })
      .order('id', { ascending: false })
      .limit(PAGE_SIZE);

    if (cursor) {
      query = query.or(`${timestamp}.lt.${cursor[timestamp]},and(${timestamp}.eq.${cursor[timestamp]},id.lt.${cursor.id})`);
    }

    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) return rows;

    rows.push(...data);
    cursor = data.at(-1);
  }
}

export function fetchOrdersInRange(start, end, client = supabase) {
  return fetchInRange('orders', ORDER_COLUMNS, 'created_at', start, end, client);
}

export function fetchPaymentsInRange(start, end, client = supabase) {
  return fetchInRange('order_payments', PAYMENT_COLUMNS, 'recorded_at', start, end, client);
}

export async function fetchReadyOrderCount(signal, branchId) {
  let query = supabase.from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'done');
  if (branchId) query = query.eq('branch_id', branchId);
  const { count, error } = await query.abortSignal(signal);
  if (error || count === null) throw error ?? new Error('Ready order count unavailable.');
  return count;
}

export async function fetchReportData({ start, end }, client = supabase) {
  const [orders, payments] = await Promise.all([
    fetchOrdersInRange(start, end, client),
    fetchPaymentsInRange(start, end, client),
  ]);
  return { orders, payments };
}

const toCents = (amount) => Math.round(Number(amount || 0) * 100);
const sumAmounts = (rows, amount) => rows.reduce((sum, row) => sum + toCents(amount(row)), 0) / 100;
const isActive = (order) => order.status !== 'cancelled';

export const PAYMENT_METHOD_LABELS = { cash: 'Cash', gcash: 'GCash', other: 'Other' };
export const ORDER_STATUS_LABELS = { pending: 'Pending', done: 'Ready', released: 'Released', cancelled: 'Voided' };

export function getPaymentStats(orders, payments = []) {
  const unpaid = orders.filter((order) => isActive(order) && !order.payment_status);
  return {
    paidAmount: sumAmounts(payments, (payment) => payment.amount),
    unpaidAmount: sumAmounts(unpaid, (order) => order.total),
    unpaidCount: unpaid.length,
    byMethod: Object.keys(PAYMENT_METHOD_LABELS).map((method) => ({
      method,
      amount: sumAmounts(payments.filter((payment) => payment.method === method), (payment) => payment.amount),
    })),
  };
}

export function summarizeReport(orders, payments) {
  const active = orders.filter(isActive);
  const orderValue = sumAmounts(active, (order) => order.total);
  const statusCounts = Object.fromEntries(getOrdersByStatus(orders).map(({ status, count }) => [status, count]));
  const collections = getPaymentStats(orders, payments);

  return {
    totalOrders: orders.length,
    orderValue,
    revenue: collections.paidAmount,
    unpaidAmount: collections.unpaidAmount,
    unpaidCount: collections.unpaidCount,
    pendingCount: statusCounts.pending ?? 0,
    pendingWashing: statusCounts.pending ?? 0,
    pendingProcessing: 0,
    readyCount: statusCounts.done ?? 0,
    releasedCount: statusCounts.released ?? 0,
    cancelledCount: statusCounts.cancelled ?? 0,
    avgOrderValue: active.length ? orderValue / active.length : 0,
    collections,
  };
}

export async function getKpiSummary(range, client = supabase) {
  const [current, previous] = await Promise.all([
    fetchReportData(range, client),
    fetchReportData({ start: range.comparisonStart, end: range.comparisonEnd }, client),
  ]);
  const summary = summarizeReport(current.orders, current.payments);
  const previousSummary = summarizeReport(previous.orders, previous.payments);

  return {
    ...current,
    ...summary,
    trend: {
      revenue: percentChange(summary.revenue, previousSummary.revenue),
      orders: percentChange(summary.totalOrders, previousSummary.totalOrders),
    },
  };
}

function percentChange(current, previous) {
  if (!previous) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function getOrdersByStatus(orders) {
  const counts = new Map();
  for (const { status } of orders) counts.set(status, (counts.get(status) ?? 0) + 1);
  return Object.keys(ORDER_STATUS_LABELS)
    .filter((status) => counts.has(status))
    .map((status) => ({ status, count: counts.get(status) }));
}

export function getDailyClose(orders, payments) {
  const days = new Map();
  for (const order of orders) {
    const key = businessDateKey(order.created_at);
    if (!days.has(key)) days.set(key, { orders: [], payments: [] });
    days.get(key).orders.push(order);
  }
  for (const payment of payments) {
    const key = businessDateKey(payment.recorded_at);
    if (!days.has(key)) days.set(key, { orders: [], payments: [] });
    days.get(key).payments.push(payment);
  }
  return [...days.keys()].sort().map((day) => {
    const { orders: dayOrders, payments: dayPayments } = days.get(day);
    return { day, ...summarizeReport(dayOrders, dayPayments) };
  });
}

export function getRevenueSeries(payments, groupBy = 'day') {
  const groups = new Map();
  for (const payment of payments) {
    const day = businessDateKey(payment.recorded_at);
    let key = day;
    if (groupBy === 'month') key = day.slice(0, 7);
    if (groupBy === 'week') {
      const date = new Date(`${day}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      key = date.toISOString().slice(0, 10);
    }
    const group = groups.get(key) ?? { cents: 0, payments: 0 };
    group.cents += toCents(payment.amount);
    group.payments += 1;
    groups.set(key, group);
  }
  return [...groups.keys()].sort().map((key) => {
    const group = groups.get(key);
    return { key, revenue: group.cents / 100, payments: group.payments };
  });
}

export function getServiceStats(orders) {
  const stats = new Map();
  for (const order of orders.filter(isActive)) {
    for (const item of order.order_items ?? []) {
      const name = item.service_name;
      const row = stats.get(name) ?? { name, orders: 0, quantity: 0, cents: 0 };
      row.orders += 1;
      row.quantity += Number(item.quantity);
      row.cents += toCents(item.price) * Number(item.quantity);
      stats.set(name, row);
    }
  }
  const rows = [...stats.values()].sort((a, b) => b.cents - a.cents);
  const total = rows.reduce((sum, row) => sum + row.cents, 0);
  return rows.map(({ cents, ...row }) => ({
    ...row, revenue: cents / 100, pctOfRevenue: total ? (cents / total) * 100 : 0,
  }));
}

export function getAddonStats(orders) {
  const stats = new Map();
  for (const order of orders.filter(isActive)) {
    for (const item of order.order_addons ?? []) {
      const name = item.addon_name ?? 'Add-on';
      const row = stats.get(name) ?? { name, sold: 0, cents: 0 };
      row.sold += Number(item.quantity);
      row.cents += toCents(item.total);
      stats.set(name, row);
    }
  }
  return [...stats.values()]
    .sort((a, b) => b.cents - a.cents)
    .map(({ cents, ...row }) => ({ ...row, revenue: cents / 100 }));
}

export function getNeedsAttention(orders, { delayHours = 24 } = {}) {
  const ready = orders.filter((order) => order.status === 'done');
  const { unpaidCount, unpaidAmount } = getPaymentStats(orders);
  const delayed = orders.filter((order) => (
    order.status === 'pending' && Date.now() - new Date(order.created_at) > delayHours * 3600000
  ));
  const cancelled = orders.filter((order) => order.status === 'cancelled');

  return [
    { key: 'done', severity: 'positive', title: 'Ready for pickup', count: ready.length },
    { key: 'unpaid', severity: 'urgent', title: 'Unpaid orders', subtitle: `${formatPeso(unpaidAmount)} outstanding`, count: unpaidCount },
    { key: 'delayed', severity: 'warning', title: 'Delayed orders', count: delayed.length },
    { key: 'cancelled', severity: 'neutral', title: 'Voided orders', count: cancelled.length },
  ].filter(({ count }) => count);
}

// The shop's branches, for the branch picker and the branch comparison.
export async function fetchBranches(signal) {
  const { data, error } = await supabase.from('branches')
    .select('id, name, active')
    .order('name')
    .abortSignal(signal);
  if (error) throw error;
  return data;
}

// The latest order events (created, paid, ready, released, voided) with who did them.
export async function fetchRecentActivity(signal, limit = 8) {
  const [audit, staff] = await Promise.all([
    supabase.from('order_audit')
      .select('id, action, reason, recorded_at, recorded_by, recorded_by_email, orders!order_audit_order_fk(order_number, customer_name, total, subtotal, branch_id)')
      .order('recorded_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit * 3)
      .abortSignal(signal),
    supabase.from('staff_profiles').select('user_id, display_name').abortSignal(signal),
  ]);
  if (audit.error) throw audit.error;
  const names = new Map((staff.data ?? []).map((row) => [row.user_id, row.display_name]));
  return audit.data.map((row) => ({
    ...row,
    staffName: names.get(row.recorded_by) ?? row.recorded_by_email ?? 'Someone',
  }));
}

// Money collected and orders received per branch.
export function getBranchStats(branches, orders, payments) {
  return branches.map((branch) => {
    const branchOrders = orders.filter((order) => order.branch_id === branch.id);
    const branchPayments = payments.filter((payment) => payment.orders?.branch_id === branch.id);
    const stats = getPaymentStats(branchOrders, branchPayments);
    return {
      ...branch,
      collected: stats.paidAmount,
      orders: branchOrders.filter(isActive).length,
      unpaidAmount: stats.unpaidAmount,
      unpaidCount: stats.unpaidCount,
    };
  });
}

// Sales per hour (for one day) or per day (for longer periods), including empty slots.
export function getSalesSeries(payments, range) {
  const oneDay = range.end - range.start <= 24 * 60 * 60 * 1000;
  const buckets = new Map();
  if (oneDay) {
    for (let hour = 6; hour <= 21; hour += 1) buckets.set(hour, 0);
  } else {
    for (let time = range.start.getTime(); time < range.end.getTime(); time += 24 * 60 * 60 * 1000) {
      buckets.set(businessDateKey(new Date(time)), 0);
    }
  }
  const hourOf = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' });
  for (const payment of payments) {
    let key = oneDay ? Number(hourOf.format(new Date(payment.recorded_at))) : businessDateKey(payment.recorded_at);
    if (oneDay) key = Math.min(21, Math.max(6, key));
    if (buckets.has(key)) buckets.set(key, buckets.get(key) + toCents(payment.amount));
  }
  return { byHour: oneDay, points: [...buckets.entries()].map(([key, cents]) => ({ key, amount: cents / 100 })) };
}

// Money given away as discounts and free orders (regular price minus amount charged).
export function getDiscountStats(orders) {
  const discounted = orders.filter((order) => isActive(order) && Number(order.subtotal ?? order.total) > Number(order.total));
  return {
    count: discounted.length,
    amount: sumAmounts(discounted, (order) => Number(order.subtotal) - Number(order.total)),
    freeCount: discounted.filter((order) => Number(order.total) === 0).length,
  };
}

// Money collected per Manila day, for the calendar picker. Keys are YYYY-MM-DD.
export async function fetchDailyCollections(start, end, branchId) {
  const rows = await fetchInRange(
    'order_payments',
    'id, amount, recorded_at, orders!order_payments_order_fk(branch_id)',
    'recorded_at', start, end, supabase,
  );
  const days = new Map();
  for (const row of rows) {
    if (branchId && row.orders?.branch_id !== branchId) continue;
    const key = businessDateKey(row.recorded_at);
    days.set(key, (days.get(key) ?? 0) + toCents(row.amount));
  }
  return new Map([...days].map(([key, cents]) => [key, cents / 100]));
}

// Staff display names by user id.
export async function fetchStaffNames(signal) {
  const { data, error } = await supabase.from('staff_profiles').select('user_id, display_name').abortSignal(signal);
  if (error) throw error;
  return new Map(data.map((row) => [row.user_id, row.display_name]));
}

// The customers who spent the most: grouped by phone number, else by name.
export function getTopCustomers(orders, limit = 5) {
  const customers = new Map();
  for (const order of orders.filter(isActive)) {
    const phone = (order.customer_phone ?? '').replace(/[^0-9]/g, '');
    const key = phone || order.customer_name.trim().toLowerCase();
    const row = customers.get(key) ?? { key, name: order.customer_name, phone: order.customer_phone, orders: 0, cents: 0, unpaidCents: 0, last: order.created_at };
    row.orders += 1;
    row.cents += toCents(order.total);
    if (!order.payment_status) row.unpaidCents += toCents(order.total);
    if (order.created_at > row.last) { row.last = order.created_at; row.name = order.customer_name; }
    customers.set(key, row);
  }
  const all = [...customers.values()];
  return {
    total: all.length,
    repeat: all.filter((row) => row.orders > 1).length,
    top: all
      .sort((a, b) => b.cents - a.cents || b.orders - a.orders)
      .slice(0, limit)
      .map(({ cents, unpaidCents, ...row }) => ({ ...row, spent: cents / 100, unpaid: unpaidCents / 100 })),
  };
}

// Orders each person took and money each person recorded.
export function getStaffStats(orders, payments, names = new Map()) {
  const staff = new Map();
  const entry = (id, email) => {
    const key = id ?? email ?? 'unknown';
    if (!staff.has(key)) staff.set(key, { key, name: names.get(id) ?? email?.split('@')[0] ?? 'Someone', orders: 0, voided: 0, cents: 0 });
    return staff.get(key);
  };
  for (const order of orders) {
    const row = entry(order.created_by, order.created_by_email);
    if (isActive(order)) row.orders += 1;
    else row.voided += 1;
  }
  for (const payment of payments) entry(payment.recorded_by, payment.recorded_by_email).cents += toCents(payment.amount);
  return [...staff.values()]
    .map(({ cents, ...row }) => ({ ...row, collected: cents / 100 }))
    .sort((a, b) => b.collected - a.collected || b.orders - a.orders);
}

const weekdayOf = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', weekday: 'short' });
const hourOfDay = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' });
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Orders received per weekday (rows, Monday first) and opening hour (6am–9pm).
export function getBusyTimes(orders) {
  const grid = WEEKDAYS.map(() => Array.from({ length: 16 }, () => 0));
  for (const order of orders.filter(isActive)) {
    const date = new Date(order.created_at);
    const day = WEEKDAYS.indexOf(weekdayOf.format(date));
    const hour = Math.min(21, Math.max(6, Number(hourOfDay.format(date))));
    if (day >= 0) grid[day][hour - 6] += 1;
  }
  return grid;
}

// Voided orders and what they were worth.
export function getVoidStats(orders) {
  const voided = orders.filter((order) => order.status === 'cancelled');
  return { count: voided.length, amount: sumAmounts(voided, (order) => order.total) };
}
