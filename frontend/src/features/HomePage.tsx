import { Link, useOutletContext } from "react-router-dom";
import { Button } from "../components/ui/button";
import "../styles/layered-pilot.css";

export function HomePage() {
  const { workspaceSearch } = useOutletContext<{ workspaceSearch: string }>();
  return <section className="pastel-home layered-home" aria-labelledby="home-title">
    <div className="pilot-home-hero">
      <div className="home-copy">
        <p className="home-eyebrow">AI-assisted data reconciliation</p>
        <h1 id="home-title"><span>Clarity from</span>{" "}<span>conflicting <em>data.</em></span></h1>
        <p className="home-description">Compare source reports. Record a decision—or leave the case unresolved.</p>
        <Button asChild variant="accent" className="home-action"><Link to={{ pathname: "/datasets", search: workspaceSearch }}>Open workspace <span aria-hidden="true">→</span></Link></Button>
      </div>
      <SourceComparison />
    </div>

  </section>;
}

function HomeIcon({kind}: {kind: "source" | "compare" | "review"}) {
  const paths = {source: "M7 5H5v14h12v-2M9 3h10v12H9zM12 7h4M12 10h4", compare: "M5 7h14m-4-4 4 4-4 4M19 17H5m4-4-4 4 4 4", review: "m5 15 10-10 4 4L9 19H5zM13 7l4 4"};
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}

function SourceComparison() {
  return <figure className="reconcile-scene" aria-labelledby="comparison-caption">
    <div className="scene-heading"><span className="scene-icon"><HomeIcon kind="compare" /></span><div><h2>Source comparison</h2><p>Actual departure time</p></div></div>
    <div className="scene-sources">
      <div className="scene-source"><span className="scene-source-label"><span aria-hidden="true">A</span>Source A</span><strong>5:09 p.m.</strong></div>
      <div className="scene-source"><span className="scene-source-label"><span aria-hidden="true">B</span>Source B</span><strong>5:08 p.m.</strong></div>
    </div>
    <svg className="scene-connector" viewBox="0 0 400 38" fill="none" preserveAspectRatio="none" aria-hidden="true"><path d="M100 0v10q0 8 12 8h76q12 0 12 8v12M300 0v10q0 8-12 8h-76q-12 0-12 8" /><circle cx="200" cy="28" r="3" /></svg>
    <div className="scene-comparison">
      <h3>Reported clocks</h3>
      <div className="scene-clocks"><div><span>Source A</span><strong>17:09</strong></div><span className="scene-difference" aria-label="differs from">≠</span><div><span>Source B</span><strong>17:08</strong></div></div>
      <p>Neither report establishes the correct time.</p>
    </div>
    <div className="scene-review"><span className="scene-icon"><HomeIcon kind="review" /></span><div><strong>Human review</strong><p>No automatic approvals.</p></div></div>
    <figcaption id="comparison-caption">Illustrative data · not dataset results</figcaption>
  </figure>;
}
