import Link from "next/link";
import { PageHead } from "@/components/PageHead";

export default function NotFound() {
  return (
    <>
      <PageHead index="404" kicker="Not found" title={<>This page is <em>out of range</em></>}>
        <p>The address does not match a page.</p>
      </PageHead>
      <div className="wrap page-body">
        <Link className="btn primary" href="/">
          Back to the overview
        </Link>
      </div>
    </>
  );
}
