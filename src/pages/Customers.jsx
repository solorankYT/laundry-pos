import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus, Search, UserRound, X } from 'lucide-react'
import Pagination from '../components/ui/Pagination'
import CustomerSheet from '../components/customers/CustomerSheet'
import { button } from '../components/orders/buttons'
import { peso } from '../components/orders/orderData'
import { CUSTOMER_PAGE_SIZE, CUSTOMER_SORTS, fetchCustomers, initials, lastVisit } from '../lib/customers'

export default function Customers() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const sort = CUSTOMER_SORTS.some(option => option.value === params.get('sort')) ? params.get('sort') : 'recent'
  const page = Math.max(0, Number.parseInt(params.get('page') ?? '1', 10) - 1 || 0)
  const [searchText, setSearchText] = useState(search)
  const [state, setState] = useState({ key: null })
  const [adding, setAdding] = useState(false)
  const [retry, setRetry] = useState(0)
  const key = `${search}|${sort}|${page}|${retry}`

  function update(changes) {
    const next = new URLSearchParams(params)
    for (const [name, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(name)
      else next.set(name, value)
    }
    setParams(next, { replace: true })
  }

  // Wait for a pause in typing before searching, then start again from page 1.
  useEffect(() => {
    if (searchText.trim() === search) return
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params)
      if (searchText.trim()) next.set('q', searchText.trim())
      else next.delete('q')
      next.delete('page')
      setParams(next, { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText, search, params, setParams])

  useEffect(() => {
    const controller = new AbortController()
    fetchCustomers({ search, sort, page, signal: controller.signal })
      .then(result => setState({ key, ...result }))
      .catch(() => { if (!controller.signal.aborted) setState({ key, error: true }) })
    return () => controller.abort()
  }, [key, search, sort, page])

  const loaded = state.key === key ? state : null
  // A page past the end (after a search narrowed the list): go back to the last page.
  useEffect(() => {
    if (loaded && !loaded.error && loaded.rows.length === 0 && page > 0 && loaded.total > 0) {
      update({ page: String(Math.ceil(loaded.total / CUSTOMER_PAGE_SIZE)) })
    }
  })

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">Customers</h1>
          <p className="mt-1 text-[15px] text-ink-600">Regulars are filled in for you when you start a new order.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className={`w-full sm:w-auto ${button('primary')}`}>
          <Plus size={18} aria-hidden="true" />
          Add customer
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-72">
          <span className="sr-only">Search customers</span>
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="search"
            value={searchText}
            onChange={event => setSearchText(event.target.value)}
            placeholder="Search name or phone number"
            className="block h-12 w-full rounded-[10px] border border-ink-200 bg-surface pl-10 pr-11 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none focus:border-bluing-500 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchText && (
            <button type="button" onClick={() => setSearchText('')} aria-label="Clear search" className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-ink-500 hover:bg-ink-100">
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </label>
        <div role="radiogroup" aria-label="Sort customers" className="flex rounded-[12px] bg-ink-100 p-1">
          {CUSTOMER_SORTS.map(option => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={sort === option.value}
              onClick={() => update({ sort: option.value === 'recent' ? null : option.value, page: null })}
              className={`h-10 rounded-[9px] px-3.5 text-sm font-semibold transition-colors ${sort === option.value ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <section aria-label="Customer list" className="overflow-hidden rounded-2xl border border-ink-200 bg-surface">
        <div className="hidden grid-cols-[minmax(0,2fr)_96px_minmax(0,1fr)_minmax(0,1fr)_24px] gap-x-4 bg-ink-50 px-5 py-2.5 text-xs font-medium text-ink-500 md:grid">
          <span>Customer</span>
          <span className="text-right">Orders</span>
          <span className="text-right">Total spent</span>
          <span>Last order</span>
          <span />
        </div>

        {!loaded ? (
          <ul role="status" aria-label="Loading customers" className="divide-y divide-ink-100 animate-pulse">
            {Array.from({ length: 8 }, (_, index) => (
              <li key={index} className="flex h-[68px] items-center gap-3 px-5">
                <div className="h-10 w-10 rounded-full bg-ink-100" />
                <div className="h-4 w-48 rounded bg-ink-100" />
              </li>
            ))}
          </ul>
        ) : loaded.error ? (
          <div className="px-5 py-12 text-center">
            <p className="text-[15px] text-ink-700">Customers could not be loaded. Check the connection.</p>
            <button type="button" onClick={() => setRetry(value => value + 1)} className={`mt-3 ${button('secondary')}`}>Try again</button>
          </div>
        ) : loaded.rows.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <UserRound size={32} aria-hidden="true" className="mx-auto text-ink-300" />
            <p className="mt-3 text-[15px] font-semibold text-ink-800">{search ? `No customer matches “${search}”` : 'No customers yet'}</p>
            <p className="mt-1 text-sm text-ink-500">
              {search ? 'Check the spelling or search by phone number.' : 'Customers are added automatically with their first order, or tap Add customer.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-ink-100">
            {loaded.rows.map(customer => (
              <li key={customer.id}>
                <Link
                  to={`/customers/${customer.id}`}
                  className="grid min-h-[68px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 hover:bg-ink-50 sm:px-5 md:grid-cols-[minmax(0,2fr)_96px_minmax(0,1fr)_minmax(0,1fr)_24px]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-bluing-50 text-sm font-bold text-bluing-700">
                      {initials(customer.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold text-ink-900">{customer.name}</span>
                      <span className="block truncate text-sm text-ink-500">
                        {customer.phone || 'No phone number'}
                        <span className="md:hidden"> · {lastVisit(customer.last_order_at)}</span>
                      </span>
                    </span>
                  </span>
                  <span className="text-right md:contents">
                    <span className="figure block text-[15px] font-semibold text-ink-900 md:text-right">
                      {customer.order_count.toLocaleString()}
                      <span className="font-normal text-ink-500 md:hidden"> {customer.order_count === 1 ? 'order' : 'orders'}</span>
                    </span>
                    <span className="figure block text-sm text-ink-500 md:text-right md:text-[15px] md:text-ink-800">{peso(customer.total_spent)}</span>
                    <span className="hidden text-left text-[15px] text-ink-700 md:block">{lastVisit(customer.last_order_at)}</span>
                    <ChevronRight size={18} aria-hidden="true" className="hidden text-ink-400 md:block" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {loaded && !loaded.error && (
          <Pagination
            page={page}
            pageSize={CUSTOMER_PAGE_SIZE}
            total={loaded.total}
            noun="customers"
            label="Customer pages"
            onChange={value => update({ page: value > 0 ? String(value + 1) : null })}
            className="border-t border-ink-100 px-4 py-3 sm:px-5"
          />
        )}
      </section>

      {adding && (
        <CustomerSheet
          onClose={() => setAdding(false)}
          onSaved={id => navigate(`/customers/${id}`)}
        />
      )}
    </div>
  )
}
