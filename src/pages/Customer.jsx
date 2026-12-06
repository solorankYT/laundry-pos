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
        <p className="mt-6 text-[15px] text-ink-700">This customer was not found. They may have been removed.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <BackLink />

      {!current ? (
        <div role="status" aria-label="Loading" className="h-40 animate-pulse rounded-2xl bg-ink-100" />
      ) : current.error ? (
        <div className="rounded-2xl border border-ink-200 bg-surface px-5 py-10 text-center">
          <p className="text-[15px] text-ink-700">This customer could not be loaded. Check the connection.</p>
          <button type="button" onClick={() => setReload(value => value + 1)} className={`mt-3 ${button('secondary')}`}>Try again</button>
        </div>
      ) : (
        <>
          <header className="flex flex-wrap items-start gap-4">
            <span aria-hidden="true" className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-bluing-50 text-xl font-bold text-bluing-700">
              {initials(data.name)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-2xl font-bold text-ink-900 sm:text-3xl">{data.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-ink-600">
                {data.phone ? (
                  <a href={`tel:${data.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 font-medium text-bluing-700 hover:underline">
                    <Phone size={15} aria-hidden="true" />{data.phone}
                  </a>
                ) : <span>No phone number</span>}
                <span aria-hidden="true">·</span>
                <span>Customer since {longDate.format(new Date(data.first_order_at ?? data.created_at))}</span>
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <button type="button" onClick={() => setEditing(true)} className={`flex-1 sm:flex-none ${button('secondary')}`}>
                <Pencil size={16} aria-hidden="true" />Edit
              </button>
              <Link to={`/orders?action=new&customer=${data.id}`} className={`flex-1 sm:flex-none ${button('primary')}`}>
                <Plus size={18} aria-hidden="true" />New order
              </Link>
            </div>
          </header>

          {data.notes && (
            <p className="flex gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[15px] text-amber-900">
              <NotebookPen size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span className="whitespace-pre-line">{data.notes}</span>
            </p>
          )}

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Orders" value={data.order_count.toLocaleString()} note={data.order_count === 0 ? 'None yet' : `Last: ${lastVisit(data.last_order_at)}`} />
            <Stat label="Total spent" value={peso(data.total_spent)} note="Voided orders not counted" />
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

      <section aria-labelledby="history-heading" className="overflow-hidden rounded-2xl border border-ink-200 bg-surface">
        <div className="flex items-baseline justify-between gap-2 px-4 pb-3 pt-4 sm:px-5">
          <h2 id="history-heading" className="text-lg font-semibold text-ink-900">Order history</h2>
          {orders && !orders.error && <p className="text-sm text-ink-500">{orders.total.toLocaleString()} {orders.total === 1 ? 'order' : 'orders'}</p>}
        </div>

        {!orders ? (
          <ul role="status" aria-label="Loading orders" className="divide-y divide-ink-100 border-t border-ink-100 animate-pulse">
            {[0, 1, 2, 3].map(index => <li key={index} className="h-[68px] px-5 py-3"><div className="h-4 w-56 rounded bg-ink-100" /></li>)}
          </ul>
        ) : orders.error ? (
          <p className="border-t border-ink-100 px-5 py-10 text-center text-[15px] text-ink-700">Orders could not be loaded. Check the connection.</p>
        ) : orders.rows.length === 0 ? (
          <p className="border-t border-ink-100 px-5 py-10 text-center text-[15px] text-ink-500">No orders yet. Tap <b>New order</b> to start one with their details filled in.</p>
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {orders.rows.map(order => {
              const voided = order.status === 'cancelled'
              return (
                <li key={order.id}>
                  <Link
                    to={`/orders?status=all&order=${order.id}`}
                    className="grid min-h-[68px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 hover:bg-ink-50 sm:gap-x-4 sm:px-5 md:grid-cols-[auto_minmax(0,1fr)_104px_120px_20px]"
                  >
                    <ClaimTag code={orderCode(order)} size="sm" />
                    <span className="min-w-0">
                      <span className={`block truncate text-[15px] font-medium ${voided ? 'text-ink-500 line-through' : 'text-ink-900'}`}>{formatServices(order.order_items)}</span>
                      <span className="block truncate text-sm text-ink-500">
                        {dateTime.format(new Date(order.created_at))}
                        <span className="md:hidden"> · {voided ? 'Voided' : isOrderPaid(order) ? 'Paid' : 'Not paid'}</span>
                      </span>
                    </span>
                    <span className="hidden md:block"><OrderStatus status={order.status} /></span>
                    <span className="text-right">
                      <span className={`figure block text-[15px] font-semibold ${voided ? 'text-ink-400 line-through' : 'text-ink-900'}`}>{peso(order.total)}</span>
                      {!voided && (
                        <span className={`hidden text-xs font-medium md:block ${isOrderPaid(order) ? 'text-green-700' : 'text-amber-700'}`}>
                          {isOrderPaid(order) ? 'Paid' : 'Not paid'}
                        </span>
                      )}
                    </span>
                    <ChevronRight size={18} aria-hidden="true" className="hidden text-ink-400 md:block" />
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
            className="border-t border-ink-100 px-4 py-3 sm:px-5"
          />
        )}
      </section>

      {role === 'manager' && data && data.order_count === 0 && orders?.total === 0 && (
        <DeleteCustomer id={data.id} name={data.name} onDeleted={() => navigate('/customers', { replace: true })} />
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
    <Link to="/customers" className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-[10px] px-2 text-[15px] font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900">
      <ArrowLeft size={18} aria-hidden="true" />Customers
    </Link>
  )
}

function Stat({ label, value, note }) {
  return (
    <div className="rounded-2xl border border-ink-200 bg-surface p-4">
      <dt className="text-sm font-medium text-ink-500">{label}</dt>
      <dd className="figure mt-1 truncate text-xl font-bold text-ink-900 sm:text-2xl">{value}</dd>
      {note && <dd className="mt-0.5 truncate text-xs text-ink-500">{note}</dd>}
    </div>
  )
}

// Only a customer with no orders can be removed, so no order loses its customer.
function DeleteCustomer({ id, name, onDeleted }) {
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
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {confirming ? (
        <>
          <span className="text-sm text-ink-700">Remove {name}?</span>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={button('secondary')}>Keep</button>
          <button type="button" onClick={remove} disabled={busy} className={button('danger')}>{busy ? 'Removing…' : 'Remove'}</button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={button('quiet')}>
          <Trash2 size={16} aria-hidden="true" />Remove customer
        </button>
      )}
    </div>
  )
}
