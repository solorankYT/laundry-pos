import { supabase } from './supabase.js';
import { businessDateKey } from './dateRanges.js';
import { staffName } from './staffNames.js';

// What owners spend money on. `drawer` is cash taken out of the drawer during a shift,
// which the Cash page records; it is counted automatically and never entered twice.
// A salary paid from the drawer counts under Salaries.
export const EXPENSE_CATEGORIES = [
  { key: 'rent', label: 'Rent' },
  { key: 'salaries', label: 'Salaries' },
  { key: 'electricity', label: 'Electricity' },
  { key: 'water', label: 'Water' },
  { key: 'supplies', label: 'Supplies', hint: 'Detergent, fabric conditioner, plastic bags' },
  { key: 'lpg', label: 'LPG / gas' },
  { key: 'repairs', label: 'Repairs' },
  { key: 'other', label: 'Other' },
];
const DRAWER = { key: 'drawer', label: 'Cash from drawer' };

export function categoryLabel(key) {
  return (key === 'drawer' ? DRAWER : EXPENSE_CATEGORIES.find((item) => item.key === key))?.label ?? key;
}

const toCents = (amount) => Math.round(Number(amount || 0) * 100);

/**
 * Expenses for the days from startKey to endKey (inclusive, YYYY-MM-DD in Manila time):
 * the owner's entries plus cash taken out of the drawer. Each row:
 * { id, source: 'expense' | 'drawer', day, category, amount, note, branchId, recordedBy, at }
 */
export async function fetchExpenses({ start, end }, startKey, endKey) {
  const [entries, cashOuts] = await Promise.all([
    supabase.from('expenses')
      .select('id, branch_id, spent_on, category, amount, note, recorded_by, recorded_at')
      .gte('spent_on', startKey)
      .lte('spent_on', endKey)
      .order('spent_on', { ascending: false })
      .order('recorded_at', { ascending: false }),
    supabase.from('cash_outs')
      .select('id, amount, reason, kind, paid_to, recorded_at, recorded_by, cash_shifts(branch_id)')
      .gte('recorded_at', start.toISOString())
      .lt('recorded_at', end.toISOString())
      .order('recorded_at', { ascending: false }),
  ]);
  if (entries.error) throw entries.error;

  const rows = [
    ...entries.data.map((row) => ({
      id: row.id,
      source: 'expense',
      day: row.spent_on,
      category: row.category,
      amount: Number(row.amount),
      note: row.note,
      branchId: row.branch_id,
      recordedBy: row.recorded_by,
      at: row.recorded_at,
    })),
    // The drawer is optional: an older database without it just shows no cash-outs.
    ...(cashOuts.data ?? []).map((row) => ({
      id: `drawer-${row.id}`,
      source: 'drawer',
      day: businessDateKey(row.recorded_at),
      category: row.kind === 'salary' ? 'salaries' : 'drawer',
      amount: Number(row.amount),
      note: row.kind === 'salary' ? null : row.reason,
      paidTo: row.paid_to ?? null,
      branchId: row.cash_shifts?.branch_id ?? null,
      recordedBy: row.recorded_by,
      at: row.recorded_at,
    })),
  ];
  return rows.sort((a, b) => (b.day.localeCompare(a.day)) || b.at.localeCompare(a.at));
}

// The note shown with an expense; a salary from the drawer says who got it.
export function expenseNote(row, names) {
  return row.paidTo ? `Paid to ${staffName(names, row.paidTo)}` : row.note;
}

export function sumExpenses(rows) {
  return rows.reduce((sum, row) => sum + toCents(row.amount), 0) / 100;
}

// Totals per category, largest first.
export function expensesByCategory(rows) {
  const totals = new Map();
  for (const row of rows) totals.set(row.category, (totals.get(row.category) ?? 0) + toCents(row.amount));
  return [...totals.entries()]
    .map(([category, cents]) => ({ category, label: categoryLabel(category), amount: cents / 100 }))
    .sort((a, b) => b.amount - a.amount);
}

export async function saveExpense({ id = null, day, category, amount, note, branchId }) {
  const { data, error } = await supabase.rpc('save_expense', {
    p_id: id,
    p_spent_on: day,
    p_category: category,
    p_amount: amount,
    p_note: note?.trim() || null,
    p_branch_id: branchId || null,
  });
  if (error) throw error;
  return data;
}

export async function deleteExpense(id) {
  const { error } = await supabase.rpc('delete_expense', { p_id: id });
  if (error) throw error;
}
