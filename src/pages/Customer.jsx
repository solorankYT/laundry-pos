import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, NotebookPen, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import Pagination from '../components/ui/Pagination'
import CustomerSheet from '../components/customers/CustomerSheet'
import { ClaimTag, OrderStatus } from '../components/orders/orderUi'
import { button } from '../components/orders/buttons'
import { formatServices, isOrderPaid, orderCode, peso } from '../components/orders/orderData'
import { saveError } from '../components/settings/forms'
import {
  CUSTOMER_ORDERS_PAGE_SIZE, deleteCustomer, fetchCustomer, fetchCustomerOrders, initials, lastVisit, visitEvery,
} from '../lib/customers'
import EmptyState from '../components/ui/EmptyState'

const dateTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const longDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' })

export default function Customer() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { role } = useAuth()
  const [params, setParams] = useSearchParams()
  const page = Math.max(0, Number.parseInt(params.get('page') ?? '1', 10) - 1 || 0)
  const [customer, setCustomer] = useState({ id: null })
  const [history, setHistory] = useState({ key: null })
  const [editing, setEditing] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    fetchCustomer(id)
      .then(data => { if (active) setCustomer({ id, data, reload }) })
      .catch(() => { if (active) setCustomer({ id, error: true, reload }) })
    return () => { active = false }
  }, [id, reload])

  const historyKey = `${id}|${page}|${reload}`
  useEffect(() => {
    let active = true
    fetchCustomerOrders(id, page)
      .then(result => { if (active) setHistory({ key: historyKey, ...result }) })
      .catch(() => { if (active) setHistory({ key: historyKey, error: true }) })
    return () => { active = false }
  }, [id, page, historyKey])

  const current = customer.id === id ? customer : null
  const data = current?.data
  const orders = history.key === historyKey ? history : null

  if (current && !current.error && !data) {
    return (
      <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
        <BackLink />
        <p className="mt-6 text-sm text-uling">This customer was not found. They may have been removed.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <BackLink />

      {!current ? (
        <div role="status" aria-label="Loading" className="h-40 rounded-card bg-puti" />
      ) : current.error ? (
        <div className="rounded-card border border-line bg-surface px-5 py-10 text-center">
          <p className="text-sm text-uling">This customer could not be loaded. Check the connection.</p>
          <button type="button" onClick={() => setReload(value => value + 1)} className={`mt-3 ${button('secondary')}`}>Try again</button>
        </div>
      ) : (
        <>
          <header className="flex flex-wrap items-start gap-4">
            <span aria-hidden="true" className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-tina-50 text-section text-tina-ink">
              {initials(data.name)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-title text-uling">{data.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                {data.phone ? (
                  <a href={`tel:${data.phone.replace(/[^\d+]/g, '')}`} className="inline-flex min-h-12 items-center gap-1.5 font-medium text-tina-ink hover:underline">
                    <Phone size={20} aria-hidden="true" />{data.phone}
                  </a>
                ) : <span>No phone number</span>}
                <span aria-hidden="true">·</span>
                <span>Customer since {longDate.format(new Date(data.first_order_at ?? data.created_at))}</span>
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <button type="button" onClick={() => setEditing(true)} className={`flex-1 sm:flex-none ${button('secondary')}`}>
                <Pencil size={20} aria-hidden="true" />Edit
              </button>
              <Link to={`/orders?action=new&customer=${data.id}`} className={`flex-1 sm:flex-none ${button('primary')}`}>
                <Plus size={18} aria-hidden="true" />New order
              </Link>
            </div>
          </header>

          {data.notes && (
            <p className="flex gap-2.5 rounded-card border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning">
              <NotebookPen size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span className="whitespace-pre-line">{data.notes}</span>
            </p>
          )}

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Orders" value={data.order_count.toLocaleString()} note={data.order_count === 0 ? 'None yet' : `Last: ${lastVisit(data.last_order_at)}`} />
            <Stat label="Total spent" value={peso(data.total_spent)} note="Cancelled orders not counted" />
            <Stat
              label="Average order"
              value={data.order_count ? peso(Number(data.total_spent) / data.order_count) : '—'}
            />
            <Stat
              label="Comes back"
              value={visitEvery(data) ?? '—'}
              note={data.order_count < 2 ? 'Shown after the second order' : 'On average'}
            />
          </dl>
        </>
      )}

      <section aria-labelledby="history-heading" className="overflow-hidden rounded-card border border-line bg-surface">
        <div className="flex items-baseline justify-between gap-2 px-4 pb-3 pt-4 sm:px-5">
          <h2 id="history-heading" className="text-section text-uling">Order history</h2>
          {orders && !orders.error && <p className="text-sm text-muted">{orders.total.toLocaleString()} {orders.total === 1 ? 'order' : 'orders'}</p>}
        </div>

        {!orders ? (
          <ul role="status" aria-label="Loading orders" className="divide-y divide-line border-t border-line">
            {[0, 1, 2, 3].map(index => <li key={index} className="h-[68px] px-5 py-3"><div className="h-4 w-56 rounded-control bg-tina-50" /></li>)}
          </ul>
        ) : orders.error ? (
          <p role="alert" className="border-t border-line px-5 py-10 text-center text-sm text-danger">Orders could not be loaded. Check the connection, then reopen this page.</p>
        ) : orders.rows.length === 0 ? (
          <EmptyState className="border-t border-line" message="No orders yet for this customer." />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {orders.rows.map(order => {
              const voided = order.status === 'cancelled'
              return (
                <li key={order.id}>
                  <Link
                    to={`/orders?status=all&order=${order.id}`}
                    className="grid min-h-[68px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 hover:bg-puti sm:gap-x-4 sm:px-5 md:grid-cols-[auto_minmax(0,1fr)_104px_120px_20px]"
                  >
                    <ClaimTag code={orderCode(order)} size="sm" />
                    <span className="min-w-0">
                      <span className={`block truncate text-sm font-medium ${voided ? 'text-muted line-through' : 'text-uling'}`}>{formatServices(order.order_items)}</span>
                      <span className="block truncate text-sm text-muted">
                        {dateTime.format(new Date(order.created_at))}
                        <span className="md:hidden"> · {voided ? 'Cancelled' : isOrderPaid(order) ? 'Paid' : 'Not paid'}</span>
                      </span>
                    </span>
                    <span className="hidden md:block"><OrderStatus status={order.status} /></span>
                    <span className="text-right">
                      <span className={`num block text-sm font-semibold ${voided ? 'text-muted line-through' : 'text-uling'}`}>{peso(order.total)}</span>
                      {!voided && (
                        <span className={`hidden text-xs font-medium md:block ${isOrderPaid(order) ? 'text-success' : 'text-warning'}`}>
                          {isOrderPaid(order) ? 'Paid' : 'Not paid'}
                        </span>
                      )}
                    </span>
                    <ChevronRight size={18} aria-hidden="true" className="hidden text-muted md:block" />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}

        {orders && !orders.error && (
          <Pagination
            page={page}
            pageSize={CUSTOMER_ORDERS_PAGE_SIZE}
            total={orders.total}
            noun="orders"
            label="Order history pages"
            onChange={value => setParams(value > 0 ? { page: String(value + 1) } : {}, { replace: true })}
            className="border-t border-line px-4 py-3 sm:px-5"
          />
        )}
      </section>

      {role === 'manager' && data && (
        <DeleteCustomer
          id={data.id}
          name={data.name}
          hasOrders={Boolean(orders?.total)}
          onDeleted={() => navigate('/customers', { replace: true })}
        />
      )}

      {editing && data && (
        <CustomerSheet
          customer={data}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setReload(value => value + 1) }}
        />
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Link to="/customers" className="-ml-2 inline-flex h-12 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-muted hover:bg-puti hover:text-uling">
      <ArrowLeft size={18} aria-hidden="true" />Customers
    </Link>
  )
}

function Stat({ label, value, note }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <dt className="text-sm font-medium text-muted">{label}</dt>
      <dd className="num mt-1 truncate text-section text-uling">{value}</dd>
      {note && <dd className="mt-0.5 truncate text-xs text-muted">{note}</dd>}
    </div>
  )
}

// Owners only. Their orders stay, with the name and phone they were taken with.
function DeleteCustomer({ id, name, hasOrders, onDeleted }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    try {
      await deleteCustomer(id)
      onDeleted()
    } catch (caught) {
      setError(saveError(caught))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {confirming ? (
        <>
          <span className="text-sm text-uling">
            Delete {name}?{hasOrders && ' Their orders stay, but no longer count for a customer.'}
          </span>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={button('secondary')}>Keep</button>
          <button type="button" onClick={remove} disabled={busy} className={button('danger')}>{busy ? 'Deleting…' : 'Delete'}</button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={button('quiet')}>
          <Trash2 size={20} aria-hidden="true" />Delete customer
        </button>
      )}
    </div>
  )
}
