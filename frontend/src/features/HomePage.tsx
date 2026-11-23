import { Link, useOutletContext } from "react-router-dom";
import { Button } from "../components/ui/button";

export function HomePage() {
  const { workspaceSearch } = useOutletContext<{ workspaceSearch: string }>();
  return <section className="pastel-home" aria-labelledby="home-title">
    <div className="home-hero">
      <div className="home-copy">
        <p className="home-eyebrow">AI-assisted data reconciliation</p>
        <h1 id="home-title"><span>Clarity from</span>{" "}<span>conflicting <em>data.</em></span></h1>
        <p className="home-description">Compare source reports. Record a decision—or leave the case unresolved.</p>
        <Button asChild variant="accent" className="home-action"><Link to={{ pathname: "/datasets", search: workspaceSearch }}>Open workspace <span aria-hidden="true">→</span></Link></Button>
      </div>
      <SourceComparison />
    </div>
    <section className="home-principles" aria-label="How reconciliation works">
      <div><span className="home-icon source-context"><HomeIcon kind="source" /></span><div><h2>Original reports</h2><p>Raw values stay intact.</p></div></div>
      <div><span className="home-icon comparison-context"><HomeIcon kind="compare" /></span><div><h2>Source comparison</h2><p>Agreement is not proof.</p></div></div>
      <div><span className="home-icon review-context"><HomeIcon kind="review" /></span><div><h2>Human review</h2><p>Select a value or leave unresolved.</p></div></div>
    </section>
  </section>;
}

function HomeIcon({kind}: {kind: "source" | "compare" | "review"}) {
  const paths = {source: "M7 5H5v14h12v-2M9 3h10v12H9zM12 7h4M12 10h4", compare: "M5 7h14m-4-4 4 4-4 4M19 17H5m4-4-4 4 4 4", review: "m5 15 10-10 4 4L9 19H5zM13 7l4 4"};
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}

function SourceComparison() {
  return <figure className="home-comparison" aria-labelledby="comparison-caption">
    <div className="home-orbit orbit-outer" aria-hidden="true" /><div className="home-orbit orbit-inner" aria-hidden="true" />
    <svg className="home-connections" viewBox="0 0 600 460" fill="none" aria-hidden="true"><path d="M125 100C230 100 180 240 290 240M125 330C230 330 180 240 290 240M425 240C510 240 450 365 520 365" /><circle cx="290" cy="240" r="5" /><circle cx="520" cy="365" r="5" /></svg>
    <div className="home-report report-first"><span className="home-report-source"><span className="source-context">A</span>Source A</span><strong>5:09 p.m.</strong><span>Original report</span></div>
    <div className="home-report report-second"><span className="home-report-source"><span className="comparison-context">B</span>Source B</span><strong>5:08 p.m.</strong><span>Original report</span></div>
    <div className="home-value-comparison">
      <div className="home-comparison-title"><span className="home-icon comparison-context"><HomeIcon kind="compare" /></span><div><h2>Compare the evidence</h2><p>Actual departure time</p></div></div>
      <div className="home-value"><strong>17:09</strong><span aria-hidden="true"><i style={{width: "66%"}} /></span><span>4 sources</span></div>
      <div className="home-value"><strong>17:08</strong><span aria-hidden="true"><i style={{width: "50%"}} /></span><span>3 sources</span></div>
      <p className="home-support-note">Source support is not verification.</p>
    </div>
    <div className="home-review-note review-context"><span className="home-icon"><HomeIcon kind="review" /></span><div><strong>Human review</strong><p>No automatic approvals.</p></div></div>
    <figcaption id="comparison-caption">Illustrative comparison · not dataset results</figcaption>
  </figure>;
}
