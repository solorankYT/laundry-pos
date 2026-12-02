import UsersTable from '../components/dashboard/UsersTable'

export default function User() {
  return (
    <section className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">Staff</h1>
        <p className="mt-1 text-sm text-ink-500">Everyone who can sign in to this shop. Ask the app administrator to add or remove someone.</p>
      </div>
      <UsersTable />
    </section>
  )
}
