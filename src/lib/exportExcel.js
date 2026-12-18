import * as XLSX from 'xlsx';
import {
  fetchReportData,
  getDailyClose,
  getServiceStats,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  summarizeReport,
} from './dashboardData.js';
import { fetchStaffNames, staffName } from './staffNames.js';
import { categoryLabel, expenseNote, fetchExpenses, sumExpenses } from './expenses.js';
import { businessDateKey, BUSINESS_TIME_ZONE, formatRangeLabel, formatDateTime } from './dateRanges.js';

const PESO_FMT = '"₱"#,##0.00';

function reportSheet(title, rangeLabel, columns, rows, { currencyCols = [], total } = {}) {
  const headerRow = 4;
  const headings = [
    [title],
    [rangeLabel + ' (Asia/Manila)'],
    [`Generated ${new Date().toLocaleString('en-PH', { timeZone: BUSINESS_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })}`],
    [],
    columns,
  ];
  const ws = XLSX.utils.aoa_to_sheet([...headings, ...rows, ...(total ? [total] : [])]);
  ws['!cols'] = columns.map((column) => ({ wch: Math.max(column.length + 3, 18) }));
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: headerRow, c: 0 },
      e: { r: headerRow + rows.length, c: columns.length - 1 },
    }),
  };
  for (let row = headerRow + 1; row <= headerRow + rows.length + (total ? 1 : 0); row++) {
    for (const col of currencyCols) {
      const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })];
      if (cell?.t === 'n') cell.z = PESO_FMT;
    }
  }
  return ws;
}

function orderDetails(orders, rangeLabel, names) {
  const columns = ['Claim Number', 'Date', 'Time', 'Customer', 'Services', 'Add-ons', 'Order Value', 'Balance Due', 'Payment', 'Status', 'Taken By'];
  const rows = orders.map((order) => {
    const { date, time } = formatDateTime(order.created_at);
    const services = order.order_items?.map((item) => `${item.service_name} ×${item.quantity}`).join(', ');
    const addons = order.order_addons?.map((item) => `${item.addon_name ?? 'Add-on'} ×${item.quantity}`).join(', ');
    const isVoided = order.status === 'cancelled';
    return [
      order.order_number ?? order.id,
      date,
      time,
      order.customer_name,
      services ?? '',
      addons ?? '',
      Number(order.total),
      isVoided || order.payment_status ? 0 : Number(order.total),
      isVoided ? 'Cancelled' : order.payment_status ? 'Paid' : 'Unpaid',
      ORDER_STATUS_LABELS[order.status] ?? order.status,
      staffName(names, order.created_by, order.created_by_email ?? ''),
    ];
  });
  return reportSheet('Orders opened in this period', rangeLabel, columns, rows, { currencyCols: [6, 7] });
}

function paymentDetails(payments, rangeLabel, names) {
  const columns = ['Date', 'Time', 'Claim Number', 'Customer', 'Amount Collected', 'Method', 'Cashier'];
  const rows = payments.map((payment) => {
    const { date, time } = formatDateTime(payment.recorded_at);
    return [
      date,
      time,
      payment.orders?.order_number ?? payment.order_id,
      payment.orders?.customer_name ?? '',
      Number(payment.amount),
      PAYMENT_METHOD_LABELS[payment.method] ?? payment.method,
      staffName(names, payment.recorded_by, payment.recorded_by_email ?? ''),
    ];
  });
  const { revenue } = summarizeReport([], payments);
  return reportSheet('Payments collected in this period', rangeLabel, columns, rows, {
    currencyCols: [4],
    total: ['Total', '', '', '', revenue],
  });
}

function dailyClose(orders, payments, rangeLabel) {
  const columns = ['Business Day', 'Orders Opened', 'Cancelled Orders', 'Order Value', 'Cash Collected', 'GCash Collected', 'Other Collected', 'Total Collected', 'Outstanding on Orders Opened'];
  function closeRow(label, report) {
    const methods = Object.fromEntries(report.collections.byMethod.map(({ method, amount }) => [method, amount]));
    return [
      label, report.totalOrders, report.cancelledCount, report.orderValue,
      methods.cash, methods.gcash, methods.other, report.revenue, report.unpaidAmount,
    ];
  }
  const rows = getDailyClose(orders, payments).map((report) => closeRow(report.day, report));
  return reportSheet('Daily Close', rangeLabel, columns, rows, {
    currencyCols: [3, 4, 5, 6, 7, 8],
    total: closeRow('Total', summarizeReport(orders, payments)),
  });
}

function serviceDetails(orders, rangeLabel) {
  const columns = ['Service', 'Orders', 'Quantity', 'Order Value', '% of Service Value'];
  const rows = getServiceStats(orders).map((service) => [
    service.name, service.orders, service.quantity, service.revenue, `${service.pctOfRevenue.toFixed(1)}%`,
  ]);
  return reportSheet('Service Performance', rangeLabel, columns, rows, { currencyCols: [3] });
}

function customerDetails(orders, rangeLabel) {
  const byName = new Map();
  for (const order of orders) {
    if (!order.customer_name || order.status === 'cancelled') continue;
    const row = byName.get(order.customer_name) ?? { orders: 0, cents: 0, last: order.created_at };
    row.orders += 1;
    row.cents += Math.round(Number(order.total) * 100);
    if (new Date(order.created_at) > new Date(row.last)) row.last = order.created_at;
    byName.set(order.customer_name, row);
  }
  const rows = [...byName.entries()].map(([name, { orders: count, cents, last }]) => [
    name, count, cents / 100, formatDateTime(last).date,
  ]);
  return reportSheet('Orders by Customer Name', rangeLabel, ['Customer Name', 'Orders', 'Order Value', 'Last Order'], rows, { currencyCols: [2] });
}

// Money collected, expenses and profit, then every expense in the period.
function profitSheet(payments, expenses, rangeLabel, names) {
  const collected = summarizeReport([], payments).revenue;
  const spent = sumExpenses(expenses);
  const summary = [
    ['Money collected', collected],
    ['Expenses', spent],
    [spent > collected ? 'Loss' : 'Profit', Math.round((collected - spent) * 100) / 100],
    [],
    ['Date', 'What for', 'Note', 'Amount', 'Source', 'Recorded by'],
  ];
  const rows = expenses.map((row) => [
    row.day,
    categoryLabel(row.category),
    expenseNote(row, names) ?? '',
    row.amount,
    row.source === 'drawer' ? 'Cash drawer' : 'Expense entry',
    staffName(names, row.recordedBy, ''),
  ]);
  const headings = [
    ['Profit & Expenses'],
    [rangeLabel + ' (Asia/Manila)'],
    [`Generated ${new Date().toLocaleString('en-PH', { timeZone: BUSINESS_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })}`],
    [],
  ];
  const ws = XLSX.utils.aoa_to_sheet([...headings, ...summary, ...rows, ['Total expenses', '', '', spent]]);
  ws['!cols'] = [{ wch: 18 }, { wch: 18 }, { wch: 32 }, { wch: 14 }, { wch: 16 }, { wch: 18 }];
  const firstRow = headings.length;
  for (let row = firstRow; row < firstRow + 3; row++) {
    const cell = ws[XLSX.utils.encode_cell({ r: row, c: 1 })];
    if (cell?.t === 'n') cell.z = PESO_FMT;
  }
  const listStart = firstRow + summary.length;
  for (let row = listStart; row <= listStart + rows.length; row++) {
    const cell = ws[XLSX.utils.encode_cell({ r: row, c: 3 })];
    if (cell?.t === 'n') cell.z = PESO_FMT;
  }
  return ws;
}

export function buildReportWorkbook({ reportType, range, data, hasCustomerData = true, names = new Map() }) {
  const rangeLabel = formatRangeLabel(range.start, range.end);
  const workbook = XLSX.utils.book_new();
  const { orders, payments } = data;
  const sheets = {
    daily_summary: () => ['Daily Close', dailyClose(orders, payments, rangeLabel)],
    payments: () => ['Payments', paymentDetails(payments, rangeLabel, names)],
    orders: () => ['Orders', orderDetails(orders, rangeLabel, names)],
    services: () => ['Services', serviceDetails(orders, rangeLabel)],
    customers: () => ['Customers', customerDetails(orders, rangeLabel)],
    profit: () => ['Profit', profitSheet(payments, data.expenses ?? [], rangeLabel, names)],
  };
  const types = {
    full: ['daily_summary', 'payments', 'orders', 'services', ...(hasCustomerData ? ['customers'] : []), ...(data.expenses ? ['profit'] : [])],
    sales: ['daily_summary', 'payments'],
  }[reportType] ?? [reportType];

  for (const type of types) {
    const build = sheets[type];
    if (!build) throw new Error(`Unknown report type: ${type}`);
    const [name, sheet] = build();
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return workbook;
}

export async function exportToExcel({ reportType, range, data, filters = {}, hasCustomerData = true }) {
  const report = data ?? await fetchReportData(range);
  let { orders, payments } = report;
  if (filters.status || filters.paymentStatus) {
    orders = orders.filter((order) => {
      const paymentStatus = order.payment_status ? 'paid' : 'unpaid';
      return (!filters.status || order.status === filters.status)
        && (!filters.paymentStatus || paymentStatus === filters.paymentStatus);
    });
    const ids = new Set(orders.map((order) => order.id));
    payments = payments.filter((payment) => ids.has(payment.order_id));
  }

  const names = await fetchStaffNames().catch(() => new Map());
  const start = businessDateKey(range.start);
  const end = businessDateKey(new Date(range.end.getTime() - 1));
  // The profit report needs expenses; the full report adds them when they can be read.
  let expenses = null;
  if (reportType === 'profit') expenses = await fetchExpenses(range, start, end);
  else if (reportType === 'full') expenses = await fetchExpenses(range, start, end).catch(() => null);
  const workbook = buildReportWorkbook({ reportType, range, data: { orders, payments, expenses }, hasCustomerData, names });
  const period = start === end ? start : `${start}_to_${end}`;
  const name = reportType.replaceAll('_', '-');
  const fileName = `Laundry-POS-${name}-${period}.xlsx`;
  XLSX.writeFile(workbook, fileName);
  return fileName;
}
