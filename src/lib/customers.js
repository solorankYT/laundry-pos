import { supabase } from './supabase'
import { searchPattern } from '../components/orders/orderData'

export const CUSTOMER_PAGE_SIZE = 25
export const CUSTOMER_ORDERS_PAGE_SIZE = 10

const CUSTOMER_COLUMNS = 'id,name,phone,notes,order_count,total_spent,first_order_at,last_order_at,created_at'

export const CUSTOMER_SORTS = [
  { value: 'recent', label: 'Recent' },
  { value: 'name', label: 'A–Z' },
  { value: 'orders', label: 'Most orders' },
]

// One page of the shop's customers. The database keeps each customer's order count and
// spending up to date, so sorting and paging stay fast however many orders the shop has.
export async function fetchCustomers({ search = '', sort = 'recent', page = 0, pageSize = CUSTOMER_PAGE_SIZE, signal }) {
  let query = supabase.from('customers').select(CUSTOMER_COLUMNS, { count: 'exact' })
  const term = search.trim()
  if (term) query = query.ilike('search_text', searchPattern(term))
  if (sort === 'name') {
    query = query.order('name_key', { ascending: true })
  } else if (sort === 'orders') {
    query = query.order('order_count', { ascending: false }).order('last_order_at', { ascending: false, nullsFirst: false })
  } else {
    query = query.order('last_order_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
  }
  query = query.order('id', { ascending: true })
  if (signal) query = query.abortSignal(signal)

  const start = page * pageSize
  const { data, error, count } = await query.range(start, start + pageSize - 1)
  if (error) throw error
  return { rows: data ?? [], total: count ?? 0 }
}

export async function fetchCustomer(id) {
  const { data, error } = await supabase.from('customers').select(CUSTOMER_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

const HISTORY_COLUMNS = `id,order_number,status,total,subtotal,payment_status,created_at,
  order_items!order_items_order_fk(service_name,quantity,pricing)`

// One page of a customer's orders, newest first.
export async function fetchCustomerOrders(customerId, page = 0, pageSize = CUSTOMER_ORDERS_PAGE_SIZE) {
  const start = page * pageSize
  const { data, error, count } = await supabase
    .from('orders')
    .select(HISTORY_COLUMNS, { count: 'exact' })
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(start, start + pageSize - 1)
  if (error) throw error
  return { rows: data ?? [], total: count ?? 0 }
}

// A few matches for the New order form, best known customers first.
export async function searchCustomers(term, { limit = 5, signal } = {}) {
  const value = term.trim()
  if (value.length < 2) return []
  let query = supabase
    .from('customers')
    .select('id,name,phone,notes,order_count,last_order_at')
    .ilike('search_text', searchPattern(value))
    .order('order_count', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit)
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw error
  return data ?? []
}

export async function saveCustomer({ id = null, name, phone = '', notes = '' }) {
  const { data, error } = await supabase.rpc('save_customer', {
    p_id: id,
    p_name: name,
    p_phone: phone.trim() || null,
    p_notes: notes.trim() || null,
  })
  if (error) throw error
  return data
}

export async function deleteCustomer(id) {
  const { error } = await supabase.rpc('delete_customer', { p_id: id })
  if (error) throw error
}

// "Every 9 days" from the first and last visit; null until there are two orders.
export function visitEvery(customer) {
  if (!customer?.first_order_at || customer.order_count < 2) return null
  const span = Date.parse(customer.last_order_at) - Date.parse(customer.first_order_at)
  const days = span / 86_400_000 / (customer.order_count - 1)
  const rounded = Math.round(days)
  return rounded <= 1 ? 'Every day' : `Every ${rounded} days`
}

const shortDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' })

export function lastVisit(value) {
  if (!value) return 'No orders yet'
  const days = Math.floor((Date.now() - Date.parse(value)) / 86_400_000)
  if (days < 1) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return shortDate.format(new Date(value))
}

export function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
}
