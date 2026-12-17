import LegalPage, { ContactLine } from '../components/ui/LegalPage'
import { OPERATOR } from '../lib/operator'

// Privacy notice, written to be read in a minute. Have it checked against the Data Privacy Act
// of 2012 (RA 10173) for your business before launch.
export default function Privacy() {
  return (
    <LegalPage title="Privacy notice" updated="December 2026">
      <section>
        <h2>In short</h2>
        <p>
          Laundry shops use Labada to keep track of orders. The shop decides what is saved about its
          customers. {OPERATOR} runs the app for the shop and keeps the data safe. We never sell it.
        </p>
      </section>
      <section>
        <h2>What is saved</h2>
        <ul>
          <li><b>Customers:</b> name, mobile number (optional), orders, notes the shop writes, and payments.</li>
          <li><b>Shop staff:</b> name, sign-in email, and what they did in the app (for example, who took an order).</li>
          <li><b>Error reports:</b> when the app crashes, the error and the page, so it can be fixed. No customer details.</li>
        </ul>
      </section>
      <section>
        <h2>Why</h2>
        <ul>
          <li>To take orders, print claim stubs, and know who to give the laundry back to.</li>
          <li>To text customers when their laundry is ready, if the shop turned texts on.</li>
          <li>To count the cash and show the shop owner their sales.</li>
        </ul>
      </section>
      <section>
        <h2>Who can see it</h2>
        <p>
          Only the shop&apos;s own staff, and {OPERATOR} when needed to run or fix the app. Other shops can never
          see it. Text messages are sent through an SMS company that only receives the number and the message.
        </p>
      </section>
      <section>
        <h2>How long it is kept</h2>
        <p>As long as the shop uses Labada. A shop can ask for its data to be deleted when it stops.</p>
      </section>
      <section>
        <h2>Your rights</h2>
        <p>
          Under the Data Privacy Act of 2012, you can ask to see, correct or delete your details.
          Customers can ask the laundry shop directly, or contact us.
        </p>
        <ContactLine />
      </section>
    </LegalPage>
  )
}
