import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import FirstStepsGuide from "@/components/manager/FirstStepsGuide";
import ManagerGuideSection from "@/components/manager/ManagerGuideSection";

/**
 * The guide for event staff, at /guide: setting up a new event, then running
 * its floor trials. Linked from the Event staff bar for every staff role
 * (coordinator, DJ, Routines, event manager), not from the Admin bar, and from a new
 * event's next steps. Signed-in only; the guide itself is reading, so it is
 * not gated on a role.
 */
export default function GuidePage() {
  const { hash } = useLocation();
  // The page loads after the address is set, so the browser's own jump misses.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div className="space-y-10">
      <h1 className="page-title text-2xl">Guide</h1>
      <FirstStepsGuide />
      <ManagerGuideSection />
    </div>
  );
}
