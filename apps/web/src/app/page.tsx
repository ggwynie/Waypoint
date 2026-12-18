import type { Metadata } from "next";
import { Landing } from "@/components/landing/landing";
import { SignedInRedirect } from "@/components/landing/signed-in-redirect";

export const metadata: Metadata = {
  title: "Waypoint: internships, seminars and competitions that fit you",
  description:
    "Waypoint scores internships, seminars, calls for papers and competitions out of 100 for your major, interests, distance and deadline, and reminds you 7, 3 and 1 days before registration closes.",
};

// The example deadlines and "Checked" times are placed relative to the visit, not to the build.
export const dynamic = "force-dynamic";

export default function Index() {
  return (
    <>
      <SignedInRedirect />
      <Landing />
    </>
  );
}
