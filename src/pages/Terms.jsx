import LegalPage, { ContactLine } from '../components/ui/LegalPage'
import { OPERATOR } from '../lib/operator'

// Terms of use for shops, written to be read in a minute. Have them checked for your business
// before launch.
export default function Terms() {
  return (
    <LegalPage title="Terms of use" updated="December 2026">
      <section>
        <h2>In short</h2>
        <p>
          {OPERATOR} gives your laundry shop the Labada app for a monthly fee. You use it to run your
          counter. Your shop&apos;s data stays yours.
        </p>
      </section>
      <section>
        <h2>Paying</h2>
        <ul>
          <li>The monthly fee is agreed when you sign up. A free trial ends on the date shown in the app.</li>
          <li>If a month is not paid, the shop can be paused. Nothing is deleted while it is paused, and it comes back as soon as it is paid.</li>
          <li>Text messages count against your monthly text limit.</li>
        </ul>
      </section>
      <section>
        <h2>Your part</h2>
        <ul>
          <li>Keep sign-in passwords private. Turn off staff who leave (Staff page).</li>
          <li>Tell your customers that you save their name and number, and why (see the Privacy notice).</li>
          <li>Keep a paper notebook ready for when the internet is down, and enter those orders later.</li>
        </ul>
      </section>
      <section>
        <h2>Our part</h2>
        <ul>
          <li>Keep the app working and your data safe, with regular backups.</li>
          <li>Tell you before big changes or price changes.</li>
          <li>Give you a copy of your data (Excel download on the Dashboard) whenever you want.</li>
        </ul>
      </section>
      <section>
        <h2>Limits</h2>
        <p>
          The app needs the internet. We are not responsible for losses caused by a lost connection, a phone
          that stops working, or mistakes typed into the app. Check your cash count at the end of every shift.
        </p>
      </section>
      <section>
        <h2>Stopping</h2>
        <p>You can stop any time. Ask us for a copy of your data first; after that it can be deleted.</p>
        <ContactLine />
      </section>
    </LegalPage>
  )
}
