import LegalPage, { LegalLink, LegalList, LegalSection } from "@/components/LegalPage";

/** Terms of sale for an event (api-deejaytools ADR-0017). They say only what the app does. */
export default function TermsPage() {
  return (
    <LegalPage title="Terms of sale" updated="December 8, 2026">
      <p>
        These are the terms for buying an event on DeejayTools.com, which is run by Kaiano Levine. By paying, you agree
        to them.
      </p>

      <LegalSection title="What you buy">
        <LegalList>
          <li>
            One payment adds one event, on the dates you enter. Next year&apos;s event is a new purchase. There is no
            subscription, and nothing renews.
          </li>
          <li>
            You become the event&apos;s event manager. You can run its floor trials, take in music and registrations, and
            give DJs and coordinators access to it.
          </li>
          <li>You can change the event&apos;s name at any time.</li>
          <li>
            You can move its first and last day by up to 30 days from the dates you bought it with. To move it further,{" "}
            <LegalLink to="/feedback">ask us</LegalLink>.
          </li>
          <li>Your event is public as soon as the payment is confirmed. Nobody reviews it first.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Paying">
        <p>
          The price is shown before you pay. You pay on Stripe&apos;s page, and Stripe handles your card: we never see or
          keep its number. If you paid and your event was not added, <LegalLink to="/feedback">tell us</LegalLink> and we
          will put it right.
        </p>
      </LegalSection>

      <LegalSection title="Refunds">
        <p>
          Refunds are decided case by case. See the <LegalLink to="/refunds">refund policy</LegalLink>. Deleting your
          event does not refund it.
        </p>
      </LegalSection>

      <LegalSection title="Your side">
        <LegalList>
          <li>Add only an event that you run, or that you have been asked to add.</li>
          <li>
            Bring in only names and details you are allowed to use, and use what dancers send you only for your event.
          </li>
          <li>You decide who gets access to your event, and you are responsible for what they do with it.</li>
        </LegalList>
        <p>We may remove an event that breaks these terms or the law.</p>
      </LegalSection>

      <LegalSection title="Our side">
        <p>
          We do our best to keep the site running, above all while events are on. We can&apos;t promise that it will
          never be down or make a mistake, so keep your own copy of anything your event can&apos;t do without.
        </p>
        <p>
          If we change these terms, the version you agreed to when you paid still holds for that event.
        </p>
      </LegalSection>

      <LegalSection title="Questions">
        <p>
          <LegalLink to="/feedback">Write to us</LegalLink>. Leave your email address there if you would like an answer.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
