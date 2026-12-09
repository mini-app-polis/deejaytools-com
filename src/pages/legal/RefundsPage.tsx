import LegalPage, { LegalLink, LegalSection } from "@/components/LegalPage";

/** When an event's payment is given back. The owner decides and makes each refund by hand. */
export default function RefundsPage() {
  return (
    <LegalPage title="Refund policy" updated="December 8, 2026">
      <p>This is about the payment for adding an event to DeejayTools.com.</p>

      <LegalSection title="When we refund">
        <p>
          We decide each request on its own. We normally give a refund only when the event does not run, whatever the
          reason.
        </p>
        <p>
          Changing your mind, not using everything, or deleting the event here does not by itself mean a refund. If your
          event is only moving, you may not need one: you can move its dates by up to 30 days yourself, and ask us to move
          it further.
        </p>
      </LegalSection>

      <LegalSection title="How to ask">
        <p>
          <LegalLink to="/feedback">Write to us</LegalLink> with the event&apos;s name and what happened, and leave your
          email address so we can answer.
        </p>
      </LegalSection>

      <LegalSection title="How it is paid back">
        <p>
          Through Stripe, to the card or account you paid with. How long it takes to show up depends on your bank. The
          event may be removed once its payment has been refunded.
        </p>
      </LegalSection>

      <p>
        See also the <LegalLink to="/terms">terms of sale</LegalLink>. Nothing here takes away rights the law gives you.
      </p>
    </LegalPage>
  );
}
